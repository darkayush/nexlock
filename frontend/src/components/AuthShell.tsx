import React, { useEffect, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { Logo } from './Logo.js';
import { VaultCorridor } from './landing/VaultCorridor.js';

interface AuthShellProps {
  onBack?: () => void;
  children: React.ReactNode;
  /** Optional panel shown left of the form on wide screens (above it on phones). */
  aside?: React.ReactNode;
}

const WIDE = 768;
const modelHeight = () =>
  window.innerWidth >= WIDE ? Math.max(300, Math.min(520, window.innerHeight - 200)) : 180;

/** Height for the 3D model in the card's side panel: as tall as the window allows beside the form, short above it on phones. */
export const useAuthModelHeight = () => {
  const [height, setHeight] = useState(modelHeight);
  useEffect(() => {
    const onResize = () => setHeight(modelHeight());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return height;
};

/**
 * Shared frame for the login and registration screens: the landing corridor, dimmed, behind a glowing card.
 * With `aside` the card is as wide as the navigation bar, with the model on the left and the form on the right.
 */
export const AuthShell: React.FC<AuthShellProps> = ({ onBack, children, aside }) => (
  <div className="relative min-h-screen flex flex-col overflow-hidden">
    <div className="fixed inset-0">
      <VaultCorridor variant="backdrop" />
    </div>

    <header className="relative z-20 px-4 pt-4 md:px-8">
      <div className="mx-auto flex max-w-[1180px] items-center justify-between rounded-full border border-white/10 bg-[#161817]/95 md:bg-[#161817]/75 py-2.5 pl-6 pr-3 shadow-[0_10px_40px_rgba(0,0,0,0.5)] md:backdrop-blur-md md:pl-7">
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

    <main className="relative z-10 flex flex-1 items-center justify-center px-4 pb-4 pt-4 md:px-8">
      <div className={`hero-enter mx-auto w-full ${aside ? 'max-w-[420px] md:max-w-[1180px]' : 'max-w-[420px]'}`}>
        <div
          className={`rounded-2xl border border-brand-400/30 bg-[#0B0D0C]/95 md:bg-[#0B0D0C]/85 md:backdrop-blur-xl ${
            aside ? 'md:grid md:grid-cols-[minmax(0,1fr)_minmax(0,540px)]' : 'p-7'
          }`}
          style={{ boxShadow: '0 0 0 1px rgba(0,0,0,0.6), 0 0 60px rgba(0,230,91,0.16), 0 30px 80px rgba(0,0,0,0.7)' }}
        >
          {aside ? (
            <>
              <div className="flex items-center justify-center px-6 pt-5 md:border-r md:border-white/[0.06] md:p-6">{aside}</div>
              <div className="px-6 pb-6 pt-2 md:flex md:flex-col md:justify-center md:px-8 md:py-6">{children}</div>
            </>
          ) : (
            children
          )}
        </div>
      </div>
    </main>
  </div>
);
