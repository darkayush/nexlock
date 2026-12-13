import React, { useState } from 'react';
import { useAuthStore } from '../store/auth.store.js';
import { Lock, Unlock, LogOut, Loader2 } from 'lucide-react';
import { motion } from 'framer-motion';
import { VaultCorridor } from './landing/VaultCorridor.js';

export const LockScreen: React.FC = () => {
  const { user, unlock, logout, isLoading, error, clearError } = useAuthStore();
  const [password, setPassword] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password) return;

    const success = await unlock(password);
    if (success) {
      setPassword('');
    }
  };

  const handleLogout = async () => {
    await logout();
  };

  return (
    <div className="relative min-h-screen flex items-center justify-center overflow-hidden px-4">
      <div className="fixed inset-0">
        <VaultCorridor variant="backdrop" />
      </div>
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, ease: 'easeOut' }}
        className="relative z-10 w-full max-w-[400px] text-center"
      >
        <span className="hud-pill mb-4">Session locked</span>
        <div className="rounded-2xl border border-brand-400/30 bg-[#0B0D0C]/85 p-7 backdrop-blur-xl" style={{ boxShadow: '0 0 60px rgba(0,230,91,0.16), 0 30px 80px rgba(0,0,0,0.7)' }}>
        <div className="mb-5 flex justify-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-lg border border-brand-500/40 bg-brand-500/10 text-brand-400 shadow-glow-sm">
            <Lock className="h-5 w-5" />
          </div>
        </div>

        <h2 className="mb-1 text-xl font-semibold tracking-tight text-slate-50">Vault locked</h2>
        <p className="mb-6 text-sm text-slate-400">
          Enter your master password to unlock{' '}
          <span className="font-mono text-[13px] text-slate-200">{user?.email}</span>
        </p>

        {error && (
          <div className="bg-rose-500/10 border border-rose-500/20 text-rose-400 text-sm rounded-lg py-3 px-4 mb-4 text-left">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <input
              type="password"
              placeholder="Master Password"
              className="glass-input text-center text-lg"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (error) clearError();
              }}
              disabled={isLoading}
              autoFocus
            />
          </div>

          <button
            type="submit"
            disabled={isLoading || !password}
            aria-busy={isLoading}
            className={`relative overflow-hidden w-full cta-green ${isLoading ? 'is-busy' : ''}`}
          >
            {isLoading ? (
              <>
                <Loader2 className="w-5 h-5 animate-spin" />
                <span>Decrypting Vault...</span>
              </>
            ) : (
              <>
                <Unlock className="w-5 h-5" />
                <span>Unlock Vault</span>
              </>
            )}
          </button>
        </form>

        <div className="mt-7 flex justify-center border-t border-white/[0.06] pt-5">
          <button
            onClick={handleLogout}
            className="text-slate-500 hover:text-rose-400 text-xs flex items-center gap-1.5 transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Log out / switch account</span>
          </button>
        </div>
        </div>
      </motion.div>
    </div>
  );
};
