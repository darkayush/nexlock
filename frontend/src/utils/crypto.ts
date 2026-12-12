import { argon2id } from 'hash-wasm';

// Helper: Convert ArrayBuffer or Uint8Array to Base64
export function arrayBufferToBase64(buffer: ArrayBuffer | Uint8Array): string {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return window.btoa(binary);
}

// Helper: Convert Base64 to ArrayBuffer
export function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binaryString = window.atob(base64);
  const bytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes.buffer;
}

// Helper: Convert string to Uint8Array
export function stringToUint8Array(str: string): Uint8Array {
  return new TextEncoder().encode(str);
}

// Helper: Convert Uint8Array to Hex string
export function uint8ArrayToHex(arr: Uint8Array): string {
  return Array.from(arr)
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}

// Helper: Convert Hex string to Uint8Array
export function hexToUint8Array(hex: string): Uint8Array {
  const matches = hex.match(/.{1,2}/g);
  if (!matches) return new Uint8Array(0);
  return new Uint8Array(matches.map(byte => parseInt(byte, 16)));
}

/**
 * Derives the 256-bit Master Key (MK) from the master password and salt using Argon2id.
 */
export async function deriveMasterKey(password: string, saltHex: string): Promise<Uint8Array> {
  const passwordBytes = stringToUint8Array(password);
  const saltBytes = hexToUint8Array(saltHex);

  const hashBinary = await argon2id({
    password: passwordBytes,
    salt: saltBytes,
    iterations: 3,
    memorySize: 65536, // 64 MB
    parallelism: 4,
    hashLength: 32,
    outputType: 'binary',
  });

  return hashBinary;
}

/**
 * Derives the Encryption Key (EK) from the Master Key (MK) using HMAC-SHA256.
 * EK is imported as a CryptoKey for AES-GCM.
 */
export async function deriveEK(masterKey: Uint8Array): Promise<CryptoKey> {
  const hmacKey = await window.crypto.subtle.importKey(
    'raw',
    masterKey as any,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const ekBuffer = await window.crypto.subtle.sign(
    'HMAC',
    hmacKey,
    stringToUint8Array('encryption_key') as any
  );

  return window.crypto.subtle.importKey(
    'raw',
    ekBuffer,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

/**
 * Derives the Authentication Hash (AH) from the Master Key (MK) using HMAC-SHA256.
 * Returned as a Hex string to be sent to the server.
 */
export async function deriveAH(masterKey: Uint8Array): Promise<string> {
  const hmacKey = await window.crypto.subtle.importKey(
    'raw',
    masterKey as any,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const ahBuffer = await window.crypto.subtle.sign(
    'HMAC',
    hmacKey,
    stringToUint8Array('auth_hash') as any
  );

  return uint8ArrayToHex(new Uint8Array(ahBuffer));
}

/**
 * Derives the Integrity Key (IK) from the Master Key (MK) using HMAC-SHA256.
 * IK authenticates vault commitments (see utils/integrity.ts). It never leaves
 * the client, so the server cannot produce a commitment the client accepts.
 */
export async function deriveIK(masterKey: Uint8Array): Promise<CryptoKey> {
  const hmacKey = await window.crypto.subtle.importKey(
    'raw',
    masterKey as any,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const ikBuffer = await window.crypto.subtle.sign(
    'HMAC',
    hmacKey,
    stringToUint8Array('integrity_key') as any
  );

  return window.crypto.subtle.importKey(
    'raw',
    ikBuffer,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
}

/**
 * Generates a cryptographically secure random 256-bit AES-GCM key.
 */
export async function generateRandomKey(): Promise<CryptoKey> {
  return window.crypto.subtle.generateKey(
    {
      name: 'AES-GCM',
      length: 256,
    },
    true, // extractable
    ['encrypt', 'decrypt']
  );
}

/**
 * Exports a CryptoKey to raw base64 string.
 */
export async function exportKeyToBase64(key: CryptoKey): Promise<string> {
  const rawKey = await window.crypto.subtle.exportKey('raw', key);
  return arrayBufferToBase64(rawKey);
}

/**
 * Imports a CryptoKey from raw base64 string.
 */
export async function importKeyFromBase64(base64Str: string): Promise<CryptoKey> {
  const rawBuffer = base64ToArrayBuffer(base64Str);
  return window.crypto.subtle.importKey(
    'raw',
    rawBuffer,
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt']
  );
}

// Ciphertext format versions:
//   v1 (legacy, no "v" field): AES-256-GCM with no associated data
//   v2: AES-256-GCM with associated data (AAD) naming what the ciphertext is.
//       AAD is authenticated but not encrypted, so a v2 ciphertext only decrypts
//       in the context it was created for: the server cannot swap ciphertexts
//       between items, between fields, or between users' key slots.
export const CIPHERTEXT_VERSION = 2;

export interface DecryptOptions {
  // Reject legacy v1 payloads (used once a vault has been fully migrated, so a
  // malicious server cannot downgrade a ciphertext to strip its AAD binding)
  requireAad?: boolean;
}

/**
 * Encrypts data client-side using AES-256-GCM.
 * Web Crypto GCM automatically appends the 128-bit authentication tag at the end.
 * Pass `aad` to bind the ciphertext to its context (v2 format).
 */
export async function encryptData(plaintext: string, key: CryptoKey, aad?: string): Promise<string> {
  const iv = window.crypto.getRandomValues(new Uint8Array(12));
  const plaintextBytes = stringToUint8Array(plaintext);

  const encryptedBuffer = await window.crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: iv as any,
      ...(aad !== undefined ? { additionalData: stringToUint8Array(aad) as any } : {}),
    },
    key,
    plaintextBytes as any
  );

  const payload = {
    ...(aad !== undefined ? { v: CIPHERTEXT_VERSION } : {}),
    ciphertext: arrayBufferToBase64(encryptedBuffer),
    iv: arrayBufferToBase64(iv),
  };

  return JSON.stringify(payload);
}

/** True if the payload uses the legacy v1 format (no AAD binding). */
export function isLegacyPayload(encryptedPayloadJson: string): boolean {
  try {
    return JSON.parse(encryptedPayloadJson).v === undefined;
  } catch {
    return false;
  }
}

/**
 * Decrypts data client-side using AES-256-GCM.
 * v2 payloads are decrypted with `aad`; decryption fails if the context differs.
 */
export async function decryptData(
  encryptedPayloadJson: string,
  key: CryptoKey,
  aad?: string,
  options: DecryptOptions = {}
): Promise<string> {
  try {
    const { v, ciphertext, iv } = JSON.parse(encryptedPayloadJson);

    if (v !== undefined && v !== CIPHERTEXT_VERSION) {
      throw new Error(`Unsupported ciphertext version ${v}`);
    }
    if (v === undefined && options.requireAad) {
      throw new Error('Legacy ciphertext rejected: this vault has been migrated to authenticated format');
    }
    if (v === CIPHERTEXT_VERSION && aad === undefined) {
      throw new Error('Missing associated data for v2 ciphertext');
    }

    const ciphertextBuffer = base64ToArrayBuffer(ciphertext);
    const ivBuffer = base64ToArrayBuffer(iv);

    const decryptedBuffer = await window.crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: new Uint8Array(ivBuffer) as any,
        ...(v === CIPHERTEXT_VERSION ? { additionalData: stringToUint8Array(aad!) as any } : {}),
      },
      key,
      ciphertextBuffer
    );

    return new TextDecoder().decode(decryptedBuffer);
  } catch (error) {
    console.error('Decryption failed:', error);
    throw new Error('Decryption failed: invalid key or corrupted payload');
  }
}

// AAD strings. Each names exactly one slot, so a ciphertext is only valid there.
export const aad = {
  vaultItem: (itemId: string, type: string, field: 'name' | 'data') =>
    `nexlock/v2|vault-item|${itemId}|${type}|${field}`,
  privateKey: (userId: string) => `nexlock/v2|private-key|${userId}`,
};

/* -------------------------------------------------------------------------
   RSA-OAEP key wrapping (sharing keys, org keys, emergency access)
   ------------------------------------------------------------------------- */

const RSA_PARAMS = { name: 'RSA-OAEP', hash: 'SHA-256' } as const;

export async function generateSharingKeyPair(): Promise<CryptoKeyPair> {
  return window.crypto.subtle.generateKey(
    { ...RSA_PARAMS, modulusLength: 3072, publicExponent: new Uint8Array([1, 0, 1]) },
    true, // extractable once, so the private key can be encrypted for storage
    ['encrypt', 'decrypt']
  );
}

export async function importRsaPublicKey(spkiBase64: string): Promise<CryptoKey> {
  return window.crypto.subtle.importKey('spki', base64ToArrayBuffer(spkiBase64), RSA_PARAMS, false, ['encrypt']);
}

/** Encrypts raw key bytes to a recipient's public key. Returns base64. */
export async function rsaWrap(rawKey: Uint8Array, recipientPublicKeyBase64: string): Promise<string> {
  const publicKey = await importRsaPublicKey(recipientPublicKeyBase64);
  const wrapped = await window.crypto.subtle.encrypt({ name: 'RSA-OAEP' }, publicKey, rawKey as any);
  return arrayBufferToBase64(wrapped);
}

/** Decrypts key bytes that were wrapped to our public key. */
export async function rsaUnwrap(wrappedBase64: string, privateKey: CryptoKey): Promise<Uint8Array> {
  const raw = await window.crypto.subtle.decrypt({ name: 'RSA-OAEP' }, privateKey, base64ToArrayBuffer(wrappedBase64));
  return new Uint8Array(raw);
}

/** Exports and encrypts a private key with EK, bound to the user (v2 format). */
export async function encryptPrivateKey(privateKey: CryptoKey, ek: CryptoKey, userId: string): Promise<string> {
  const pkcs8 = await window.crypto.subtle.exportKey('pkcs8', privateKey);
  return encryptData(arrayBufferToBase64(pkcs8), ek, aad.privateKey(userId));
}

/** Decrypts the stored private key and imports it as non-extractable. */
export async function decryptPrivateKey(privateKeyEnc: string, ek: CryptoKey, userId: string): Promise<CryptoKey> {
  const pkcs8Base64 = await decryptData(privateKeyEnc, ek, aad.privateKey(userId));
  return window.crypto.subtle.importKey('pkcs8', base64ToArrayBuffer(pkcs8Base64), RSA_PARAMS, false, ['decrypt']);
}

/**
 * Encrypts the Symmetric Vault Key (SVK) using the Encryption Key (EK).
 */
export async function encryptSVK(svk: CryptoKey, ek: CryptoKey): Promise<string> {
  const rawSvk = await window.crypto.subtle.exportKey('raw', svk);
  const iv = window.crypto.getRandomValues(new Uint8Array(12));

  const encryptedBuffer = await window.crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: iv as any,
    },
    ek,
    rawSvk as any
  );

  const payload = {
    ciphertext: arrayBufferToBase64(encryptedBuffer),
    iv: arrayBufferToBase64(iv),
  };

  return JSON.stringify(payload);
}

/**
 * Decrypts the Symmetric Vault Key (SVK) using the Encryption Key (EK).
 */
export async function decryptSVK(protectedSVKJson: string, ek: CryptoKey): Promise<CryptoKey> {
  const { ciphertext, iv } = JSON.parse(protectedSVKJson);

  const ciphertextBuffer = base64ToArrayBuffer(ciphertext);
  const ivBuffer = base64ToArrayBuffer(iv);

  const decryptedBuffer = await window.crypto.subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: new Uint8Array(ivBuffer) as any,
    },
    ek,
    ciphertextBuffer
  );

  return window.crypto.subtle.importKey(
    'raw',
    decryptedBuffer,
    { name: 'AES-GCM', length: 256 },
    true, // extractable (so we can re-encrypt on master password changes)
    ['encrypt', 'decrypt']
  );
}

/**
 * Helper: Generate a random 128-bit hex salt.
 */
export function generateRandomSaltHex(): string {
  const randomBytes = window.crypto.getRandomValues(new Uint8Array(16));
  return uint8ArrayToHex(randomBytes);
}
