import React from 'react';
import { ArrowLeft } from 'lucide-react';
import { Logo } from './Logo.js';
import { VaultCorridor } from './landing/VaultCorridor.js';

interface AuthShellProps {
  onBack?: () => void;
  eyebrow: string;
  children: React.ReactNode;
}

/** Shared frame for the login and registration screens: the landing corridor, dimmed, behind a glowing card. */
export const AuthShell: React.FC<AuthShellProps> = ({ onBack, eyebrow, children }) => (
  <div className="relative min-h-screen flex flex-col overflow-hidden">
    <div className="fixed inset-0">
      <VaultCorridor variant="backdrop" />
    </div>

    <header className="relative z-20 px-4 pt-4 md:px-8">
      <div className="mx-auto flex max-w-[1180px] items-center justify-between rounded-full border border-white/10 bg-[#161817]/75 py-2.5 pl-6 pr-3 shadow-[0_10px_40px_rgba(0,0,0,0.5)] backdrop-blur-md md:pl-7">
        <button onClick={onBack} className="flex items-center gap-2.5" disabled={!onBack}>
          <Logo />
        </button>
        {onBack && (
          <button
            onClick={onBack}
            className="inline-flex items-center gap-1.5 rounded-full border border-white/10 px-3.5 py-1.5 text-sm text-slate-300 transition-colors hover:border-white/20 hover:text-white"
          >
            <ArrowLeft className="h-4 w-4" />
            Home
          </button>
        )}
      </div>
    </header>

    <main className="relative z-10 flex flex-1 items-center justify-center px-4 pb-16 pt-8">
      <div className="hero-enter w-full max-w-[420px]">
        <div className="mb-4 flex justify-center">
          <span className="hud-pill">{eyebrow}</span>
        </div>
        <div
          className="rounded-2xl border border-brand-400/30 bg-[#0B0D0C]/85 p-7 backdrop-blur-xl"
          style={{ boxShadow: '0 0 0 1px rgba(0,0,0,0.6), 0 0 60px rgba(0,230,91,0.16), 0 30px 80px rgba(0,0,0,0.7)' }}
        >
          {children}
        </div>
      </div>
    </main>
  </div>
);
