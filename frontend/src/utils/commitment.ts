// Vault commitments: the Merkle root over every item, signed with the
// Integrity Key (IK). Pure functions with no browser-page or network
// dependencies, shared by the web app (utils/integrity.ts) and the browser
// extension (extension/src), so both check a vault exactly the same way.
import { merkleRootHex, sha256Hex } from './merkle.js';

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

const encoder = new TextEncoder();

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
