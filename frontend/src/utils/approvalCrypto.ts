// Phone approval cryptography. Pure Web Crypto, shared by the web app and the
// browser extension (no DOM, no storage).
//
// How a protected password is stored:
//   itemKey   = 32 random bytes, one per sealed password
//   secret    = AES-GCM(itemKey, password, AAD "approval-secret|itemId")
//   wrappedKey = RSA-OAEP(approver public key, itemKey)
// Both live inside the vault item's normal SVK-encrypted data, so the server sees
// neither. Only the approver device (the phone) holds the RSA private key, so only
// it can recover itemKey.
//
// How another device gets it:
//   1. The requester makes a fresh ECDH P-256 key pair and sends the public half.
//   2. Both screens show verificationCode(requesterKey, itemId). If the server
//      swapped the key, the codes differ and the user denies.
//   3. The phone unwraps itemKey and encrypts it to the requester's ECDH key
//      (ECDH + HKDF-SHA256 + AES-GCM, bound to the request ID).
//   4. The requester decrypts itemKey, then the password. The ECDH private key
//      never leaves memory and is dropped after one use.

import {
  arrayBufferToBase64,
  base64ToArrayBuffer,
  stringToUint8Array,
  uint8ArrayToHex,
  encryptData,
  decryptData,
  rsaWrap,
  rsaUnwrap,
} from './crypto';

const subtle = () => globalThis.crypto.subtle;
const RSA_PARAMS = { name: 'RSA-OAEP', hash: 'SHA-256' } as const;
const ECDH_PARAMS = { name: 'ECDH', namedCurve: 'P-256' } as const;

export const approvalAad = {
  secret: (itemId: string) => `nexlock/v2|approval-secret|${itemId}`,
  response: (requestId: string) => `nexlock/v2|approval-response|${requestId}`,
  code: (itemId: string, requesterKey: string) => `nexlock/v2|approval-code|${itemId}|${requesterKey}`,
  recovery: (userId: string) => `nexlock/v2|approver-recovery|${userId}`,
};

/** A password sealed to the approver device. Stored inside the item's encrypted data. */
export interface SealedSecret {
  v: 1;
  keyId: string; // Fingerprint of the approver public key it was sealed to
  wrappedKey: string; // itemKey, RSA-OAEP wrapped to the approver
  secret: string; // encryptData() JSON of the password under itemKey
}

export const isSealedSecret = (value: unknown): value is SealedSecret =>
  !!value &&
  typeof value === 'object' &&
  (value as SealedSecret).v === 1 &&
  typeof (value as SealedSecret).wrappedKey === 'string' &&
  typeof (value as SealedSecret).secret === 'string';

const importAesKey = (raw: Uint8Array, usages: KeyUsage[]) =>
  subtle().importKey('raw', raw as BufferSource, { name: 'AES-GCM' }, false, usages);

/** Short fingerprint of an approver public key (SPKI base64), to spot a key mismatch. */
export async function approverKeyId(publicKeySpki: string): Promise<string> {
  const digest = await subtle().digest('SHA-256', base64ToArrayBuffer(publicKeySpki));
  return uint8ArrayToHex(new Uint8Array(digest)).slice(0, 16);
}

/* ---------------------------------------------------------------- sealing */

export async function sealSecret(secret: string, approverPublicKey: string, itemId: string): Promise<SealedSecret> {
  const itemKey = globalThis.crypto.getRandomValues(new Uint8Array(32));
  try {
    const key = await importAesKey(itemKey, ['encrypt']);
    return {
      v: 1,
      keyId: await approverKeyId(approverPublicKey),
      wrappedKey: await rsaWrap(itemKey, approverPublicKey),
      secret: await encryptData(secret, key, approvalAad.secret(itemId)),
    };
  } finally {
    itemKey.fill(0);
  }
}

/** Phone side: recovers the item key with the approver private key. */
export function unwrapItemKey(sealed: SealedSecret, approverPrivateKey: CryptoKey): Promise<Uint8Array> {
  return rsaUnwrap(sealed.wrappedKey, approverPrivateKey);
}

export async function openSealedSecret(sealed: SealedSecret, itemKey: Uint8Array, itemId: string): Promise<string> {
  const key = await importAesKey(itemKey, ['decrypt']);
  return decryptData(sealed.secret, key, approvalAad.secret(itemId));
}

/* -------------------------------------------------------- approver keys */

export interface NewApproverKey {
  privateKey: CryptoKey; // Non-extractable, for this device's key store
  publicKey: string; // SPKI base64, sent to the server
  pkcs8: Uint8Array; // Raw private key, only to build the recovery blob; wipe after use
}

export async function generateApproverKey(): Promise<NewApproverKey> {
  const pair = await subtle().generateKey(
    { ...RSA_PARAMS, modulusLength: 3072, publicExponent: new Uint8Array([1, 0, 1]) },
    true,
    ['encrypt', 'decrypt']
  );
  const pkcs8 = new Uint8Array(await subtle().exportKey('pkcs8', pair.privateKey));
  const publicKey = arrayBufferToBase64(await subtle().exportKey('spki', pair.publicKey));
  return { privateKey: await importApproverPrivateKey(pkcs8), publicKey, pkcs8 };
}

export function importApproverPrivateKey(pkcs8: Uint8Array): Promise<CryptoKey> {
  return subtle().importKey('pkcs8', pkcs8 as BufferSource, RSA_PARAMS, false, ['decrypt']);
}

/* ------------------------------------------------------------ recovery */

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** 120 random bits as 24 Crockford base32 characters, in groups of 4. */
export function generateRecoveryCode(): string {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(15));
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += CROCKFORD[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  return out.match(/.{4}/g)!.join('-');
}

/** Uppercases, drops spaces and dashes, and maps easily confused letters. */
export function normalizeRecoveryCode(code: string): string {
  return code
    .toUpperCase()
    .replace(/[\s-]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1');
}

async function recoveryKey(code: string, userId: string): Promise<CryptoKey> {
  const base = await subtle().importKey('raw', stringToUint8Array(normalizeRecoveryCode(code)) as BufferSource, 'HKDF', false, [
    'deriveKey',
  ]);
  return subtle().deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: stringToUint8Array(approvalAad.recovery(userId)) as BufferSource },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptRecoveryBlob(pkcs8: Uint8Array, code: string, userId: string): Promise<string> {
  return encryptData(arrayBufferToBase64(pkcs8), await recoveryKey(code, userId), approvalAad.recovery(userId));
}

/** Throws if the code is wrong. */
export async function decryptRecoveryBlob(blob: string, code: string, userId: string): Promise<CryptoKey> {
  const pkcs8Base64 = await decryptData(blob, await recoveryKey(code, userId), approvalAad.recovery(userId));
  return importApproverPrivateKey(new Uint8Array(base64ToArrayBuffer(pkcs8Base64)));
}

/* -------------------------------------------------- request and answer */

export interface RequesterKey {
  keyPair: CryptoKeyPair;
  publicKey: string; // Raw P-256 point, base64
}

export async function createRequesterKey(): Promise<RequesterKey> {
  const keyPair = await subtle().generateKey(ECDH_PARAMS, false, ['deriveBits']);
  const publicKey = arrayBufferToBase64(await subtle().exportKey('raw', keyPair.publicKey));
  return { keyPair, publicKey };
}

/** The 6-digit code both screens show. Ties the request to its item and its ECDH key. */
export async function verificationCode(requesterKey: string, itemId: string): Promise<string> {
  const digest = new Uint8Array(
    await subtle().digest('SHA-256', stringToUint8Array(approvalAad.code(itemId, requesterKey)) as BufferSource)
  );
  const n = ((digest[0] << 24) | (digest[1] << 16) | (digest[2] << 8) | digest[3]) >>> 0;
  return String(n % 1_000_000).padStart(6, '0');
}

export const formatCode = (code: string) => `${code.slice(0, 3)} ${code.slice(3)}`;

async function responseKey(privateKey: CryptoKey, publicKey: CryptoKey, requestId: string): Promise<CryptoKey> {
  const shared = await subtle().deriveBits({ name: 'ECDH', public: publicKey }, privateKey, 256);
  const base = await subtle().importKey('raw', shared, 'HKDF', false, ['deriveKey']);
  return subtle().deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: stringToUint8Array(approvalAad.response(requestId)) as BufferSource },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

const importEcdhPublic = (rawBase64: string) =>
  subtle().importKey('raw', base64ToArrayBuffer(rawBase64), ECDH_PARAMS, false, []);

/** Phone side: encrypts the item key so only the requester can read it. */
export async function encryptApprovalResponse(itemKey: Uint8Array, requesterKey: string, requestId: string): Promise<string> {
  const ephemeral = await subtle().generateKey(ECDH_PARAMS, false, ['deriveBits']);
  const key = await responseKey(ephemeral.privateKey, await importEcdhPublic(requesterKey), requestId);
  const sealed = JSON.parse(await encryptData(arrayBufferToBase64(itemKey), key, approvalAad.response(requestId)));
  const phoneKey = arrayBufferToBase64(await subtle().exportKey('raw', ephemeral.publicKey));
  return JSON.stringify({ ...sealed, phoneKey });
}

/** Requester side: recovers the item key from the phone's answer. */
export async function decryptApprovalResponse(response: string, requester: RequesterKey, requestId: string): Promise<Uint8Array> {
  const { phoneKey, ...payload } = JSON.parse(response);
  const key = await responseKey(requester.keyPair.privateKey, await importEcdhPublic(phoneKey), requestId);
  const itemKeyBase64 = await decryptData(JSON.stringify(payload), key, approvalAad.response(requestId));
  return new Uint8Array(base64ToArrayBuffer(itemKeyBase64));
}
