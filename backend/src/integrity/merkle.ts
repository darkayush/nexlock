// Binary SHA-256 Merkle tree. Must stay byte-for-byte identical to
// frontend/src/utils/merkle.ts: clients rebuild roots and check proofs.
//
//   leaf hash = sha256(0x00 || utf8(data))
//   node hash = sha256(0x01 || left || right)
//
// The 0x00/0x01 prefixes stop a leaf being passed off as an inner node
// (second-preimage attack). An odd node at the end of a level is promoted
// unchanged instead of being paired with itself, so no two different leaf
// lists can produce the same root through duplication.
import crypto from 'crypto';

const sha256 = (...parts: Buffer[]) => crypto.createHash('sha256').update(Buffer.concat(parts)).digest();

export const hashLeaf = (data: string) => sha256(Buffer.from([0x00]), Buffer.from(data, 'utf8'));
const hashNode = (left: Buffer, right: Buffer) => sha256(Buffer.from([0x01]), left, right);

// Root of a tree with no leaves
export const EMPTY_ROOT = sha256(Buffer.from('nexlock/v1/empty-tree', 'utf8'));

export interface ProofStep {
  sibling: string; // hex
  side: 'L' | 'R'; // which side the sibling is on
}

/** All levels, from leaf hashes (level 0) up to the root. */
export function buildLevels(leafHashes: Buffer[]): Buffer[][] {
  if (leafHashes.length === 0) return [[EMPTY_ROOT]];
  const levels: Buffer[][] = [leafHashes];
  while (levels[levels.length - 1].length > 1) {
    const level = levels[levels.length - 1];
    const next: Buffer[] = [];
    for (let i = 0; i < level.length; i += 2) {
      next.push(i + 1 < level.length ? hashNode(level[i], level[i + 1]) : level[i]);
    }
    levels.push(next);
  }
  return levels;
}

export const rootOf = (levels: Buffer[][]) => levels[levels.length - 1][0];

export function proofFor(levels: Buffer[][], index: number): ProofStep[] {
  const proof: ProofStep[] = [];
  for (let level = 0; level < levels.length - 1; level++) {
    const nodes = levels[level];
    const isRight = index % 2 === 1;
    const siblingIndex = isRight ? index - 1 : index + 1;
    if (siblingIndex < nodes.length) {
      proof.push({ sibling: nodes[siblingIndex].toString('hex'), side: isRight ? 'L' : 'R' });
    }
    // else: promoted node, no step at this level
    index = Math.floor(index / 2);
  }
  return proof;
}

export function verifyProof(leafData: string, proof: ProofStep[], rootHex: string): boolean {
  let hash = hashLeaf(leafData);
  for (const step of proof) {
    const sibling = Buffer.from(step.sibling, 'hex');
    hash = step.side === 'L' ? hashNode(sibling, hash) : hashNode(hash, sibling);
  }
  return '0x' + hash.toString('hex') === rootHex.toLowerCase();
}
