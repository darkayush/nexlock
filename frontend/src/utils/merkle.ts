// Binary SHA-256 Merkle tree. Must stay byte-for-byte identical to
// backend/src/integrity/merkle.ts.
//
//   leaf hash = sha256(0x00 || utf8(data))
//   node hash = sha256(0x01 || left || right)
//
// An odd node at the end of a level is promoted unchanged (never duplicated).

const encoder = new TextEncoder();

const sha256 = async (...parts: Uint8Array[]): Promise<Uint8Array> => {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const joined = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    joined.set(part, offset);
    offset += part.length;
  }
  return new Uint8Array(await crypto.subtle.digest('SHA-256', joined));
};

export const toHex = (bytes: Uint8Array) => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
const fromHex = (hex: string) => new Uint8Array((hex.match(/.{2}/g) || []).map(b => parseInt(b, 16)));

export const sha256Hex = async (text: string) => toHex(await sha256(encoder.encode(text)));

export const hashLeaf = (data: string) => sha256(new Uint8Array([0x00]), encoder.encode(data));
const hashNode = (left: Uint8Array, right: Uint8Array) => sha256(new Uint8Array([0x01]), left, right);

const emptyRoot = () => sha256(encoder.encode('nexlock/v1/empty-tree'));

export interface ProofStep {
  sibling: string;
  side: 'L' | 'R';
}

/** Root (hex, no 0x) of the tree over the given leaf preimages, in order. */
export async function merkleRootHex(leafData: string[]): Promise<string> {
  if (leafData.length === 0) return toHex(await emptyRoot());
  let level = await Promise.all(leafData.map(hashLeaf));
  while (level.length > 1) {
    const next: Uint8Array[] = [];
    for (let i = 0; i < level.length; i += 2) {
      next.push(i + 1 < level.length ? await hashNode(level[i], level[i + 1]) : level[i]);
    }
    level = next;
  }
  return toHex(level[0]);
}

/** Checks that leafData is included under rootHex (0x-prefixed or not). */
export async function verifyProof(leafData: string, proof: ProofStep[], rootHex: string): Promise<boolean> {
  let hash = await hashLeaf(leafData);
  for (const step of proof) {
    if (!/^[0-9a-f]{64}$/.test(step.sibling) || (step.side !== 'L' && step.side !== 'R')) return false;
    const sibling = fromHex(step.sibling);
    hash = step.side === 'L' ? await hashNode(sibling, hash) : await hashNode(hash, sibling);
  }
  return toHex(hash) === rootHex.toLowerCase().replace(/^0x/, '');
}
