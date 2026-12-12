// End-to-end test of blockchain integrity anchoring.
// Plays the client (using the frontend's own integrity code), anchors an epoch on
// a real chain, then tampers with the database directly to confirm each attack is caught.
//
// Needs: a local chain with NexLockAnchor deployed, and the backend running with
// ANCHOR_* set. Run from backend/:
//   API_URL=http://localhost:5001/api ANCHOR_RPC_URL=... ANCHOR_CONTRACT_ADDRESS=... \
//   ANCHOR_PRIVATE_KEY=... npx tsx test_integrity.mts
import 'dotenv/config';
import { execFileSync } from 'node:child_process';
import pc from '@prisma/client';
import { Contract, JsonRpcProvider, Wallet } from 'ethers';
import {
  toRecord,
  vaultRoot,
  makeCommitment,
  verifyCommitmentTag,
  auditEntryHash,
  type Commitment,
} from '../frontend/src/utils/integrity.ts';
import { verifyProof } from '../frontend/src/utils/merkle.ts';

const prisma = new pc.PrismaClient();
const API = process.env.API_URL || 'http://localhost:5001/api';
const ORIGIN = process.env.FRONTEND_URL || 'http://localhost:5173';
const { ANCHOR_RPC_URL, ANCHOR_CONTRACT_ADDRESS, ANCHOR_PRIVATE_KEY } = process.env;
if (!ANCHOR_RPC_URL || !ANCHOR_CONTRACT_ADDRESS || !ANCHOR_PRIVATE_KEY) throw new Error('ANCHOR_* env vars required');

let failures = 0;
const check = (name: string, ok: boolean, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
  if (!ok) failures++;
};

// --- minimal client with a cookie jar ---
let cookies: Record<string, string> = {};
const call = async (method: string, path: string, body?: unknown) => {
  const res = await fetch(API + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Origin: ORIGIN,
      Cookie: Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join('; '),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  for (const c of res.headers.getSetCookie()) {
    const [pair] = c.split(';');
    const i = pair.indexOf('=');
    if (pair.slice(i + 1)) cookies[pair.slice(0, i)] = pair.slice(i + 1);
  }
  return { status: res.status, data: await res.json().catch(() => null) };
};

const v2 = (text: string) => JSON.stringify({ v: 2, ciphertext: Buffer.from(text).toString('base64'), iv: 'aXZpdml2aXZpdml2' });

// The client-side check run on every vault load (mirrors vault.store.ts loadAndVerify)
const clientVerify = async (ik: CryptoKey, userId: string, floor: number) => {
  const [items, trash, c] = await Promise.all([call('GET', '/vault/items'), call('GET', '/vault/trash'), call('GET', '/integrity/vault-commitment')]);
  const commitment: Commitment | null = c.data.commitment;
  const root = await vaultRoot([...items.data, ...trash.data].map(toRecord));
  if (!commitment) return floor > 0 ? 'history deleted' : 'no commitment';
  if (!(await verifyCommitmentTag(ik, userId, commitment))) return 'forged commitment';
  if (commitment.seq < floor) return 'rollback';
  if (commitment.root !== root) return 'state mismatch';
  return 'ok';
};

const anchorNow = () =>
  JSON.parse(
    execFileSync('npx', ['tsx', 'src/integrity/anchor-now.ts'], { env: process.env, encoding: 'utf8' })
      .split('\n')
      .filter(l => !l.startsWith('Integrity'))
      .join('\n')
  );

async function main() {
  const provider = new JsonRpcProvider(ANCHOR_RPC_URL);
  const contract = new Contract(
    ANCHOR_CONTRACT_ADDRESS!,
    ['function latestEpoch() view returns (uint256)', 'function roots(uint256) view returns (bytes32)', 'function anchor(uint256,bytes32)'],
    new Wallet(ANCHOR_PRIVATE_KEY!, provider)
  );

  // 1. Register and set up a client integrity key
  const email = `integrity_${Date.now()}@example.com`;
  const reg = await call('POST', '/auth/register', {
    email,
    userSalt: '0123456789abcdef0123456789abcdef',
    passwordHash: 'abcdef0123456789'.repeat(4),
    protectedSVK: v2('svk'),
  });
  const userId: string = reg.data.user.id;
  const ik = await crypto.subtle.importKey('raw', crypto.getRandomValues(new Uint8Array(32)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);

  try {
    // 2. Bootstrap, then make changes, each carrying the next commitment
    const records = new Map<string, ReturnType<typeof toRecord>>();
    let seq = 1;
    await call('POST', '/integrity/vault-commitment', await makeCommitment(ik, userId, 1, await vaultRoot([])));

    const commitNext = async () => makeCommitment(ik, userId, ++seq, await vaultRoot(records.values()));

    const ids = [crypto.randomUUID(), crypto.randomUUID()];
    for (const id of ids) {
      const rec = { id, type: 'LOGIN', name: v2(`name-${id}`), encryptedData: v2(`data-${id}`), favorite: false, isTrash: false };
      records.set(id, rec);
      const res = await call('POST', '/vault/items', { id, type: 'LOGIN', name: rec.name, encryptedData: rec.encryptedData, favorite: false, commitment: await commitNext() });
      check(`create item ${id.slice(0, 8)} with commitment`, res.status === 201, `status ${res.status}`);
    }

    records.set(ids[0], { ...records.get(ids[0])!, favorite: true });
    const fav = await call('PATCH', `/vault/items/${ids[0]}/favorite`, { commitment: await commitNext() });
    check('toggle favorite with commitment', fav.status === 200, `status ${fav.status}`);

    const stale = await call('PATCH', `/vault/items/${ids[1]}/trash`, { commitment: await makeCommitment(ik, userId, seq, 'ab'.repeat(32)) });
    check('stale commitment rejected (409)', stale.status === 409 && stale.data.code === 'STALE_COMMITMENT');

    check('client verification passes on honest server', (await clientVerify(ik, userId, seq)) === 'ok');

    // 3. Anchor an epoch and verify inclusion against the chain itself
    const result = anchorNow();
    check('epoch anchored on-chain', result.status === 'anchored', JSON.stringify(result).slice(0, 80));

    const proof = await call('GET', '/integrity/proof');
    const pe = proof.data.proofEpoch;
    const onChainRoot: string = await contract.roots(pe.epoch);
    check('server root matches on-chain root', onChainRoot.toLowerCase() === pe.root);
    check('proof epoch is the chain latest epoch', Number(await contract.latestEpoch()) === pe.epoch);
    const proofsOk = (await Promise.all(pe.leaves.map((l: any) => verifyProof(l.data, l.proof, onChainRoot)))).every(Boolean);
    check('vault and audit leaves proven against on-chain root', proofsOk && pe.leaves.length === 2);

    const vaultLeaf = JSON.parse(pe.leaves.find((l: any) => l.kind === 'vault').data);
    check('anchored commitment is the current one', vaultLeaf[2] === seq);
    const tampered = pe.leaves[0].data.replace(/.$/, ' ]');
    check('modified leaf fails the inclusion proof', !(await verifyProof(tampered, pe.leaves[0].proof, onChainRoot)));

    // 4. Audit chain recomputed from genesis includes the anchored head
    const auditLeaf = JSON.parse(pe.leaves.find((l: any) => l.kind === 'audit').data);
    const chain = (await call('GET', '/integrity/audit?fromSeq=1')).data.entries;
    let linked = true;
    for (let i = 0; i < chain.length; i++) {
      const prevHash = i === 0 ? '0'.repeat(64) : chain[i - 1].hash;
      if (chain[i].prevHash !== prevHash || (await auditEntryHash(chain[i], userId)) !== chain[i].hash) linked = false;
    }
    check('audit hash chain intact and contains anchored head', linked && chain.some((e: any) => e.chainSeq === auditLeaf[2] && e.hash === auditLeaf[3]));

    // 5. Attacks by a malicious server (direct database edits)
    const original = await prisma.vaultItem.findUnique({ where: { id: ids[1] } });
    await prisma.vaultItem.update({ where: { id: ids[1] }, data: { encryptedData: v2('evil') } });
    check('server edits an item -> detected', (await clientVerify(ik, userId, seq)) === 'state mismatch');
    await prisma.vaultItem.update({ where: { id: ids[1] }, data: { encryptedData: original!.encryptedData } });

    await prisma.vaultItem.update({ where: { id: ids[1] }, data: { isTrash: true } });
    check('server moves an item to trash -> detected', (await clientVerify(ik, userId, seq)) === 'state mismatch');
    await prisma.vaultItem.update({ where: { id: ids[1] }, data: { isTrash: false } });

    await prisma.vaultItem.delete({ where: { id: ids[1] } });
    check('server deletes an item -> detected', (await clientVerify(ik, userId, seq)) === 'state mismatch');
    await prisma.vaultItem.create({ data: original! });

    const forged = await prisma.vaultCommitment.create({
      data: { userId, seq: seq + 1, root: await vaultRoot([...records.values()]), tag: 'ee'.repeat(32) },
    });
    check('server forges a commitment -> detected', (await clientVerify(ik, userId, seq)) === 'forged commitment');
    await prisma.vaultCommitment.delete({ where: { id: forged.id } });

    // Rollback below the anchored state: undo the favorite toggle and its commitment
    await prisma.vaultCommitment.deleteMany({ where: { userId, seq } });
    await prisma.vaultItem.update({ where: { id: ids[0] }, data: { favorite: false } });
    check('rollback seen by a device that saw the newer state', (await clientVerify(ik, userId, seq)) === 'rollback');
    const served = (await call('GET', '/integrity/vault-commitment')).data.commitment;
    check(
      'rollback caught on a fresh device via the anchored seq',
      (await clientVerify(ik, userId, 0)) === 'ok' && served.seq < vaultLeaf[2]
    );

    const logEntry = await prisma.activityLog.findFirst({ where: { userId, chainSeq: 1 } });
    await prisma.activityLog.update({ where: { id: logEntry!.id }, data: { details: 'rewritten history' } });
    const tamperedChain = (await call('GET', '/integrity/audit?fromSeq=1')).data.entries;
    check('server rewrites an audit entry -> hash mismatch', (await auditEntryHash(tamperedChain[0], userId)) !== tamperedChain[0].hash);

    // 6. The contract refuses to rewrite an anchored epoch, even for the anchorer
    let reverted = false;
    try {
      await (await contract.anchor(pe.epoch, '0x' + 'ff'.repeat(32))).wait();
    } catch {
      reverted = true;
    }
    check('anchored epoch cannot be overwritten', reverted && (await contract.roots(pe.epoch)).toLowerCase() === pe.root);
  } finally {
    await prisma.anchorEpoch.deleteMany({ where: { leaves: { some: { userId } } } });
    await prisma.user.delete({ where: { id: userId } });
    await prisma.$disconnect();
  }

  console.log(failures === 0 ? '\nAll integrity checks passed' : `\n${failures} integrity check(s) FAILED`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch(err => {
  console.error('Integrity test crashed:', err);
  process.exit(1);
});
