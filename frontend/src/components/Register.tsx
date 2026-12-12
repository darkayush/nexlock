import React, { useState, useEffect } from 'react';
import { useAuthStore } from '../store/auth.store.js';
import { AuthShell } from './AuthShell.js';
import { UserPlus, ShieldAlert, Loader2, ArrowLeft, Check, X } from 'lucide-react';

interface RegisterProps {
  onToggleLogin: () => void;
  onBack?: () => void;
}

export const Register: React.FC<RegisterProps> = ({ onToggleLogin, onBack }) => {
  const { register, isLoading, error, clearError } = useAuthStore();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  // Password requirements checklist
  const [checks, setChecks] = useState({
    length: false,
    number: false,
    special: false,
    case: false,
  });

  useEffect(() => {
    setChecks({
      length: password.length >= 12,
      number: /[0-9]/.test(password),
      special: /[^A-Za-z0-9]/.test(password),
      case: /[A-Z]/.test(password) && /[a-z]/.test(password),
    });
  }, [password]);

  const isPasswordStrong = Object.values(checks).every(Boolean);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);

    if (password !== confirmPassword) {
      setLocalError('Passwords do not match');
      return;
    }

    if (!isPasswordStrong) {
      setLocalError('Please satisfy all password strength requirements');
      return;
    }

    const success = await register(email, password);
    if (!success) {
      // Error handled by store
    }
  };

  return (
    <AuthShell onBack={onBack} eyebrow="New vault">
        <h3 className="text-xl font-semibold tracking-tight text-center text-slate-50 mb-1">
          Create Secure Vault
        </h3>
        <p className="text-slate-400 text-sm text-center mb-6">
          Set up your zero-knowledge encryption key.
        </p>

        {(error || localError) && (
          <div className="bg-rose-500/10 border border-rose-500/20 text-rose-400 text-sm rounded-lg py-3 px-4 mb-4 flex gap-2 items-start">
            <ShieldAlert className="w-5 h-5 shrink-0 mt-0.5" />
            <span>{localError || error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block hud-label mb-2">
              Email Address
            </label>
            <input
              type="email"
              placeholder="name@example.com"
              className="glass-input"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (error) clearError();
                if (localError) setLocalError(null);
              }}
              required
              disabled={isLoading}
            />
          </div>

          <div>
            <label className="block hud-label mb-2">
              Master Password
            </label>
            <input
              type="password"
              placeholder="••••••••••••"
              className="glass-input"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (error) clearError();
                if (localError) setLocalError(null);
              }}
              required
              disabled={isLoading}
            />
            
            {/* Checklist */}
            <div className="mt-3 bg-black/30 border border-white/[0.06] rounded-lg p-3.5 space-y-2">
              <span className="hud-label text-slate-500 block mb-1">
                Password Strength Checklist
              </span>
              <div className="grid grid-cols-2 gap-2 text-xs text-slate-400">
                <div className="flex items-center gap-1.5">
                  {checks.length ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <X className="w-3.5 h-3.5 text-slate-600" />}
                  <span className={checks.length ? 'text-slate-300' : 'text-slate-500'}>12+ Characters</span>
                </div>
                <div className="flex items-center gap-1.5">
                  {checks.case ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <X className="w-3.5 h-3.5 text-slate-600" />}
                  <span className={checks.case ? 'text-slate-300' : 'text-slate-500'}>Aa & Zz case</span>
                </div>
                <div className="flex items-center gap-1.5">
                  {checks.number ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <X className="w-3.5 h-3.5 text-slate-600" />}
                  <span className={checks.number ? 'text-slate-300' : 'text-slate-500'}>Contains numbers</span>
                </div>
                <div className="flex items-center gap-1.5">
                  {checks.special ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <X className="w-3.5 h-3.5 text-slate-600" />}
                  <span className={checks.special ? 'text-slate-300' : 'text-slate-500'}>Special symbol</span>
                </div>
              </div>
            </div>
          </div>

          <div>
            <label className="block hud-label mb-2">
              Confirm Master Password
            </label>
            <input
              type="password"
              placeholder="••••••••••••"
              className="glass-input"
              value={confirmPassword}
              onChange={(e) => {
                setConfirmPassword(e.target.value);
                if (localError) setLocalError(null);
              }}
              required
              disabled={isLoading}
            />
          </div>

          <div className="bg-amber-500/10 border border-amber-500/20 text-amber-300 rounded-lg p-3.5 text-xs flex gap-2">
            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
            <span>
              <strong>Warning:</strong> NexLock cannot reset your master password. If lost, your encrypted data cannot be recovered.
            </span>
          </div>

          <button
            type="submit"
            disabled={isLoading || !isPasswordStrong}
            className="w-full cta-green mt-6"
          >
            {isLoading ? (
              <>
                <Loader2 className="w-5 h-5 animate-spin" />
                <span>Initializing Vault Keys...</span>
              </>
            ) : (
              <>
                <UserPlus className="w-5 h-5" />
                <span>Generate Vault & Register</span>
              </>
            )}
          </button>
        </form>

        <div className="mt-7 border-t border-white/[0.06] pt-5 text-center">
          <button
            onClick={onToggleLogin}
            className="text-slate-400 hover:text-slate-200 text-sm inline-flex items-center gap-1.5 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Login</span>
          </button>
        </div>
    </AuthShell>
  );
};
