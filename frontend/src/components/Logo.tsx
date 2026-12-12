import React from 'react';

/** The NexLock mark: two hexagonal links joined by a diagonal band (also in public/nexlock-mark.svg). */
export const LogoMark: React.FC<{ height?: number; className?: string }> = ({ height = 28, className }) => (
  <svg
    viewBox="6 6 84 113"
    height={height}
    width={(height * 84) / 113}
    className={className}
    aria-hidden="true"
    focusable="false"
  >
    <path
      fill="#57B887"
      fillRule="evenodd"
      d="M48 10 L75 25.5 L75 45.5 L86 52 L86 95 L83 96.5 L26 64.5 L24.5 64.5 L24.5 87 L48 100 L61.5 93.5 L74 101 L48 115 L10 94 L10 52 L21 45.5 L21 25.5 Z M33 33 L48.8 23.6 L63.5 32 L63.8 51 L72 48 L72 74 L33 52 Z"
    />
    {/* The fold where the band passes under the top link */}
    <path fill="#0B0D0C" d="M72 48 L49 61.6 L61.5 68.4 L72 63 Z" />
  </svg>
);

const SIZES = {
  sm: { mark: 25, text: 'text-[18px]', gap: 'gap-2' },
  md: { mark: 32, text: 'text-[22px]', gap: 'gap-2.5' },
  lg: { mark: 42, text: 'text-[28px]', gap: 'gap-3' },
} as const;

/** Full logo: mark + "nexlock" wordmark ("nex" bold, "lock" regular), white for the dark UI. */
export const Logo: React.FC<{ size?: keyof typeof SIZES; className?: string }> = ({ size = 'md', className = '' }) => {
  const s = SIZES[size];
  return (
    <span className={`inline-flex items-center ${s.gap} ${className}`} aria-label="NexLock">
      <LogoMark height={s.mark} />
      <span className={`${s.text} leading-none tracking-[-0.02em] text-white`} aria-hidden="true">
        <span className="font-bold">nex</span>
        <span className="font-normal">lock</span>
      </span>
    </span>
  );
};
