import React, { lazy, Suspense, useState } from 'react';
import { useAuthStore } from '../store/auth.store.js';
import { AuthShell, useAuthModelHeight } from './AuthShell.js';
import { LogIn, Loader2, ShieldCheck, ArrowRight } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';

const Server3D = lazy(() => import('./three/Server3D.js'));

interface LoginProps {
  onToggleRegister: () => void;
  onBack?: () => void;
}

export const Login: React.FC<LoginProps> = ({ onToggleRegister, onBack }) => {
  const { login, isLoading, error, clearError } = useAuthStore();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [needs2Factor, setNeeds2Factor] = useState(false);
  const modelHeight = useAuthModelHeight();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !password) return;

    const res = await login(email, password, needs2Factor ? code : undefined);
    if (res.requires2Factor) {
      setNeeds2Factor(true);
      clearError();
    }
  };

  return (
    <AuthShell
      onBack={onBack}
      aside={
        // The sign-up rack in red: the vault is already in its bay and streams back out while unlocking
        <div className="w-full" style={{ height: modelHeight }}>
          <Suspense fallback={null}>
            <Server3D
              accent="red"
              phase={isLoading ? 'reading' : 'stored'}
              email={email}
              height={modelHeight}
              cameraZ={modelHeight > 260 ? 8.6 : 6.9}
            />
          </Suspense>
        </div>
      }
    >
        <h3 className="text-xl font-semibold tracking-tight text-center text-slate-50 mb-2">
          {needs2Factor ? 'Two-Factor Authentication' : 'Welcome Back'}
        </h3>
        <p className="text-slate-400 text-sm text-center mb-6">
          {needs2Factor
            ? 'Enter the 6-digit verification code from your authenticator app.'
            : (
              <>
                Your passwords, cards, notes and files.
                <br />
                Decrypted 100% client-side.
              </>
            )}
        </p>

        {error && (
          <div className="bg-rose-500/10 border border-rose-500/20 text-rose-400 text-sm rounded-lg py-3 px-4 mb-4 text-left">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <AnimatePresence mode="wait">
            {!needs2Factor ? (
              <motion.div
                key="login-fields"
                initial={{ opacity: 0, x: -20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 20 }}
                className="space-y-4"
              >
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
                    }}
                    required
                    disabled={isLoading}
                  />
                </div>
              </motion.div>
            ) : (
              <motion.div
                key="2fa-field"
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -20 }}
                className="space-y-4"
              >
                <div>
                  <label className="block hud-label mb-2 text-center">
                    6-Digit Code
                  </label>
                  <input
                    type="text"
                    maxLength={6}
                    placeholder="000000"
                    className="glass-input text-center text-2xl tracking-widest"
                    value={code}
                    onChange={(e) => {
                      setCode(e.target.value.replace(/\D/g, ''));
                      if (error) clearError();
                    }}
                    required
                    disabled={isLoading}
                    autoFocus
                  />
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          <button
            type="submit"
            disabled={isLoading}
            aria-busy={isLoading}
            className={`relative overflow-hidden w-full cta-green mt-6 ${isLoading ? 'is-busy' : ''}`}
          >
            {isLoading ? (
              <>
                <Loader2 className="w-5 h-5 animate-spin" />
                <span>{needs2Factor ? 'Verifying...' : 'Securing Connection...'}</span>
              </>
            ) : (
              <>
                {needs2Factor ? <ShieldCheck className="w-5 h-5" /> : <LogIn className="w-5 h-5" />}
                <span>{needs2Factor ? 'Verify & Login' : 'Unlock Vault'}</span>
              </>
            )}
          </button>
        </form>

        {!needs2Factor && (
          <div className="mt-7 border-t border-white/[0.06] pt-5 text-center">
            <p className="text-slate-400 text-sm">
              Don't have a vault?{' '}
              <button
                onClick={onToggleRegister}
                className="text-brand-400 hover:text-brand-300 font-medium inline-flex items-center gap-1 group transition-colors"
              >
                <span>Create one</span>
                <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
              </button>
            </p>
          </div>
        )}
    </AuthShell>
  );
};
