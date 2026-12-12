import { useState, useEffect } from 'react';

const DB_NAME = 'NexLockOffline';
const DB_VERSION = 1;
const STORE_NAME = 'vault_ciphertext';

export const useOffline = () => {
  const [isOnline, setIsOnline] = useState(navigator.onLine);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Helper to open IndexedDB
  const openDB = (): Promise<IDBDatabase> => {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        }
      };

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  };

  // Save encrypted items to IndexedDB
  const cacheEncryptedVault = async (items: any[]) => {
    try {
      const db = await openDB();
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);

      // Clear old entries
      store.clear();

      for (const item of items) {
        // Store only the ciphertexts (zero-knowledge preserved!)
        store.put({
          id: item.id,
          type: item.type,
          name: item.name,
          encryptedData: item.encryptedData,
          favorite: item.favorite,
          isTrash: item.isTrash,
          updatedAt: item.updatedAt,
        });
      }
    } catch (error) {
      console.error('Failed to cache vault offline:', error);
    }
  };

  // Retrieve cached encrypted items
  const loadCachedVault = async (): Promise<any[]> => {
    try {
      const db = await openDB();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const request = store.getAll();

        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    } catch (error) {
      console.error('Failed to load cached vault:', error);
      return [];
    }
  };

  return {
    isOnline,
    cacheEncryptedVault,
    loadCachedVault,
  };
};
