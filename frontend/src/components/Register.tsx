import React, { lazy, Suspense, useState, useEffect } from 'react';
import { useReducedMotion } from 'framer-motion';
import { useAuthStore } from '../store/auth.store.js';
import { AuthShell, useAuthModelHeight } from './AuthShell.js';
import { UserPlus, ShieldAlert, Loader2, ArrowLeft, Check, X } from 'lucide-react';

const Server3D = lazy(() => import('./three/Server3D.js'));
/** How long the drive takes to slide into the rack once the server has stored the vault. */
const STORED_MS = 1100;

const CHECK_LABELS = { length: '12+ characters', case: 'Aa & Zz case', number: 'Numbers', special: 'Symbol' } as const;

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
  const [stored, setStored] = useState(false);
  const reduceMotion = useReducedMotion();
  const serverHeight = useAuthModelHeight();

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

    const success = await register(email, password, async () => {
      // The server has the vault: show it sliding into the rack before the vault opens
      setStored(true);
      await new Promise(r => setTimeout(r, reduceMotion ? 0 : STORED_MS));
    });
    if (!success) {
      // Error handled by store
    }
  };

  const fieldProps = { required: true, disabled: isLoading, className: 'glass-input' };

  return (
    <AuthShell
      onBack={onBack}
      aside={
        <div className="w-full" style={{ height: serverHeight }}>
          <Suspense fallback={null}>
            <Server3D
              phase={stored ? 'stored' : isLoading ? 'storing' : 'idle'}
              email={email}
              height={serverHeight}
              cameraZ={serverHeight > 260 ? 8.6 : 6.9}
            />
          </Suspense>
        </div>
      }
    >
      <h3 className="text-xl font-semibold tracking-tight text-center text-slate-50 mb-1">Create Secure Vault</h3>
      <p className="text-slate-400 text-sm text-center mb-5">Set up your zero-knowledge encryption key.</p>

      {(error || localError) && (
        <div className="bg-rose-500/10 border border-rose-500/20 text-rose-400 text-sm rounded-lg py-2.5 px-4 mb-4 flex gap-2 items-start">
          <ShieldAlert className="w-5 h-5 shrink-0 mt-0.5" />
          <span>{localError || error}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-3.5">
        <div>
          <label className="block hud-label mb-1.5">Email Address</label>
          <input
            {...fieldProps}
            type="email"
            placeholder="name@example.com"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              if (error) clearError();
              if (localError) setLocalError(null);
            }}
          />
        </div>

        <div className="grid gap-3.5 sm:grid-cols-2">
          <div>
            <label className="block hud-label mb-1.5">Master Password</label>
            <input
              {...fieldProps}
              type="password"
              placeholder="••••••••••••"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (error) clearError();
                if (localError) setLocalError(null);
              }}
            />
          </div>
          <div>
            <label className="block hud-label mb-1.5">Confirm Password</label>
            <input
              {...fieldProps}
              type="password"
              placeholder="••••••••••••"
              value={confirmPassword}
              onChange={(e) => {
                setConfirmPassword(e.target.value);
                if (localError) setLocalError(null);
              }}
            />
          </div>
        </div>

        {/* Password strength checklist */}
        <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs" aria-label="Password strength checklist">
          {(Object.keys(CHECK_LABELS) as (keyof typeof CHECK_LABELS)[]).map(key => (
            <li key={key} className="flex items-center gap-1.5">
              {checks[key] ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <X className="w-3.5 h-3.5 text-slate-600" />}
              <span className={checks[key] ? 'text-slate-300' : 'text-slate-500'}>{CHECK_LABELS[key]}</span>
            </li>
          ))}
        </ul>

        <div className="bg-amber-500/10 border border-amber-500/20 text-amber-300 rounded-lg px-3.5 py-2.5 text-xs flex gap-2">
          <ShieldAlert className="w-4 h-4 shrink-0 mt-px text-amber-400" />
          <span>
            <strong>Warning:</strong> NexLock cannot reset your master password. If lost, your encrypted data cannot be recovered.
          </span>
        </div>

        <button
          type="submit"
          disabled={isLoading || !isPasswordStrong}
          aria-busy={isLoading}
          className={`relative overflow-hidden w-full cta-green !mt-5 ${isLoading ? 'is-busy' : ''}`}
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

      <div className="mt-5 border-t border-white/[0.06] pt-4 text-center">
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
