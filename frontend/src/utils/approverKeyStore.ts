// Keeps this device's approver private key in IndexedDB, one per account.
// The key is a non-extractable CryptoKey: the browser stores it, but no script
// (ours included) can read its bytes back out. It is only usable here.

const DB_NAME = 'nexlock-approver';
const STORE = 'keys';

export interface StoredApproverKey {
  userId: string;
  keyId: string; // approverKeyId() of the matching public key
  privateKey: CryptoKey;
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'userId' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function run<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const request = action(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(request.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function loadApproverKey(userId: string): Promise<StoredApproverKey | null> {
  try {
    return (await run<StoredApproverKey | undefined>('readonly', store => store.get(userId))) ?? null;
  } catch {
    return null; // IndexedDB unavailable (e.g. some private modes): not an approver
  }
}

export async function saveApproverKey(entry: StoredApproverKey): Promise<void> {
  await run('readwrite', store => store.put(entry));
  // Ask the browser not to evict it under storage pressure (best effort)
  await navigator.storage?.persist?.().catch(() => false);
}

export async function deleteApproverKey(userId: string): Promise<void> {
  await run('readwrite', store => store.delete(userId)).catch(() => undefined);
}
