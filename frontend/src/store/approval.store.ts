import { create } from 'zustand';
import { api } from '../utils/api.js';
import { useAuthStore } from './auth.store.js';
import type { DecryptedItem } from './vault.store.js';
import {
  approverKeyId,
  createRequesterKey,
  decryptApprovalResponse,
  decryptRecoveryBlob,
  encryptApprovalResponse,
  encryptRecoveryBlob,
  generateApproverKey,
  generateRecoveryCode,
  isSealedSecret,
  openSealedSecret,
  sealSecret,
  unwrapItemKey,
  verificationCode,
  type SealedSecret,
} from '../utils/approvalCrypto.js';
import { deleteApproverKey, loadApproverKey, saveApproverKey } from '../utils/approverKeyStore.js';

export interface ApproverDevice {
  id: string;
  name: string;
  publicKey: string;
  createdAt: string;
  lastSeenAt: string;
}

/** A request this device sent to the phone, shown in the waiting dialog. */
export interface OutgoingAsk {
  itemName: string;
  code: string;
  expiresAt: number;
  status: 'waiting' | 'denied' | 'expired' | 'error';
  message?: string;
}

interface ApprovalState {
  device: ApproverDevice | null;
  // This device holds the approver key (the private key for device.publicKey)
  isApprover: boolean;
  loaded: boolean;
  ask: OutgoingAsk | null;

  load: () => Promise<void>;
  setUp: (name: string) => Promise<string>; // returns the recovery code
  restore: (recoveryCode: string) => Promise<void>;
  remove: (passwordHash: string) => Promise<void>;
  forgetLocal: () => void;

  seal: (password: string, itemId: string) => Promise<SealedSecret>;
  reveal: (item: DecryptedItem) => Promise<string>;
  cancelAsk: () => void;
  dismissAsk: () => void;
  reset: () => void;
}

export const isProtectedLogin = (item: DecryptedItem | null | undefined) =>
  !!item && item.type === 'LOGIN' && isSealedSecret(item.data?.protected);

const userId = () => {
  const id = useAuthStore.getState().user?.id;
  if (!id) throw new Error('Not signed in');
  return id;
};

const errorText = (err: any, fallback: string) => err?.response?.data?.error || err?.message || fallback;

const POLL_MS = 2000;
let activeAsk: { requestId: string; cancelled: boolean } | null = null;

export const useApprovalStore = create<ApprovalState>((set, get) => ({
  device: null,
  isApprover: false,
  loaded: false,
  ask: null,

  load: async () => {
    const uid = userId();
    const { data } = await api.get('/approvals/device');
    const device: ApproverDevice | null = data.device;
    const local = await loadApproverKey(uid);
    const isApprover = !!device && !!local && local.keyId === (await approverKeyId(device.publicKey));
    set({ device, isApprover, loaded: true });
  },

  setUp: async name => {
    const uid = userId();
    const key = await generateApproverKey();
    const recoveryCode = generateRecoveryCode();
    try {
      const recoveryBlob = await encryptRecoveryBlob(key.pkcs8, recoveryCode, uid);
      const { data } = await api.post('/approvals/device', { name, publicKey: key.publicKey, recoveryBlob });
      await saveApproverKey({ userId: uid, keyId: await approverKeyId(key.publicKey), privateKey: key.privateKey });
      set({ device: data.device, isApprover: true, loaded: true });
      return recoveryCode;
    } catch (err) {
      throw new Error(errorText(err, 'Could not set up phone approval.'));
    } finally {
      key.pkcs8.fill(0);
    }
  },

  restore: async recoveryCode => {
    const uid = userId();
    const device = get().device;
    if (!device) throw new Error('Phone approval is not set up.');
    const { data } = await api.get('/approvals/device/recovery');
    let privateKey: CryptoKey;
    try {
      privateKey = await decryptRecoveryBlob(data.recoveryBlob, recoveryCode, uid);
    } catch {
      throw new Error('That recovery code is not correct.');
    }
    await saveApproverKey({ userId: uid, keyId: await approverKeyId(device.publicKey), privateKey });
    set({ isApprover: true });
  },

  remove: async passwordHash => {
    try {
      await api.post('/approvals/device/remove', { passwordHash });
    } catch (err) {
      throw new Error(errorText(err, 'Could not turn off phone approval.'));
    }
    await deleteApproverKey(userId());
    set({ device: null, isApprover: false });
  },

  forgetLocal: () => {
    const uid = useAuthStore.getState().user?.id;
    if (uid) deleteApproverKey(uid);
    set({ isApprover: false });
  },

  seal: async (password, itemId) => {
    const device = get().device;
    if (!device) throw new Error('Phone approval is not set up.');
    return sealSecret(password, device.publicKey, itemId);
  },

  reveal: async item => {
    const sealed = item.data?.protected;
    if (!isSealedSecret(sealed)) return item.data?.password || '';
    const uid = userId();

    // On the approver itself, open it locally
    if (get().isApprover) {
      const local = await loadApproverKey(uid);
      if (local) {
        const itemKey = await unwrapItemKey(sealed, local.privateKey);
        try {
          return await openSealedSecret(sealed, itemKey, item.id);
        } finally {
          itemKey.fill(0);
        }
      }
    }

    // Otherwise ask the phone
    if (activeAsk) activeAsk.cancelled = true;
    const requester = await createRequesterKey();
    const code = await verificationCode(requester.publicKey, item.id);
    let created: { id: string; expiresAt: string };
    try {
      const site = item.data?.url ? safeHost(item.data.url) : item.name;
      created = (await api.post('/approvals/requests', { itemId: item.id, site, requesterKey: requester.publicKey })).data;
    } catch (err) {
      const message = errorText(err, 'Could not reach your phone.');
      set({ ask: { itemName: item.name, code, expiresAt: Date.now(), status: 'error', message } });
      throw new Error(message);
    }

    const me = { requestId: created.id, cancelled: false };
    activeAsk = me;
    set({ ask: { itemName: item.name, code, expiresAt: new Date(created.expiresAt).getTime(), status: 'waiting' } });

    try {
      while (!me.cancelled) {
        await new Promise(resolve => setTimeout(resolve, POLL_MS));
        if (me.cancelled) break;
        const { data } = await api.get(`/approvals/requests/${created.id}`);
        if (data.status === 'pending') continue;
        if (data.status === 'approved' && data.response) {
          const itemKey = await decryptApprovalResponse(data.response, requester, created.id);
          try {
            const password = await openSealedSecret(sealed, itemKey, item.id);
            set({ ask: null });
            return password;
          } finally {
            itemKey.fill(0);
          }
        }
        const status = data.status === 'denied' ? 'denied' : 'expired';
        set(state => ({ ask: state.ask && { ...state.ask, status } }));
        throw new Error(status === 'denied' ? 'Your phone denied the request.' : 'The request expired.');
      }
      api.post(`/approvals/requests/${created.id}/cancel`).catch(() => undefined);
      throw new Error('Request cancelled.');
    } catch (err: any) {
      if (!me.cancelled && get().ask?.status === 'waiting') {
        set(state => ({ ask: state.ask && { ...state.ask, status: 'error', message: errorText(err, 'Approval failed.') } }));
      }
      throw err;
    } finally {
      if (activeAsk === me) activeAsk = null;
    }
  },

  cancelAsk: () => {
    if (activeAsk) activeAsk.cancelled = true;
    set({ ask: null });
  },

  dismissAsk: () => set({ ask: null }),

  reset: () => {
    if (activeAsk) activeAsk.cancelled = true;
    set({ device: null, isApprover: false, loaded: false, ask: null });
  },
}));

function safeHost(url: string): string {
  try {
    return new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(url) ? url : `https://${url}`).host;
  } catch {
    return url.slice(0, 255);
  }
}

/* -------------------------------------------------------------------------
   Approver side: answering requests that arrive from other devices
   ------------------------------------------------------------------------- */

export interface IncomingRequest {
  id: string;
  itemId: string;
  site: string;
  requesterName: string;
  requesterKey: string;
  createdAt: string;
  expiresAt: string;
}

export async function fetchPendingRequests(): Promise<IncomingRequest[]> {
  const { data } = await api.get('/approvals/requests/pending');
  return data.requests;
}

export async function answerRequest(request: IncomingRequest, item: DecryptedItem | null, approve: boolean): Promise<void> {
  if (!approve) {
    await api.post(`/approvals/requests/${request.id}/respond`, { approve: false });
    return;
  }
  // The item and its sealed key come from this device's own decrypted vault,
  // never from the request, so the server cannot point an approval elsewhere.
  if (!item || !isSealedSecret(item.data?.protected)) throw new Error('This request is not for a protected login.');
  const local = await loadApproverKey(userId());
  if (!local) throw new Error('This device no longer holds the approver key.');

  const itemKey = await unwrapItemKey(item.data.protected, local.privateKey);
  try {
    const response = await encryptApprovalResponse(itemKey, request.requesterKey, request.id);
    await api.post(`/approvals/requests/${request.id}/respond`, { approve: true, response });
  } finally {
    itemKey.fill(0);
  }
}
