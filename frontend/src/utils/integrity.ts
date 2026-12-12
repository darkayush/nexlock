// Client-side vault integrity: commitments the server cannot forge, and
// verification of the server's state against them and against Ethereum.
//
// Trust model
// - Commitment tags are HMACs under IK, which is derived from the master key, so
//   only the user's own devices can create a valid commitment.
// - The vault root covers every item's ciphertext, type and flags, so any change
//   the server makes on its own (edit, delete, add, flip trash/favorite) breaks it.
// - The chain is read through this build's own RPC URL and contract address,
//   never through the NexLock server.
// - The highest sequence number seen (locally, or anchored on-chain) is a floor:
//   a server that serves an older commitment is caught rolling back.
import { api } from './api.js';
import { merkleRootHex, sha256Hex, verifyProof, type ProofStep } from './merkle.js';

export interface ItemRecord {
  id: string;
  type: string;
  name: string;          // ciphertext
  encryptedData: string; // ciphertext
  favorite: boolean;
  isTrash: boolean;
}

export interface Commitment {
  seq: number;
  root: string;
  tag: string;
}

const encoder = new TextEncoder();

/* ----------------------------- commitments ----------------------------- */

export const toRecord = (dbItem: any): ItemRecord => ({
  id: dbItem.id,
  type: dbItem.type,
  name: dbItem.name,
  encryptedData: dbItem.encryptedData,
  favorite: !!dbItem.favorite,
  isTrash: !!dbItem.isTrash,
});

const itemLeafData = async (r: ItemRecord) =>
  JSON.stringify([
    'nexlock/v1/item',
    r.id,
    r.type,
    r.favorite,
    r.isTrash,
    await sha256Hex(r.name),
    await sha256Hex(r.encryptedData),
  ]);

/** Merkle root over all records, sorted by item ID. */
export async function vaultRoot(records: Iterable<ItemRecord>): Promise<string> {
  const sorted = [...records].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return merkleRootHex(await Promise.all(sorted.map(itemLeafData)));
}

const tagMessage = (userId: string, seq: number, root: string) =>
  encoder.encode(JSON.stringify(['nexlock/v1/vault-commitment', userId, seq, root]));

export async function makeCommitment(ik: CryptoKey, userId: string, seq: number, root: string): Promise<Commitment> {
  const tag = new Uint8Array(await crypto.subtle.sign('HMAC', ik, tagMessage(userId, seq, root)));
  return { seq, root, tag: Array.from(tag, b => b.toString(16).padStart(2, '0')).join('') };
}

export async function verifyCommitmentTag(ik: CryptoKey, userId: string, c: Commitment): Promise<boolean> {
  if (!/^[0-9a-f]{64}$/.test(c.tag)) return false;
  const tag = new Uint8Array((c.tag.match(/.{2}/g) || []).map(b => parseInt(b, 16)));
  return crypto.subtle.verify('HMAC', ik, tag, tagMessage(userId, c.seq, c.root));
}

/* --------------------------- rollback floors --------------------------- */

const floorKey = (userId: string) => `nexlock:integrityFloor:${userId}`;

/** Highest commitment seq this device has seen verified (locally or on-chain). */
export const getSeqFloor = (userId: string) => Number(localStorage.getItem(floorKey(userId)) || 0);
export const raiseSeqFloor = (userId: string, seq: number) => {
  if (seq > getSeqFloor(userId)) localStorage.setItem(floorKey(userId), String(seq));
};

/* ------------------------------ anchoring ------------------------------ */

const ANCHOR_ABI = [
  'function latestEpoch() view returns (uint256)',
  'function roots(uint256 epoch) view returns (bytes32)',
  'function anchoredAt(uint256 epoch) view returns (uint256)',
];

// Build-time configuration only: never taken from the server
const env: Record<string, string | undefined> = import.meta.env ?? {};
export const anchorConfig = {
  rpcUrl: env.VITE_ANCHOR_RPC_URL as string | undefined,
  contract: env.VITE_ANCHOR_CONTRACT_ADDRESS as string | undefined,
  chainId: env.VITE_ANCHOR_CHAIN_ID ? Number(env.VITE_ANCHOR_CHAIN_ID) : undefined,
  explorerTxUrl: env.VITE_ANCHOR_EXPLORER_TX_URL as string | undefined, // e.g. https://sepolia.etherscan.io/tx/
};

export const isAnchoringConfigured = () => !!(anchorConfig.rpcUrl && anchorConfig.contract && anchorConfig.chainId);

const AUDIT_GENESIS_HASH = '0'.repeat(64);

export const auditEntryHash = (e: { prevHash: string; chainSeq: number; action: string; details: string | null; createdAt: string }, userId: string) =>
  sha256Hex(JSON.stringify(['nexlock/v1/audit-entry', e.prevHash, e.chainSeq, userId, e.action, e.details, e.createdAt]));

export type CheckState = 'ok' | 'warning' | 'failed' | 'pending' | 'disabled';

export interface CheckResult {
  state: CheckState;
  title: string;
  detail: string;
}

export interface AnchorReport {
  checks: CheckResult[];
  epoch?: number;
  txHash?: string | null;
  txUrl?: string;
  anchoredAt?: Date;
}

/**
 * Verifies the user's leaves in the latest anchored epoch against the root read
 * directly from the chain, then checks the anchored vault commitment against the
 * current one and the anchored audit head against the audit hash chain.
 */
export async function verifyAnchors(ik: CryptoKey, userId: string, current: Commitment | null): Promise<AnchorReport> {
  const checks: CheckResult[] = [];

  if (!isAnchoringConfigured()) {
    return {
      checks: [{ state: 'disabled', title: 'Blockchain anchoring', detail: 'Not configured in this build (VITE_ANCHOR_* unset).' }],
    };
  }

  const res = await api.get('/integrity/proof');
  if (!res.data.enabled) {
    return { checks: [{ state: 'disabled', title: 'Blockchain anchoring', detail: 'The server has anchoring turned off.' }] };
  }

  // ethers is large (about 400 kB); load it only when an anchor check actually runs
  const { Contract, JsonRpcProvider } = await import('ethers');
  const provider = new JsonRpcProvider(anchorConfig.rpcUrl, anchorConfig.chainId, { staticNetwork: true });
  const contract = new Contract(anchorConfig.contract!, ANCHOR_ABI, provider);

  const network = await provider.getNetwork();
  if (Number(network.chainId) !== anchorConfig.chainId) {
    return { checks: [{ state: 'failed', title: 'Blockchain network', detail: `RPC is on chain ${network.chainId}, expected ${anchorConfig.chainId}.` }] };
  }

  const chainLatest = Number(await contract.latestEpoch());
  const proofEpoch = res.data.proofEpoch;

  if (!proofEpoch) {
    checks.push({
      state: 'pending',
      title: 'Anchored on Ethereum',
      detail: chainLatest === 0 ? 'No epochs anchored yet.' : 'Your vault has not been included in an epoch yet.',
    });
    return { checks };
  }

  if (proofEpoch.contract?.toLowerCase() !== anchorConfig.contract!.toLowerCase()) {
    checks.push({ state: 'failed', title: 'Anchor contract', detail: 'The server returned a proof for a different contract.' });
    return { checks };
  }

  // 1. Inclusion proofs against the on-chain root
  const onChainRoot: string = await contract.roots(proofEpoch.epoch);
  const anchoredAt = new Date(Number(await contract.anchoredAt(proofEpoch.epoch)) * 1000);
  const proofsValid =
    proofEpoch.leaves.length > 0 &&
    (await Promise.all(proofEpoch.leaves.map((l: { data: string; proof: ProofStep[] }) => verifyProof(l.data, l.proof, onChainRoot)))).every(Boolean);

  checks.push(
    proofsValid
      ? { state: 'ok', title: 'Anchored on Ethereum', detail: `Included in epoch ${proofEpoch.epoch}, anchored ${anchoredAt.toLocaleString()}.` }
      : { state: 'failed', title: 'Anchored on Ethereum', detail: `Inclusion proof does not match the on-chain root for epoch ${proofEpoch.epoch}.` }
  );
  if (!proofsValid) return { checks, epoch: proofEpoch.epoch };

  if (chainLatest > proofEpoch.epoch) {
    checks.push({
      state: 'warning',
      title: 'Anchor freshness',
      detail: `Your data is in epoch ${proofEpoch.epoch} but the chain is at epoch ${chainLatest}. The server left you out of newer epochs.`,
    });
  }

  // 2. Anchored vault commitment vs the current one
  const vaultLeaf = proofEpoch.leaves.find((l: { kind: string }) => l.kind === 'vault');
  if (vaultLeaf) {
    const [label, leafUser, seq, root, tag] = JSON.parse(vaultLeaf.data);
    const anchored: Commitment = { seq, root, tag };
    const authentic = label === 'nexlock/v1/vault' && leafUser === userId && (await verifyCommitmentTag(ik, userId, anchored));

    if (!authentic) {
      checks.push({ state: 'failed', title: 'Anchored vault state', detail: 'The anchored commitment was not created by your devices.' });
    } else if (!current || current.seq < seq || (current.seq === seq && current.root !== root)) {
      checks.push({
        state: 'failed',
        title: 'Vault rollback',
        detail: `The server is serving vault state older than what was anchored (anchored #${seq}, served #${current?.seq ?? 0}).`,
      });
    } else {
      raiseSeqFloor(userId, seq);
      checks.push(
        current.seq === seq
          ? { state: 'ok', title: 'Anchored vault state', detail: `Current vault matches anchored commitment #${seq}.` }
          : { state: 'pending', title: 'Anchored vault state', detail: `${current.seq - seq} change(s) since commitment #${seq} await the next epoch.` }
      );
    }
  }

  // 3. Audit log: walk the whole hash chain from genesis, recomputing every hash,
  // and require the anchored head to appear in it unchanged.
  const auditLeaf = proofEpoch.leaves.find((l: { kind: string }) => l.kind === 'audit');
  if (auditLeaf) {
    const [label, leafUser, anchoredSeq, anchoredHash] = JSON.parse(auditLeaf.data);
    let ok = label === 'nexlock/v1/audit' && leafUser === userId;
    let reachedAnchor = false;
    let verified = 0;
    let prev = { chainSeq: 0, hash: AUDIT_GENESIS_HASH };

    for (let page = 0; ok && page < 50; page++) {
      const chainRes = await api.get(`/integrity/audit?fromSeq=${prev.chainSeq + 1}`);
      for (const entry of chainRes.data.entries) {
        const linked = entry.chainSeq === prev.chainSeq + 1 && entry.prevHash === prev.hash;
        if (!linked || (await auditEntryHash(entry, userId)) !== entry.hash) {
          ok = false;
          break;
        }
        if (entry.chainSeq === anchoredSeq) {
          if (entry.hash !== anchoredHash) {
            ok = false;
            break;
          }
          reachedAnchor = true;
        }
        prev = { chainSeq: entry.chainSeq, hash: entry.hash };
        verified++;
      }
      if (!chainRes.data.hasMore) break;
    }

    checks.push(
      ok && reachedAnchor
        ? { state: 'ok', title: 'Audit log', detail: `Hash chain intact: ${verified} entries verified, including anchored entry #${anchoredSeq}.` }
        : { state: 'failed', title: 'Audit log', detail: `Audit history was altered or deleted (anchored entry #${anchoredSeq} not intact).` }
    );
  }

  return {
    checks,
    epoch: proofEpoch.epoch,
    txHash: proofEpoch.txHash,
    txUrl: proofEpoch.txHash && anchorConfig.explorerTxUrl ? anchorConfig.explorerTxUrl + proofEpoch.txHash : undefined,
    anchoredAt,
  };
}
