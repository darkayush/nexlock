// Login, unlock and vault loading. All key derivation and decryption is the web
// app's own code (frontend/src/utils), bundled in at build time.
import {
  deriveMasterKey,
  deriveSubkeyBytes,
  deriveEK,
  decryptSVK,
  decryptData,
  importIK,
  aad,
  arrayBufferToBase64,
  base64ToArrayBuffer,
  uint8ArrayToHex,
} from '../../../frontend/src/utils/crypto.js';
import { toRecord, vaultRoot, verifyCommitmentTag, type Commitment } from '../../../frontend/src/utils/commitment.js';
import { isSealedSecret, type SealedSecret } from '../../../frontend/src/utils/approvalCrypto.js';
import { authedRequest, publicRequest } from './api.js';
import { local, session, getSeqFloor, raiseSeqFloor, type Account } from './storage.js';

export interface Login {
  id: string;
  name: string;
  username: string;
  password: string; // empty when sealed
  url: string;
  favorite: boolean;
  sealed?: SealedSecret; // set for logins that need phone approval
}

export type IntegrityState =
  | { status: 'verified'; detail: string }
  | { status: 'unverified'; detail: string } // no commitment yet: open the web app once
  | { status: 'failed'; detail: string };

export interface VaultView {
  logins: Login[];
  integrity: IntegrityState;
  skipped: number; // items that could not be decrypted
}

/** Keys from the master password. The master key itself is never stored. */
async function keysFromPassword(password: string, salt: string) {
  const mk = await deriveMasterKey(password, salt);
  const [ek, ahBytes, ikBytes] = await Promise.all([
    deriveEK(mk),
    deriveSubkeyBytes(mk, 'auth_hash'),
    deriveSubkeyBytes(mk, 'integrity_key'),
  ]);
  mk.fill(0);
  return { ek, authHash: uint8ArrayToHex(ahBytes), ikBytes };
}

/** Decrypts the vault key and keeps it (and IK) in memory-only session storage. */
async function openVault(protectedSVK: string, ek: CryptoKey, ikBytes: Uint8Array) {
  const svk = await decryptSVK(protectedSVK, ek); // throws on a wrong password
  const svkRaw = await crypto.subtle.exportKey('raw', svk);
  await session.set({ svk: arrayBufferToBase64(svkRaw), ik: arrayBufferToBase64(ikBytes) });
  ikBytes.fill(0);
}

export type LoginResult = { ok: true } | { ok: false; needsCode: true };

export async function login(server: string, email: string, password: string, code?: string): Promise<LoginResult> {
  const { salt } = await publicRequest<{ salt: string }>(server, 'GET', `/auth/salt?email=${encodeURIComponent(email)}`);
  const { ek, authHash, ikBytes } = await keysFromPassword(password, salt);

  const res = await publicRequest(server, 'POST', '/auth/login', {
    email,
    passwordHash: authHash,
    ...(code ? { twoFactorCode: code } : {}),
  });
  if (res.requires2Factor) return { ok: false, needsCode: true };

  const account: Account = { userId: res.user.id, email: res.user.email, salt, protectedSVK: res.protectedSVK };
  await local.set({ account, refreshToken: res.refreshToken });
  await session.set({ accessToken: res.accessToken });
  await openVault(res.protectedSVK, ek, ikBytes);
  return { ok: true };
}

/** Unlock with the master password, offline: only the stored encrypted key is needed. */
export async function unlock(password: string): Promise<boolean> {
  const { account } = await local.get();
  if (!account) return false;
  const { ek, ikBytes } = await keysFromPassword(password, account.salt);
  try {
    await openVault(account.protectedSVK, ek, ikBytes);
    return true;
  } catch {
    return false;
  }
}

export async function lock(): Promise<void> {
  const { accessToken } = await session.get();
  await session.clear();
  // Keep the access token: locking is not logging out
  if (accessToken) await session.set({ accessToken });
}

export async function logout(server: string): Promise<void> {
  try {
    await authedRequest(server, 'POST', '/auth/logout');
  } catch {
    // Already ended or offline: forget it locally anyway
  }
  await session.clear();
  await local.remove(['refreshToken', 'account']);
}

export async function isUnlocked(): Promise<boolean> {
  const { svk, ik } = await session.get();
  return !!(svk && ik);
}

async function sessionKeys() {
  const { svk, ik } = await session.get();
  if (!svk || !ik) throw new Error('Vault is locked.');
  const svkKey = await crypto.subtle.importKey('raw', base64ToArrayBuffer(svk), { name: 'AES-GCM' }, false, ['decrypt']);
  const ikKey = await importIK(new Uint8Array(base64ToArrayBuffer(ik)));
  return { svk: svkKey, ik: ikKey };
}

/**
 * Same check as the web app: the server's vault must match the latest
 * commitment signed with this user's IK, and must not be older than one already
 * seen. The extension only reads; it never creates commitments.
 */
async function checkIntegrity(userId: string, ik: CryptoKey, dbItems: any[], commitment: Commitment | null): Promise<IntegrityState> {
  const floor = await getSeqFloor(userId);
  if (!commitment) {
    return floor > 0
      ? { status: 'failed', detail: `The server deleted your vault history (last seen #${floor}).` }
      : { status: 'unverified', detail: 'Not checked yet. Open the web vault once to start integrity tracking.' };
  }
  if (!(await verifyCommitmentTag(ik, userId, commitment))) {
    return { status: 'failed', detail: 'The vault fingerprint was not signed by your devices.' };
  }
  if (commitment.seq < floor) {
    return { status: 'failed', detail: `Rollback: the server sent #${commitment.seq}, but #${floor} was already seen.` };
  }
  const root = await vaultRoot(dbItems.map(toRecord));
  if (root !== commitment.root) {
    return { status: 'failed', detail: 'The vault on the server does not match your signed fingerprint.' };
  }
  await raiseSeqFloor(userId, commitment.seq);
  return { status: 'verified', detail: `Matches your signed fingerprint #${commitment.seq}.` };
}

export async function loadVault(server: string): Promise<VaultView> {
  const { account } = await local.get();
  if (!account) throw new Error('Not logged in.');
  const { svk, ik } = await sessionKeys();

  const [items, trash, commitmentRes] = await Promise.all([
    authedRequest<any[]>(server, 'GET', '/vault/items'),
    authedRequest<any[]>(server, 'GET', '/vault/trash'),
    authedRequest<{ commitment: Commitment | null }>(server, 'GET', '/integrity/vault-commitment'),
  ]);

  // The fingerprint covers every item, including trash and non-login items
  const integrity = await checkIntegrity(account.userId, ik, [...items, ...trash], commitmentRes.commitment);

  let skipped = 0;
  const logins: Login[] = [];
  for (const item of items) {
    if (item.type !== 'LOGIN' || item.isTrash) continue;
    try {
      // AAD binds each ciphertext to this item's ID, type and field: the server
      // cannot swap one item's password into another
      const name = await decryptData(item.name, svk, aad.vaultItem(item.id, item.type, 'name'));
      const data = JSON.parse(await decryptData(item.encryptedData, svk, aad.vaultItem(item.id, item.type, 'data')));
      logins.push({
        id: item.id,
        name,
        username: data.username || '',
        password: data.password || '',
        url: data.url || '',
        favorite: !!item.favorite,
        ...(isSealedSecret(data.protected) ? { sealed: data.protected } : {}),
      });
    } catch {
      skipped++;
    }
  }
  logins.sort((a, b) => Number(b.favorite) - Number(a.favorite) || a.name.localeCompare(b.name));
  return { logins, integrity, skipped };
}
