import React from 'react';
import { isWeakPassword } from '../utils/passwordStrength.js';
import { useVaultStore } from '../store/vault.store.js';
import type { DecryptedItem } from '../store/vault.store.js';
import { ShieldCheck, Key, RefreshCw, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { IntegrityPanel } from './IntegrityPanel.js';
import { isProtectedLogin } from '../store/approval.store.js';

export const SecurityDashboard: React.FC = () => {
  const { items } = useVaultStore();

  // Phone-protected passwords are sealed, so this device cannot audit them
  const loginItems = items.filter(item => item.type === 'LOGIN' && !isProtectedLogin(item));
  const totalLogins = loginItems.length;

  // 1. Audit Weak Passwords
  const auditWeak = isWeakPassword;

  const weakItems = loginItems.filter(item => auditWeak(item.data.password || ''));

  // 2. Audit Reused Passwords
  const passwordMap: { [pw: string]: DecryptedItem[] } = {};
  loginItems.forEach(item => {
    const pw = item.data.password;
    if (pw) {
      if (!passwordMap[pw]) {
        passwordMap[pw] = [];
      }
      passwordMap[pw].push(item);
    }
  });

  const reusedGroups = Object.values(passwordMap).filter(group => group.length > 1);
  const reusedItemIds = new Set<string>();
  reusedGroups.forEach(group => {
    group.forEach(item => reusedItemIds.add(item.id));
  });
  const reusedItemsCount = reusedItemIds.size;

  // 3. Compute Security Score
  const strongUniqueCount = loginItems.filter(item => {
    const pw = item.data.password || '';
    const isWeak = auditWeak(pw);
    const isReused = reusedItemIds.has(item.id);
    return !isWeak && !isReused;
  }).length;

  const scorePercentage = totalLogins > 0 ? Math.round((strongUniqueCount / totalLogins) * 100) : 100;

  const getScoreColor = (score: number) => {
    if (score < 50) return 'text-rose-500 border-rose-500/20 bg-rose-500/5';
    if (score < 80) return 'text-amber-500 border-amber-500/20 bg-amber-500/5';
    return 'text-emerald-500 border-emerald-500/20 bg-emerald-500/5';
  };

  return (
    <div className="flex-1 min-w-0 p-4 sm:p-6 md:p-8 space-y-6 md:space-y-8 overflow-y-auto bg-slate-900/10 h-full">
      {/* Header */}
      <div className="flex items-center gap-3">
        <div className="w-12 h-12 rounded-2xl bg-brand-500/10 border border-brand-500/30 flex items-center justify-center text-brand-400">
          <ShieldCheck className="w-6 h-6" />
        </div>
        <div>
          <h2 className="text-xl font-bold text-slate-100">Security Auditor</h2>
          <p className="text-xs text-slate-400">In-memory cryptographic assessment of your credentials.</p>
        </div>
      </div>

      <IntegrityPanel />

      {totalLogins === 0 ? (
        <div className="glass-card p-12 text-center text-slate-500 max-w-lg mx-auto mt-12 space-y-4">
          <Key className="w-12 h-12 mx-auto text-slate-600 stroke-[1.5]" />
          <h4 className="font-semibold text-slate-400">No Logins to Audit</h4>
          <p className="text-xs text-slate-500">
            Add login credentials to your vault first, and we will perform a local security health check here.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Main Score Panel */}
          <div className={`border rounded-2xl p-6 flex flex-col md:flex-row items-center justify-between gap-6 ${getScoreColor(scorePercentage)}`}>
            <div className="space-y-2 text-center md:text-left">
              <h3 className="text-lg font-bold">Overall Vault Score</h3>
              <p className="text-xs text-slate-400 max-w-sm">
                This score measures password strength and reuse. Keep it above 80% to maintain a highly secure digital presence.
              </p>
            </div>
            <div className="relative w-28 h-28 flex items-center justify-center">
              <svg className="w-full h-full transform -rotate-90" viewBox="0 0 100 100">
                <circle cx="50" cy="50" r="42" stroke="rgba(255,255,255,0.03)" strokeWidth="8" fill="transparent" />
                <circle cx="50" cy="50" r="42" 
                  stroke="currentColor" 
                  strokeWidth="8" 
                  fill="transparent" 
                  strokeDasharray={`${2 * Math.PI * 42}`}
                  strokeDashoffset={`${2 * Math.PI * 42 * (1 - scorePercentage / 100)}`}
                  strokeLinecap="round"
                  className="transition-all duration-1000"
                />
              </svg>
              <span className="absolute text-2xl font-black text-slate-100 font-mono">{scorePercentage}%</span>
            </div>
          </div>

          {/* Quick Metrics Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="glass-card p-5 space-y-2">
              <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">Total Logins</span>
              <p className="text-3xl font-black text-slate-100 font-mono">{totalLogins}</p>
            </div>
            <div className="glass-card p-5 space-y-2 border-rose-500/10">
              <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block text-rose-400">Weak Passwords</span>
              <p className="text-3xl font-black text-rose-400 font-mono">{weakItems.length}</p>
            </div>
            <div className="glass-card p-5 space-y-2 border-amber-500/10">
              <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block text-amber-400">Reused Passwords</span>
              <p className="text-3xl font-black text-amber-400 font-mono">{reusedItemsCount}</p>
            </div>
          </div>

          {/* Detailed Warnings */}
          <div className="space-y-4">
            <h3 className="text-sm font-bold text-slate-400 uppercase tracking-wider">Audit Alert Details</h3>

            {weakItems.length === 0 && reusedGroups.length === 0 && (
              <div className="glass-card p-6 flex gap-3.5 items-center text-emerald-400 border-emerald-500/20 bg-emerald-500/5">
                <CheckCircle2 className="w-8 h-8 shrink-0" />
                <div>
                  <h4 className="font-bold text-slate-200">Perfect Score!</h4>
                  <p className="text-xs text-slate-400 mt-0.5">
                    No weak or reused passwords detected. Excellent security hygiene!
                  </p>
                </div>
              </div>
            )}

            {/* Reused Password Alert Groups */}
            {reusedGroups.map((group, idx) => (
              <div key={idx} className="glass-card p-5 flex gap-4 items-start border-amber-500/20 bg-amber-500/5">
                <RefreshCw className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                <div className="min-w-0 flex-1 space-y-2">
                  <div>
                    <h4 className="font-semibold text-slate-200 text-sm">Shared Password Reuse</h4>
                    <p className="text-xs text-slate-400 mt-0.5">
                      You are using the same password on multiple services. A breach on one compromises all:
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {group.map(item => (
                      <span key={item.id} className="bg-slate-900 border border-white/5 px-2.5 py-1 rounded-lg text-xs font-medium text-slate-300">
                        {item.name}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            ))}

            {/* Weak Password Alerts */}
            {weakItems.map(item => (
              <div key={item.id} className="glass-card p-5 flex gap-4 items-start border-rose-500/20 bg-rose-500/5">
                <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
                <div>
                  <h4 className="font-semibold text-slate-200 text-sm">Weak Password on {item.name}</h4>
                  <p className="text-xs text-slate-400 mt-1 max-w-xl">
                    The password for <span className="text-slate-300 font-medium">{item.data.username || 'this account'}</span> is short or uses a simple character pool. Upgrade it using the password generator.
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
