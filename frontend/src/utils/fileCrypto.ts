// Client-side file encryption for FILE vault items.
//
// Each file gets its own random AES-256-GCM key. The stored blob is
//   [12-byte IV][ciphertext + 16-byte tag]
// with AAD "nexlock/v2|file|<itemId>", so a blob only decrypts as the file of
// the item it was made for. The key, the file name and the blob's SHA-256 are
// kept in the item's encrypted data (under the vault key), so the vault
// fingerprint also pins the exact file contents.
import { arrayBufferToBase64, base64ToArrayBuffer, stringToUint8Array, uint8ArrayToHex } from './crypto';

const subtle = () => globalThis.crypto.subtle;
export const fileAad = (itemId: string) => `nexlock/v2|file|${itemId}`;

/** What a FILE item stores in its encrypted data. */
export interface FileItemData {
  fileName: string;
  mimeType: string;
  size: number; // original size in bytes
  blobId: string; // where the ciphertext is stored
  sha256: string; // hex SHA-256 of the stored blob
  fileKey: string; // base64 AES-256 key
  notes?: string;
}

export async function sha256Hex(data: ArrayBuffer | Uint8Array): Promise<string> {
  return uint8ArrayToHex(new Uint8Array(await subtle().digest('SHA-256', data as BufferSource)));
}

export async function encryptFile(plain: ArrayBuffer, itemId: string) {
  const rawKey = globalThis.crypto.getRandomValues(new Uint8Array(32));
  const key = await subtle().importKey('raw', rawKey, 'AES-GCM', false, ['encrypt']);
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const sealed = new Uint8Array(
    await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: stringToUint8Array(fileAad(itemId)) as BufferSource }, key, plain)
  );
  const blob = new Uint8Array(12 + sealed.length);
  blob.set(iv);
  blob.set(sealed, 12);
  const fileKey = arrayBufferToBase64(rawKey);
  rawKey.fill(0);
  return { blob, fileKey, sha256: await sha256Hex(blob) };
}

export class FileIntegrityError extends Error {}

/** Checks the blob against the hash in the vault item, then decrypts it. */
export async function decryptFile(blob: ArrayBuffer, data: Pick<FileItemData, 'fileKey' | 'sha256'>, itemId: string) {
  if ((await sha256Hex(blob)) !== data.sha256) {
    throw new FileIntegrityError('This file does not match its fingerprint in your vault. It was changed or swapped on the server.');
  }
  const bytes = new Uint8Array(blob);
  const key = await subtle().importKey('raw', base64ToArrayBuffer(data.fileKey), 'AES-GCM', false, ['decrypt']);
  return subtle().decrypt(
    { name: 'AES-GCM', iv: bytes.slice(0, 12), additionalData: stringToUint8Array(fileAad(itemId)) as BufferSource },
    key,
    bytes.slice(12)
  );
}

export const formatBytes = (n: number) =>
  n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`;
