// Builds one global Merkle tree per epoch from every user's latest vault
// commitment and audit-chain head, and appends its root to the NexLockAnchor
// contract. Clients verify inclusion against the root read from the chain.
import { Contract, JsonRpcProvider, Wallet } from 'ethers';
import prisma from '../prisma.js';
import { config } from '../config.js';
import { buildLevels, hashLeaf, rootOf } from './merkle.js';
import { auditLeafData, vaultLeafData } from './leaves.js';

export const ANCHOR_ABI = [
  'function anchor(uint256 epoch, bytes32 root)',
  'function latestEpoch() view returns (uint256)',
  'function roots(uint256 epoch) view returns (bytes32)',
  'function anchorer() view returns (address)',
];

// Only one epoch build at a time in this process. Across instances, the unique
// (contract, epoch) constraint makes a concurrent build fail before it anchors.
let running = false;

type Leaf = { userId: string; kind: 'vault' | 'audit'; data: string };

let chain: { provider: JsonRpcProvider; contract: Contract; chainId: number } | null = null;

const getChain = async () => {
  if (!config.anchor) throw new Error('Anchoring is not configured');
  if (!chain) {
    const provider = new JsonRpcProvider(config.anchor.rpcUrl);
    const wallet = new Wallet(config.anchor.privateKey, provider);
    const contract = new Contract(config.anchor.contractAddress, ANCHOR_ABI, wallet);
    const { chainId } = await provider.getNetwork();
    chain = { provider, contract, chainId: Number(chainId) };
  }
  return chain;
};

export const contractKey = () => config.anchor?.contractAddress.toLowerCase() ?? '';

// Current leaves: each user's latest vault commitment and audit-chain head
const collectLeaves = async (): Promise<Leaf[]> => {
  const commitments = await prisma.vaultCommitment.findMany({
    distinct: ['userId'],
    orderBy: [{ userId: 'asc' }, { seq: 'desc' }],
    select: { userId: true, seq: true, root: true, tag: true },
  });

  const auditHeads = await prisma.activityLog.findMany({
    where: { chainSeq: { not: null } },
    distinct: ['userId'],
    orderBy: [{ userId: 'asc' }, { chainSeq: 'desc' }],
    select: { userId: true, chainSeq: true, hash: true },
  });

  const leaves: Leaf[] = [
    ...commitments.map(c => ({ userId: c.userId, kind: 'vault' as const, data: vaultLeafData(c.userId, c.seq, c.root, c.tag) })),
    ...auditHeads.map(a => ({ userId: a.userId, kind: 'audit' as const, data: auditLeafData(a.userId, a.chainSeq!, a.hash!) })),
  ];

  // Deterministic order so anyone holding the leaves rebuilds the same root
  return leaves.sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : 0));
};

// Fix up epochs whose transaction outcome was not recorded (crash, timeout)
const reconcileUnfinished = async (contract: Contract) => {
  const unfinished = await prisma.anchorEpoch.findMany({
    where: { contract: contractKey(), status: { in: ['PENDING', 'FAILED'] } },
  });
  for (const epoch of unfinished) {
    const onChain: string = await contract.roots(epoch.epoch);
    if (onChain.toLowerCase() === epoch.root) {
      await prisma.anchorEpoch.update({
        where: { id: epoch.id },
        data: { status: 'ANCHORED', anchoredAt: epoch.anchoredAt ?? new Date(), error: null },
      });
    } else {
      await prisma.anchorEpoch.delete({ where: { id: epoch.id } });
    }
  }
};

export type EpochResult =
  | { status: 'skipped'; reason: string }
  | { status: 'anchored'; epoch: number; root: string; txHash: string; leafCount: number };

export async function runEpoch(): Promise<EpochResult> {
  const { contract, chainId } = await getChain();

  if (running) return { status: 'skipped', reason: 'an epoch is already being built' };
  running = true;

  try {
    await reconcileUnfinished(contract);

    const leaves = await collectLeaves();
    if (leaves.length === 0) return { status: 'skipped', reason: 'no data to anchor' };

    const levels = buildLevels(leaves.map(l => hashLeaf(l.data)));
    const root = '0x' + rootOf(levels).toString('hex');

    const last = await prisma.anchorEpoch.findFirst({
      where: { contract: contractKey(), status: 'ANCHORED' },
      orderBy: { epoch: 'desc' },
    });
    if (last?.root === root) return { status: 'skipped', reason: 'nothing changed since last epoch' };

    // The chain is the source of truth for epoch numbers
    const epoch = Number(await contract.latestEpoch()) + 1;

    const record = await prisma.anchorEpoch.create({
      data: {
        epoch,
        root,
        leafCount: leaves.length,
        chainId,
        contract: contractKey(),
        status: 'PENDING',
        leaves: { create: leaves.map((l, index) => ({ index, userId: l.userId, kind: l.kind, data: l.data })) },
      },
    });

    try {
      const tx = await contract.anchor(epoch, root);
      const receipt = await tx.wait(1);
      await prisma.anchorEpoch.update({
        where: { id: record.id },
        data: {
          status: 'ANCHORED',
          txHash: tx.hash,
          blockNumber: receipt?.blockNumber ?? null,
          anchoredAt: new Date(),
        },
      });
      return { status: 'anchored', epoch, root, txHash: tx.hash, leafCount: leaves.length };
    } catch (error: any) {
      await prisma.anchorEpoch.update({
        where: { id: record.id },
        data: { status: 'FAILED', error: String(error?.shortMessage || error?.message || error).slice(0, 500) },
      });
      throw error;
    }
  } finally {
    running = false;
  }
}

export function startAnchorScheduler() {
  if (!config.anchor) {
    console.log('Integrity anchoring disabled (ANCHOR_* not configured)');
    return;
  }

  const run = () =>
    runEpoch()
      .then(result => {
        if (result.status === 'anchored') {
          console.log(`Anchored epoch ${result.epoch} (${result.leafCount} leaves) in tx ${result.txHash}`);
        }
      })
      .catch(err => console.error('Anchoring failed:', err?.shortMessage || err?.message || err));

  setTimeout(run, 5_000).unref();
  setInterval(run, config.anchor.intervalMinutes * 60 * 1000).unref();
  console.log(`Integrity anchoring every ${config.anchor.intervalMinutes} min to ${config.anchor.contractAddress}`);
}
