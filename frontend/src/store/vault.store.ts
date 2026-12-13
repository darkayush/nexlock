import { create } from 'zustand';
import { api } from '../utils/api.js';
import { useAuthStore } from './auth.store.js';
import { encryptData, decryptData, isLegacyPayload, aad } from '../utils/crypto.js';
import {
  type Commitment,
  type ItemRecord,
  toRecord,
  vaultRoot,
  makeCommitment,
  verifyCommitmentTag,
  getSeqFloor,
  raiseSeqFloor,
} from '../utils/integrity.js';

export type VaultItemType = 'LOGIN' | 'NOTE' | 'CARD' | 'FILE';

export interface DecryptedItem {
  id: string;
  type: VaultItemType;
  name: string; // Plaintext
  data: any;    // Plaintext object (username, password, notes etc.)
  favorite: boolean;
  isTrash: boolean;
  createdAt: string;
  updatedAt: string;
}

export type IntegrityStatus = 'checking' | 'verified' | 'bootstrapped' | 'failed';

export interface VaultIntegrity {
  status: IntegrityStatus;
  detail: string;
  commitment: Commitment | null;
}

interface VaultState {
  items: DecryptedItem[];
  trashItems: DecryptedItem[];
  isLoading: boolean;
  error: string | null;
  integrity: VaultIntegrity;

  fetchItems: () => Promise<void>;
  fetchTrash: () => Promise<void>;
  // `data` may be a function of the new item's ID, for fields bound to it (phone-approval seals)
  createItem: (type: VaultItemType, name: string, data: any | ((id: string) => Promise<any>), favorite?: boolean) => Promise<boolean>;
  updateItem: (itemId: string, name: string, data: any, favorite?: boolean) => Promise<boolean>;
  toggleFavorite: (itemId: string) => Promise<void>;
  moveToTrash: (itemId: string) => Promise<void>;
  restoreFromTrash: (itemId: string) => Promise<void>;
  deletePermanently: (itemId: string) => Promise<void>;
  clearVault: () => void;
}

// Once every item of a vault has been re-encrypted with AAD, this device stops
// accepting legacy ciphertexts for that user. Otherwise a malicious server could
// replay an old, unbound (v1) ciphertext to swap item contents.
const migratedFlagKey = (userId: string) => `nexlock:vaultFormat:${userId}`;
const isVaultMigrated = (userId: string) => localStorage.getItem(migratedFlagKey(userId)) === '2';

// Encrypt name and data, each bound to this item's ID, type and field
const encryptItem = async (svk: CryptoKey, id: string, type: VaultItemType, name: string, data: any) => ({
  name: await encryptData(name, svk, aad.vaultItem(id, type, 'name')),
  encryptedData: await encryptData(JSON.stringify(data), svk, aad.vaultItem(id, type, 'data')),
});

// Helper to decrypt a single item from the database
const decryptDbItem = async (dbItem: any, svk: CryptoKey, requireAad: boolean): Promise<DecryptedItem> => {
  const options = { requireAad };
  const decryptedName = await decryptData(dbItem.name, svk, aad.vaultItem(dbItem.id, dbItem.type, 'name'), options);
  const decryptedDataJson = await decryptData(
    dbItem.encryptedData,
    svk,
    aad.vaultItem(dbItem.id, dbItem.type, 'data'),
    options
  );
  const decryptedData = JSON.parse(decryptedDataJson);

  return {
    id: dbItem.id,
    type: dbItem.type,
    name: decryptedName,
    data: decryptedData,
    favorite: dbItem.favorite,
    isTrash: dbItem.isTrash,
    createdAt: dbItem.createdAt,
    updatedAt: dbItem.updatedAt,
  };
};

const hasLegacyFields = (dbItem: any) => isLegacyPayload(dbItem.name) || isLegacyPayload(dbItem.encryptedData);

// Decrypt a batch, skipping items that fail (corrupted or tampered)
const decryptAll = async (dbItems: any[], svk: CryptoKey, requireAad: boolean) => {
  const decrypted = await Promise.all(
    dbItems.map(item =>
      decryptDbItem(item, svk, requireAad).catch(e => {
        console.error('Failed to decrypt item (corrupted or tampered):', item.id, e);
        return null;
      })
    )
  );
  return decrypted.filter((i): i is DecryptedItem => i !== null);
};

const sameRecord = (a: ItemRecord, b: ItemRecord) =>
  a.id === b.id &&
  a.type === b.type &&
  a.name === b.name &&
  a.encryptedData === b.encryptedData &&
  a.favorite === b.favorite &&
  a.isTrash === b.isTrash;

class IntegrityError extends Error {}

export const useVaultStore = create<VaultState>((set, get) => {
  // The vault state this device has verified against an authentic commitment.
  // New commitments are always computed from this, never from unverified server data.
  let verified: { records: Map<string, ItemRecord>; commitment: Commitment } | null = null;
  let loadInFlight: Promise<void> | null = null;

  const keys = () => {
    const { svk, ik, user } = useAuthStore.getState();
    if (!svk || !ik || !user) throw new Error('Vault is locked.');
    return { svk, ik, user };
  };

  const fail = (detail: string, commitment: Commitment | null = null) => {
    verified = null;
    set({ integrity: { status: 'failed', detail, commitment } });
  };

  /**
   * Loads all items and checks them against the latest commitment:
   * the tag must be ours, the seq must not go below what this device has seen,
   * and the root over the served items must match.
   */
  const loadAndVerify = async () => {
    const { svk, ik, user } = keys();
    set({ integrity: { status: 'checking', detail: 'Verifying vault integrity…', commitment: null } });

    const [itemsRes, trashRes, commitmentRes] = await Promise.all([
      api.get('/vault/items'),
      api.get('/vault/trash'),
      api.get('/integrity/vault-commitment'),
    ]);

    const dbItems: any[] = [...itemsRes.data, ...trashRes.data];
    const records = new Map(dbItems.map(i => [i.id, toRecord(i)] as const));
    const root = await vaultRoot(records.values());
    const commitment: Commitment | null = commitmentRes.data.commitment;
    const floor = getSeqFloor(user.id);

    if (!commitment) {
      if (floor > 0) {
        fail(`The server deleted your vault history (this device last saw commitment #${floor}).`);
      } else {
        // First commitment for this account: trust on first use
        const first = await makeCommitment(ik, user.id, 1, root);
        try {
          await api.post('/integrity/vault-commitment', first);
          verified = { records, commitment: first };
          raiseSeqFloor(user.id, 1);
          set({
            integrity: {
              status: 'bootstrapped',
              detail: 'Integrity tracking started now. Earlier changes could not be verified.',
              commitment: first,
            },
          });
        } catch (err: any) {
          if (err.response?.data?.code !== 'STALE_COMMITMENT') throw err;
          return loadAndVerify(); // another device bootstrapped first
        }
      }
    } else if (!(await verifyCommitmentTag(ik, user.id, commitment))) {
      fail('The latest vault commitment was not created by your devices. The server may have forged it.', commitment);
    } else if (commitment.seq < floor) {
      fail(`Rollback detected: the server is serving commitment #${commitment.seq}, but this device already saw #${floor}.`, commitment);
    } else if (commitment.root !== root) {
      fail('The vault on the server does not match your last commitment: items were added, changed or removed without your key.', commitment);
    } else {
      verified = { records, commitment };
      raiseSeqFloor(user.id, commitment.seq);
      set({
        integrity: { status: 'verified', detail: `Vault matches your commitment #${commitment.seq}.`, commitment },
      });
    }

    // Items are still shown when verification fails: each one is individually
    // authenticated by AES-GCM, but changes are blocked until it is resolved.
    const requireAad = isVaultMigrated(user.id);
    const [items, trashItems] = await Promise.all([
      decryptAll(itemsRes.data, svk, requireAad),
      decryptAll(trashRes.data, svk, requireAad),
    ]);
    set({ items, trashItems });

    if (!requireAad && verified) {
      if (await migrateLegacyItems(dbItems, [...items, ...trashItems])) {
        localStorage.setItem(migratedFlagKey(user.id), '2');
      }
    }
  };

  const load = () => {
    if (!loadInFlight) {
      set({ isLoading: true, error: null });
      loadInFlight = loadAndVerify()
        .catch((err: any) => {
          set({ error: err.response?.data?.error || err.message || 'Failed to fetch vault items.' });
        })
        .finally(() => {
          loadInFlight = null;
          set({ isLoading: false });
        });
    }
    return loadInFlight;
  };

  /**
   * Applies one change: computes the next vault state from the verified state,
   * commits to it, and sends the change together with the commitment. If another
   * device committed first (409), reloads, re-verifies and retries once.
   * Returns the server response after checking it stored exactly what was sent.
   */
  const mutate = async (
    change: (records: Map<string, ItemRecord>) => ItemRecord | null,
    send: (commitment: Commitment) => Promise<any>,
    extractRecord: (response: any) => any,
    { retryOnStale = true }: { retryOnStale?: boolean } = {}
  ) => {
    for (let attempt = 0; attempt < 2; attempt++) {
      const { ik, user } = keys();
      // The last load may have failed for a temporary reason (server restarting,
      // network error). Retry it once before refusing, unless integrity truly failed.
      if (!verified && get().integrity.status !== 'failed' && retryOnStale) {
        await load();
      }
      if (!verified) {
        throw new IntegrityError('Vault integrity check failed, so changes are disabled. See the Security dashboard.');
      }

      const next = new Map(verified.records);
      const expected = change(next);
      const commitment = await makeCommitment(ik, user.id, verified.commitment.seq + 1, await vaultRoot(next.values()));

      try {
        const response = await send(commitment);
        const stored = extractRecord(response.data);
        if (expected && (!stored || !sameRecord(toRecord(stored), expected))) {
          fail('The server stored something different from what this device sent.', commitment);
          throw new IntegrityError('The server stored a different item than was sent.');
        }

        verified = { records: next, commitment };
        raiseSeqFloor(user.id, commitment.seq);
        set({ integrity: { status: 'verified', detail: `Vault matches your commitment #${commitment.seq}.`, commitment } });
        return response;
      } catch (err: any) {
        if (err.response?.data?.code === 'STALE_COMMITMENT' && attempt === 0 && retryOnStale) {
          await load();
          continue;
        }
        throw err;
      }
    }
    throw new Error('Vault changed on another device. Please try again.');
  };

  // Re-encrypt legacy items in place with AAD. Returns true if no legacy items remain.
  const migrateLegacyItems = async (dbItems: any[], decrypted: DecryptedItem[]) => {
    const { svk } = keys();
    let allMigrated = true;

    for (const dbItem of dbItems.filter(hasLegacyFields)) {
      const item = decrypted.find(d => d.id === dbItem.id);
      if (!item) {
        allMigrated = false; // could not decrypt it; leave it for inspection
        continue;
      }
      try {
        const encrypted = await encryptItem(svk, item.id, item.type, item.name, item.data);
        await mutate(
          records => {
            const record = { ...records.get(item.id)!, ...encrypted };
            records.set(item.id, record);
            return record;
          },
          commitment => api.put(`/vault/items/${item.id}`, { ...encrypted, commitment }),
          data => data,
          // Runs inside a load; a retry would wait on that same load. The next load finishes the job.
          { retryOnStale: false }
        );
      } catch (err) {
        console.error('Failed to migrate item to authenticated format:', item.id, err);
        allMigrated = false;
      }
    }
    return allMigrated;
  };

  const findType = (itemId: string): VaultItemType | undefined =>
    [...get().items, ...get().trashItems].find(i => i.id === itemId)?.type;

  const errorMessage = (err: any, fallback: string) => err.response?.data?.error || err.message || fallback;

  // Toggle a flag on an existing record
  const flip = (itemId: string, field: 'favorite' | 'isTrash', value?: boolean) => (records: Map<string, ItemRecord>) => {
    const current = records.get(itemId);
    if (!current) throw new IntegrityError('Item is not part of the verified vault state.');
    const record = { ...current, [field]: value ?? !current[field] };
    records.set(itemId, record);
    return record;
  };

  return {
    items: [],
    trashItems: [],
    isLoading: false,
    error: null,
    integrity: { status: 'checking', detail: 'Not checked yet.', commitment: null },

    clearVault: () => {
      verified = null;
      set({ items: [], trashItems: [], error: null, integrity: { status: 'checking', detail: 'Not checked yet.', commitment: null } });
    },

    fetchItems: () => load(),

    // Items and trash are verified together, so both share one load
    fetchTrash: () => load(),

    createItem: async (type, name, data, favorite = false) => {
      set({ isLoading: true, error: null });
      try {
        const { svk } = keys();
        // 1. Choose the ID client-side so the ciphertext can be bound to it
        const id = window.crypto.randomUUID();
        const itemData = typeof data === 'function' ? await data(id) : data;
        const encrypted = await encryptItem(svk, id, type, name, itemData);
        const record: ItemRecord = { id, type, ...encrypted, favorite, isTrash: false };

        // 2. Send it with the commitment to the new vault state
        const response = await mutate(
          records => {
            records.set(id, record);
            return record;
          },
          commitment => api.post('/vault/items', { id, type, ...encrypted, favorite, commitment }),
          res => res
        );

        // 3. Decrypt response and add to state (also verifies the server stored it intact)
        const newItem = await decryptDbItem(response.data, svk, true);
        set(state => ({ items: [newItem, ...state.items], isLoading: false }));
        return true;
      } catch (err: any) {
        set({ error: errorMessage(err, 'Failed to create vault item.'), isLoading: false });
        return false;
      }
    },

    updateItem: async (itemId, name, data, favorite) => {
      const type = findType(itemId);
      if (!type) {
        set({ error: 'Item not found.' });
        return false;
      }

      set({ isLoading: true, error: null });
      try {
        const { svk } = keys();
        const encrypted = await encryptItem(svk, itemId, type, name, data);

        const response = await mutate(
          records => {
            const current = records.get(itemId);
            if (!current) throw new IntegrityError('Item is not part of the verified vault state.');
            const record = { ...current, ...encrypted, ...(favorite !== undefined ? { favorite: !!favorite } : {}) };
            records.set(itemId, record);
            return record;
          },
          commitment => api.put(`/vault/items/${itemId}`, { ...encrypted, favorite, commitment }),
          res => res
        );

        const updatedItem = await decryptDbItem(response.data, svk, true);
        set(state => ({
          items: state.items.map(item => (item.id === itemId ? updatedItem : item)),
          isLoading: false,
        }));
        return true;
      } catch (err: any) {
        set({ error: errorMessage(err, 'Failed to update vault item.'), isLoading: false });
        return false;
      }
    },

    toggleFavorite: async (itemId) => {
      try {
        await mutate(
          flip(itemId, 'favorite'),
          commitment => api.patch(`/vault/items/${itemId}/favorite`, { commitment }),
          res => res
        );
        set(state => ({
          items: state.items.map(item => (item.id === itemId ? { ...item, favorite: !item.favorite } : item)),
        }));
      } catch (err: any) {
        console.error('Failed to toggle favorite:', err);
        set({ error: errorMessage(err, 'Failed to toggle favorite.') });
      }
    },

    moveToTrash: async (itemId) => {
      try {
        const { svk, user } = keys();
        const response = await mutate(
          flip(itemId, 'isTrash', true),
          commitment => api.patch(`/vault/items/${itemId}/trash`, { commitment }),
          res => res.item
        );
        const trashedItem = await decryptDbItem(response.data.item, svk, isVaultMigrated(user.id));
        set(state => ({
          items: state.items.filter(item => item.id !== itemId),
          trashItems: [trashedItem, ...state.trashItems],
        }));
      } catch (err: any) {
        console.error('Failed to move to trash:', err);
        set({ error: errorMessage(err, 'Failed to move item to trash.') });
      }
    },

    restoreFromTrash: async (itemId) => {
      try {
        const { svk, user } = keys();
        const response = await mutate(
          flip(itemId, 'isTrash', false),
          commitment => api.patch(`/vault/items/${itemId}/restore`, { commitment }),
          res => res.item
        );
        const restoredItem = await decryptDbItem(response.data.item, svk, isVaultMigrated(user.id));
        set(state => ({
          trashItems: state.trashItems.filter(item => item.id !== itemId),
          items: [restoredItem, ...state.items],
        }));
      } catch (err: any) {
        console.error('Failed to restore item:', err);
        set({ error: errorMessage(err, 'Failed to restore item.') });
      }
    },

    deletePermanently: async (itemId) => {
      try {
        await mutate(
          records => {
            if (!records.delete(itemId)) throw new IntegrityError('Item is not part of the verified vault state.');
            return null;
          },
          commitment => api.delete(`/vault/items/${itemId}`, { data: { commitment } }),
          () => null
        );
        set(state => ({ trashItems: state.trashItems.filter(item => item.id !== itemId) }));
      } catch (err: any) {
        console.error('Failed to delete item permanently:', err);
        set({ error: errorMessage(err, 'Failed to delete item.') });
      }
    },
  };
});
