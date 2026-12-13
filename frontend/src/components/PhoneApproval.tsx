import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Smartphone, Loader2, X, ShieldAlert, Check } from 'lucide-react';
import { useVaultStore } from '../store/vault.store.js';
import {
  useApprovalStore,
  fetchPendingRequests,
  answerRequest,
  isProtectedLogin,
  type IncomingRequest,
} from '../store/approval.store.js';
import { verificationCode, formatCode } from '../utils/approvalCrypto.js';

const POLL_MS = 3000;

const useSecondsLeft = (expiresAt: number | null) => {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!expiresAt) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [expiresAt]);
  return expiresAt ? Math.max(0, Math.round((expiresAt - now) / 1000)) : 0;
};

const Overlay: React.FC<{ children: React.ReactNode; label: string }> = ({ children, label }) => (
  <div role="dialog" aria-modal="true" aria-label={label} className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-slate-950/80 backdrop-blur-sm p-0 sm:p-4">
    <motion.div
      initial={{ opacity: 0, y: 24 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 24 }}
      className="w-full max-w-sm glass-card !rounded-b-none sm:!rounded-xl p-6 space-y-5 pb-[max(1.5rem,env(safe-area-inset-bottom))]"
    >
      {children}
    </motion.div>
  </div>
);

const CodeBox: React.FC<{ code: string }> = ({ code }) => (
  <div className="text-center">
    <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">Verification code</p>
    <p className="font-mono text-3xl font-bold tracking-[0.2em] text-slate-100">{formatCode(code)}</p>
  </div>
);

/**
 * On the approver device: watches for requests from the user's other devices
 * while the vault is unlocked and the app is visible.
 */
export const ApprovalWatcher: React.FC = () => {
  const isApprover = useApprovalStore(state => state.isApprover);
  const { items, trashItems } = useVaultStore();
  const [queue, setQueue] = useState<IncomingRequest[]>([]);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const answered = useRef(new Set<string>());

  useEffect(() => {
    if (!isApprover) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;

    const poll = async () => {
      if (document.visibilityState === 'visible') {
        try {
          const requests = (await fetchPendingRequests()).filter(r => !answered.current.has(r.id));
          if (!stopped) {
            setQueue(previous => {
              if (requests.length && !previous.length) navigator.vibrate?.(200);
              return requests;
            });
          }
        } catch {
          // Offline or signed out: try again on the next tick
        }
      }
      if (!stopped) timer = setTimeout(poll, POLL_MS);
    };
    poll();
    // Check straight away when the app comes back to the front
    const onVisible = () => document.visibilityState === 'visible' && (clearTimeout(timer), poll());
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [isApprover]);

  const request = queue[0] ?? null;
  const item = request ? [...items, ...trashItems].find(i => i.id === request.itemId) ?? null : null;
  const known = !!item && isProtectedLogin(item);
  const secondsLeft = useSecondsLeft(request ? new Date(request.expiresAt).getTime() : null);

  useEffect(() => {
    setError(null);
    setCode('');
    if (request) verificationCode(request.requesterKey, request.itemId).then(setCode);
  }, [request?.id]);

  // Drop it from view once it runs out
  useEffect(() => {
    if (request && secondsLeft === 0) {
      answered.current.add(request.id);
      setQueue(q => q.slice(1));
    }
  }, [secondsLeft, request?.id]);

  const respond = async (approve: boolean) => {
    if (!request) return;
    setBusy(true);
    setError(null);
    try {
      await answerRequest(request, item, approve);
      answered.current.add(request.id);
      setQueue(q => q.filter(r => r.id !== request.id));
    } catch (err: any) {
      const message = err?.response?.data?.error || err?.message || 'Could not send the answer.';
      setError(message);
      if (err?.response?.status === 409) {
        answered.current.add(request.id);
        setQueue(q => q.filter(r => r.id !== request.id));
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <AnimatePresence>
      {request && (
        <Overlay label="Approval request">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-brand-500/10 border border-brand-500/30 flex items-center justify-center text-brand-400">
              <Smartphone className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-bold text-slate-100">Approve sign-in?</h3>
              <p className="text-xs text-slate-400 truncate">{request.requesterName}</p>
            </div>
          </div>

          <div className="bg-slate-950/40 border border-white/5 rounded-xl p-3 text-sm space-y-1">
            <p className="text-slate-400">
              Login: <span className="text-slate-100 font-semibold">{known ? item!.name : 'Unknown item'}</span>
            </p>
            <p className="text-slate-400">
              For: <span className="text-slate-100">{request.site}</span>
            </p>
          </div>

          {known ? (
            <>
              <CodeBox code={code} />
              <p className="text-xs text-slate-500 text-center">
                Approve only if the other screen shows the same code. Expires in {secondsLeft}s.
              </p>
            </>
          ) : (
            <p className="text-xs text-rose-300 flex gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              This request is not for a protected login in your vault. Deny it.
            </p>
          )}

          {error && <p className="text-xs text-rose-400">{error}</p>}

          <div className="flex gap-2">
            <button
              onClick={() => respond(false)}
              disabled={busy}
              className="flex-1 py-2.5 border border-rose-500/30 text-rose-300 hover:bg-rose-500/10 rounded-xl text-sm font-semibold flex items-center justify-center gap-1.5"
            >
              <X className="w-4 h-4" /> Deny
            </button>
            <button
              onClick={() => respond(true)}
              disabled={busy || !known || !code}
              className="flex-1 py-2.5 bg-brand-500 hover:bg-brand-400 text-white rounded-xl text-sm font-semibold flex items-center justify-center gap-1.5 disabled:opacity-40"
            >
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />} Approve
            </button>
          </div>
        </Overlay>
      )}
    </AnimatePresence>
  );
};

/** On the asking device: "check your phone" with the code to compare. */
export const ApprovalAskDialog: React.FC = () => {
  const { ask, cancelAsk, dismissAsk } = useApprovalStore();
  const secondsLeft = useSecondsLeft(ask?.status === 'waiting' ? ask.expiresAt : null);

  return (
    <AnimatePresence>
      {ask && (
        <Overlay label="Waiting for phone approval">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-brand-500/10 border border-brand-500/30 flex items-center justify-center text-brand-400">
              <Smartphone className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-bold text-slate-100">
                {ask.status === 'waiting' ? 'Check your phone' : ask.status === 'denied' ? 'Denied on your phone' : 'Not approved'}
              </h3>
              <p className="text-xs text-slate-400 truncate">{ask.itemName}</p>
            </div>
          </div>

          {ask.status === 'waiting' ? (
            <>
              <CodeBox code={ask.code} />
              <p className="text-xs text-slate-500 text-center flex items-center justify-center gap-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin" /> Open NexLock on your phone and approve. {secondsLeft}s left.
              </p>
              <button onClick={cancelAsk} className="w-full py-2 border border-white/10 rounded-xl text-sm text-slate-300 hover:bg-white/5">
                Cancel
              </button>
            </>
          ) : (
            <>
              <p className="text-sm text-slate-400">
                {ask.status === 'denied'
                  ? 'The request was denied. The password was not opened.'
                  : ask.status === 'expired'
                    ? 'The request expired before it was approved.'
                    : ask.message || 'Something went wrong.'}
              </p>
              <button onClick={dismissAsk} className="w-full py-2 bg-white/5 hover:bg-white/10 rounded-xl text-sm text-slate-200">
                Close
              </button>
            </>
          )}
        </Overlay>
      )}
    </AnimatePresence>
  );
};
