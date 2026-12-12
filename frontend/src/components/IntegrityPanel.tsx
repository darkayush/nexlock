import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, AlertTriangle, XCircle, Clock, MinusCircle, Link2, RefreshCw, Loader2 } from 'lucide-react';
import { useAuthStore } from '../store/auth.store.js';
import { useVaultStore } from '../store/vault.store.js';
import { verifyAnchors, type AnchorReport, type CheckResult, type CheckState } from '../utils/integrity.js';

const stateStyle: Record<CheckState, { icon: React.ReactNode; className: string }> = {
  ok: { icon: <CheckCircle2 className="w-4 h-4 text-emerald-400" />, className: 'border-emerald-500/20 bg-emerald-500/5' },
  pending: { icon: <Clock className="w-4 h-4 text-slate-300" />, className: 'border-white/10 bg-white/[0.02]' },
  warning: { icon: <AlertTriangle className="w-4 h-4 text-amber-400" />, className: 'border-amber-500/20 bg-amber-500/5' },
  failed: { icon: <XCircle className="w-4 h-4 text-rose-400" />, className: 'border-rose-500/30 bg-rose-500/10' },
  disabled: { icon: <MinusCircle className="w-4 h-4 text-slate-500" />, className: 'border-white/5 bg-slate-900/30' },
};

const CheckRow: React.FC<{ check: CheckResult }> = ({ check }) => (
  <div className={`flex gap-3 items-start p-3 rounded-xl border ${stateStyle[check.state].className}`}>
    <div className="mt-0.5 shrink-0">{stateStyle[check.state].icon}</div>
    <div>
      <p className="text-sm font-semibold text-slate-200">{check.title}</p>
      <p className="text-xs text-slate-400 mt-0.5">{check.detail}</p>
    </div>
  </div>
);

// Shows the vault commitment check (done on every load) and the on-chain anchor checks
export const IntegrityPanel: React.FC = () => {
  const { ik, user } = useAuthStore();
  const { integrity } = useVaultStore();
  const [report, setReport] = useState<AnchorReport | null>(null);
  const [checking, setChecking] = useState(false);

  const runAnchorChecks = useCallback(async () => {
    if (!ik || !user) return;
    setChecking(true);
    try {
      setReport(await verifyAnchors(ik, user.id, integrity.commitment));
    } catch (err: any) {
      setReport({
        checks: [{ state: 'warning', title: 'Blockchain anchoring', detail: `Could not reach the chain or server: ${err.message || err}` }],
      });
    } finally {
      setChecking(false);
    }
  }, [ik, user, integrity.commitment]);

  useEffect(() => {
    if (integrity.status === 'verified' || integrity.status === 'bootstrapped') runAnchorChecks();
  }, [integrity.status, integrity.commitment?.seq, runAnchorChecks]);

  const vaultCheck: CheckResult = {
    state:
      integrity.status === 'verified' ? 'ok' : integrity.status === 'bootstrapped' ? 'warning' : integrity.status === 'failed' ? 'failed' : 'pending',
    title: 'Vault commitment',
    detail: integrity.detail,
  };

  return (
    <div className="glass-card p-4 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-1 basis-56 items-center gap-3">
          <Link2 className="w-5 h-5 shrink-0 text-brand-400" />
          <div>
            <h3 className="text-sm font-bold text-slate-100">Server Integrity</h3>
            <p className="text-xs text-slate-400">
              Checks that the server has not altered, deleted or rolled back your vault and audit log.
            </p>
          </div>
        </div>
        <button
          onClick={runAnchorChecks}
          disabled={checking || !ik}
          className="glass-button shrink-0 whitespace-nowrap px-3 py-1.5 text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
        >
          {checking ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
          Re-check
        </button>
      </div>

      <div className="space-y-2">
        <CheckRow check={vaultCheck} />
        {report?.checks.map((check, i) => <CheckRow key={`${check.title}-${i}`} check={check} />)}
      </div>

      {report?.txHash && (
        <p className="text-[11px] text-slate-500 font-mono break-all">
          Epoch {report.epoch} transaction:{' '}
          {report.txUrl ? (
            <a href={report.txUrl} target="_blank" rel="noopener noreferrer" className="text-brand-400 hover:underline">
              {report.txHash}
            </a>
          ) : (
            report.txHash
          )}
        </p>
      )}
    </div>
  );
};
