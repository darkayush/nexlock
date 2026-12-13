import React, { useEffect, useState } from 'react';
import { Smartphone, Loader2, KeyRound, ShieldCheck, AlertTriangle } from 'lucide-react';
import { useAuthStore } from '../store/auth.store.js';
import { useVaultStore } from '../store/vault.store.js';
import { useApprovalStore, isProtectedLogin } from '../store/approval.store.js';
import { api } from '../utils/api.js';
import { deriveMasterKey, deriveAH } from '../utils/crypto.js';

const guessDeviceName = () => {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua)) return 'iPad';
  if (/Android/.test(ua)) return 'Android phone';
  return 'This device';
};

const sinceText = (iso: string) => {
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (minutes < 2) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 48 * 60) return `${Math.round(minutes / 60)} h ago`;
  return new Date(iso).toLocaleDateString();
};

const passwordHashFor = async (email: string, password: string) => {
  const { salt } = (await api.get(`/auth/salt?email=${encodeURIComponent(email)}`)).data;
  return deriveAH(await deriveMasterKey(password, salt));
};

export const PhoneApprovalCard: React.FC = () => {
  const user = useAuthStore(state => state.user);
  const { device, isApprover, loaded, load, setUp, restore, remove } = useApprovalStore();
  const { items, trashItems, updateItem, fetchItems } = useVaultStore();

  const [deviceName, setDeviceName] = useState(guessDeviceName);
  const [recoveryCode, setRecoveryCode] = useState<string | null>(null);
  const [restoreCode, setRestoreCode] = useState('');
  const [masterPassword, setMasterPassword] = useState('');
  const [mode, setMode] = useState<'idle' | 'turnOff' | 'removeAnyway'>('idle');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const protectedItems = [...items, ...trashItems].filter(isProtectedLogin);

  useEffect(() => {
    if (!loaded) load().catch(err => setError(err?.message || 'Could not load phone approval.'));
  }, [loaded, load]);

  const run = async (label: string, action: () => Promise<void>) => {
    setBusy(label);
    setError(null);
    try {
      await action();
    } catch (err: any) {
      setError(err?.message || 'Something went wrong.');
    } finally {
      setBusy(null);
    }
  };

  const handleSetUp = () =>
    run('Creating the approver key…', async () => {
      setRecoveryCode(await setUp(deviceName.trim() || guessDeviceName()));
    });

  const handleRestore = (e: React.FormEvent) => {
    e.preventDefault();
    run('Restoring…', async () => {
      await restore(restoreCode);
      setRestoreCode('');
    });
  };

  // On the approver: put every protected password back in the vault, then remove it
  const handleTurnOff = (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    run('Turning off…', async () => {
      const passwordHash = await passwordHashFor(user.email, masterPassword);
      const reveal = useApprovalStore.getState().reveal;
      for (const item of protectedItems) {
        const password = await reveal(item);
        const { protected: _sealed, ...rest } = item.data;
        if (!(await updateItem(item.id, item.name, { ...rest, password }, item.favorite))) {
          throw new Error(useVaultStore.getState().error || `Could not update ${item.name}.`);
        }
      }
      await remove(passwordHash);
      await fetchItems();
      setMasterPassword('');
      setMode('idle');
    });
  };

  // From another device, when the phone and its recovery code are both gone
  const handleRemoveAnyway = (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    run('Removing…', async () => {
      await remove(await passwordHashFor(user.email, masterPassword));
      setMasterPassword('');
      setMode('idle');
    });
  };

  const field = 'glass-input text-sm';
  const primary =
    'w-full py-2 bg-brand-500 hover:bg-brand-400 text-white rounded-xl text-xs font-semibold transition-all disabled:opacity-50';
  const danger =
    'w-full py-2 bg-rose-500/10 border border-rose-500/20 text-rose-400 hover:bg-rose-500 hover:text-white rounded-xl text-xs font-semibold transition-all disabled:opacity-50';

  return (
    <div className="glass-card p-6 space-y-5">
      <h3 className="text-sm font-bold text-slate-400 uppercase tracking-wider border-b border-white/5 pb-2 flex items-center gap-2">
        <Smartphone className="w-4 h-4" /> Phone Approval
      </h3>

      {error && <div className="bg-rose-500/10 border border-rose-500/20 text-rose-400 text-xs rounded-xl py-2 px-3">{error}</div>}

      {busy && (
        <div className="flex items-center gap-2 text-xs text-slate-400">
          <Loader2 className="w-4 h-4 animate-spin" /> {busy}
        </div>
      )}

      {!loaded && !error && <Loader2 className="w-5 h-5 animate-spin text-slate-500" />}

      {/* Shown once, right after setup */}
      {recoveryCode && (
        <div className="space-y-3 bg-amber-500/5 border border-amber-500/20 rounded-xl p-4">
          <p className="text-xs text-amber-300 flex gap-2">
            <KeyRound className="w-4 h-4 shrink-0" />
            Write down this recovery code and keep it somewhere safe. It is shown only once. If you lose this phone,
            it is the only way to open your protected passwords again.
          </p>
          <p className="font-mono text-base text-slate-100 tracking-wider break-all select-all">{recoveryCode}</p>
          <button className={primary} onClick={() => setRecoveryCode(null)}>
            I have saved it
          </button>
        </div>
      )}

      {loaded && !device && (
        <div className="space-y-3">
          <p className="text-xs text-slate-400 leading-relaxed">
            Make your phone the key for your most important logins. Passwords you mark <b>Require phone approval</b>{' '}
            can then only be shown, copied or filled after you tap Approve on the phone, even if someone knows your
            master password.
          </p>
          <p className="text-xs text-slate-500 leading-relaxed">
            Do this <b>on your phone</b>: open NexLock in its browser, add it to the Home Screen, sign in, and come back
            here.
          </p>
          <input
            className={field}
            value={deviceName}
            onChange={e => setDeviceName(e.target.value)}
            maxLength={80}
            aria-label="Device name"
            disabled={!!busy}
          />
          <button className={primary} onClick={handleSetUp} disabled={!!busy}>
            Use this device as my approver
          </button>
        </div>
      )}

      {loaded && device && !recoveryCode && (
        <div className="space-y-4">
          <div className="flex items-start gap-3 bg-slate-950/40 border border-white/5 rounded-xl p-3">
            <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0" />
            <div className="text-xs text-slate-400">
              <p className="text-sm font-semibold text-slate-200">{device.name}</p>
              <p>
                {isApprover ? 'This device is your approver.' : `Approver, last seen ${sinceText(device.lastSeenAt)}.`}{' '}
                {protectedItems.length} protected login{protectedItems.length === 1 ? '' : 's'}.
              </p>
            </div>
          </div>

          {isApprover ? (
            <p className="text-xs text-slate-500 leading-relaxed">
              Requests from your other devices pop up here while NexLock is open and unlocked. Check that the code
              matches the one on the other screen before you approve.
            </p>
          ) : (
            <form onSubmit={handleRestore} className="space-y-2">
              <p className="text-xs text-slate-500">
                New phone? Enter your recovery code to make this device the approver.
              </p>
              <input
                className={`${field} font-mono uppercase`}
                placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
                value={restoreCode}
                onChange={e => setRestoreCode(e.target.value)}
                autoComplete="off"
                disabled={!!busy}
              />
              <button className={primary} disabled={!!busy || restoreCode.replace(/[\s-]/g, '').length < 24}>
                Restore approver on this device
              </button>
            </form>
          )}

          {mode === 'idle' && (
            <button className={danger} onClick={() => setMode(isApprover ? 'turnOff' : 'removeAnyway')} disabled={!!busy}>
              {isApprover ? 'Turn off phone approval' : 'Remove approver (phone lost)'}
            </button>
          )}

          {mode !== 'idle' && (
            <form onSubmit={mode === 'turnOff' ? handleTurnOff : handleRemoveAnyway} className="space-y-2">
              {mode === 'turnOff' ? (
                <p className="text-xs text-slate-400">
                  Your {protectedItems.length} protected password{protectedItems.length === 1 ? '' : 's'} will go back to
                  normal vault protection first. Enter your master password to confirm.
                </p>
              ) : (
                <p className="text-xs text-rose-300 flex gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  {protectedItems.length > 0
                    ? `The ${protectedItems.length} protected password${protectedItems.length === 1 ? '' : 's'} can never be opened again. Restore with your recovery code instead if you still have it.`
                    : 'No passwords are protected, so nothing will be lost.'}
                </p>
              )}
              <input
                type="password"
                className={field}
                placeholder="Master password"
                value={masterPassword}
                onChange={e => setMasterPassword(e.target.value)}
                autoComplete="current-password"
                disabled={!!busy}
              />
              <div className="flex gap-2">
                <button type="button" className="flex-1 py-2 border border-white/10 rounded-xl text-xs text-slate-300" onClick={() => setMode('idle')}>
                  Cancel
                </button>
                <button className={`flex-1 ${danger}`} disabled={!!busy || !masterPassword}>
                  {mode === 'turnOff' ? 'Turn off' : 'Remove'}
                </button>
              </div>
            </form>
          )}
        </div>
      )}
    </div>
  );
};
