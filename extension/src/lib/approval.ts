// Phone approval from the extension. A protected login's password is sealed to
// the user's approver device (their phone); this asks the phone for the key
// that opens it. Same protocol as the web app (frontend/src/utils/approvalCrypto).
import {
  createRequesterKey,
  decryptApprovalResponse,
  openSealedSecret,
  verificationCode,
  type SealedSecret,
} from '../../../frontend/src/utils/approvalCrypto.js';
import { authedRequest } from './api.js';
import { displayHost } from './origin.js';

const POLL_MS = 2000;

export interface PendingApproval {
  code: string; // 6 digits to compare with the phone
  expiresAt: number;
  result: Promise<string>; // the password, or rejects (denied / expired / cancelled)
  cancel: () => void;
}

export async function askPhone(
  server: string,
  login: { id: string; name: string; url: string; sealed: SealedSecret }
): Promise<PendingApproval> {
  const requester = await createRequesterKey();
  const code = await verificationCode(requester.publicKey, login.id);
  const created = await authedRequest<{ id: string; expiresAt: string }>(server, 'POST', '/approvals/requests', {
    itemId: login.id,
    site: displayHost(login.url) || login.name,
    requesterKey: requester.publicKey,
  });

  let cancelled = false;
  const result = (async () => {
    while (!cancelled) {
      await new Promise(resolve => setTimeout(resolve, POLL_MS));
      if (cancelled) break;
      const status = await authedRequest<{ status: string; response?: string }>(
        server,
        'GET',
        `/approvals/requests/${created.id}`
      );
      if (status.status === 'pending') continue;
      if (status.status === 'approved' && status.response) {
        const itemKey = await decryptApprovalResponse(status.response, requester, created.id);
        try {
          return await openSealedSecret(login.sealed, itemKey, login.id);
        } finally {
          itemKey.fill(0);
        }
      }
      throw new Error(status.status === 'denied' ? 'Denied on your phone.' : 'The request expired.');
    }
    throw new Error('Cancelled.');
  })();

  return {
    code,
    expiresAt: new Date(created.expiresAt).getTime(),
    result,
    cancel: () => {
      if (cancelled) return;
      cancelled = true;
      authedRequest(server, 'POST', `/approvals/requests/${created.id}/cancel`).catch(() => undefined);
    },
  };
}
