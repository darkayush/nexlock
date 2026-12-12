// Leaf and hash-chain preimages. JSON arrays keep fields unambiguous: a value
// containing a separator cannot shift into the next field.
// Must match frontend/src/utils/integrity.ts.
import crypto from 'crypto';

export const AUDIT_GENESIS_HASH = '0'.repeat(64);

export const vaultLeafData = (userId: string, seq: number, root: string, tag: string) =>
  JSON.stringify(['nexlock/v1/vault', userId, seq, root, tag]);

export const auditLeafData = (userId: string, chainSeq: number, hash: string) =>
  JSON.stringify(['nexlock/v1/audit', userId, chainSeq, hash]);

export const auditEntryHash = (entry: {
  prevHash: string;
  chainSeq: number;
  userId: string;
  action: string;
  details: string | null;
  createdAt: Date;
}) =>
  crypto
    .createHash('sha256')
    .update(
      JSON.stringify([
        'nexlock/v1/audit-entry',
        entry.prevHash,
        entry.chainSeq,
        entry.userId,
        entry.action,
        entry.details,
        entry.createdAt.toISOString(),
      ])
    )
    .digest('hex');
