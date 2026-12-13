import React, { useEffect, useState } from 'react';
import { ArrowRight, Menu, X } from 'lucide-react';
import { VaultCorridor, HUD_BADGES } from './VaultCorridor.js';
import { Logo } from '../Logo.js';
import { TypedHeadline } from './TypedHeadline.js';
import { VaultShowcase } from './VaultShowcase.js';

interface LandingProps {
  onLogin: () => void;
  onRegister: () => void;
}

const NAV_LINKS = [
  { label: 'Product', href: '#product' },
  { label: 'Vault', href: '#vault' },
  { label: 'Security', href: '#security' },
  { label: 'Integrity', href: '#integrity' },
  { label: 'Teams', href: '#teams' },
];

const Eyebrow: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <span className="hud-label text-brand-400">{children}</span>
);

const STEPS = [
  {
    n: '01',
    title: 'Encrypted on your device',
    body: 'Your master password never leaves the browser. Argon2id derives your keys locally, and every item is sealed with AES-256-GCM before it is uploaded.',
  },
  {
    n: '02',
    title: 'Bound to its place',
    body: 'Each ciphertext is cryptographically tied to its item, type and field. The server cannot swap, reorder or downgrade anything without decryption failing.',
  },
  {
    n: '03',
    title: 'Proven on Ethereum',
    body: 'After every change your devices sign a commitment to the whole vault. Commitments are anchored on-chain, so tampering or rollback is caught.',
  },
];

const SPECS = [
  ['Key derivation', 'Argon2id · 64 MB · t=3'],
  ['Vault encryption', 'AES-256-GCM + AAD'],
  ['Key exchange', 'RSA-OAEP 3072 · SHA-256'],
  ['Integrity proofs', 'SHA-256 Merkle · Ethereum'],
  ['Second factor', 'TOTP · WebAuthn passkeys'],
  ['Sessions', 'Rotating refresh · reuse detection'],
];

// Fixed pill navigation: logo left, section links centred, actions right.
// Turns more solid once the page is scrolled so it stays readable over content.
const LandingNav: React.FC<LandingProps> = ({ onLogin, onRegister }) => {
  const [scrolled, setScrolled] = useState(false);
  const [active, setActive] = useState<string | null>(null);
  // Phones: the section links live in a drop-down menu
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenuOpen(false); };
    // Close when the screen grows past the phone layout
    const onResize = () => { if (window.innerWidth >= 768) setMenuOpen(false); };
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onResize);
    };
  }, [menuOpen]);

  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      setScrolled(window.scrollY > 24);

      // The current section is the last one whose top has passed under the bar
      const line = 120;
      let current: string | null = null;
      for (const { href } of NAV_LINKS) {
        const el = document.getElementById(href.slice(1));
        if (el && el.getBoundingClientRect().top <= line) current = href;
      }
      // Short final sections never reach the line: at the very bottom, pick the last one
      const atBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
      if (atBottom) current = NAV_LINKS[NAV_LINKS.length - 1].href;
      setActive(current);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, []);

  return (
    <header className="fixed inset-x-0 top-0 z-50 px-3 pt-3 sm:px-4 sm:pt-4 md:px-8">
      <nav
        className={`mx-auto grid max-w-[1180px] grid-cols-[1fr_auto_1fr] items-center rounded-full border py-2 pl-4 pr-2 sm:py-2.5 sm:pl-6 sm:pr-3 md:backdrop-blur-md transition-[background-color,border-color,box-shadow] duration-300 md:pl-7 ${
          scrolled
            ? 'border-white/[0.14] bg-[#0E100F]/90 shadow-[0_12px_40px_rgba(0,0,0,0.65)]'
            : 'border-white/10 bg-[#161817]/95 shadow-[0_10px_40px_rgba(0,0,0,0.5)] md:bg-[#161817]/75'
        }`}
      >
        <a href="#top" className="flex items-center justify-self-start">
          <Logo />
        </a>
        <div className="hidden items-center gap-7 md:flex">
          {NAV_LINKS.map(link => {
            const isActive = active === link.href;
            return (
              <a
                key={link.href}
                href={link.href}
                aria-current={isActive ? 'location' : undefined}
                className={`relative py-1 text-sm transition-colors ${
                  isActive ? 'text-white' : 'text-slate-300/80 hover:text-white'
                }`}
              >
                {link.label}
                {/* Green underline for the section you're in */}
                <span
                  className={`absolute inset-x-0 -bottom-0.5 mx-auto h-[2px] rounded-full bg-brand-400 transition-all duration-300 ${
                    isActive ? 'w-full opacity-100 shadow-[0_0_8px_rgba(0,230,91,0.7)]' : 'w-0 opacity-0'
                  }`}
                />
              </a>
            );
          })}
        </div>
        <div className="col-start-3 flex items-center gap-2 justify-self-end sm:gap-4">
          <button onClick={onLogin} className="hidden text-sm text-slate-300/80 transition-colors hover:text-white sm:block">
            Login
          </button>
          <button
            onClick={onRegister}
            className="whitespace-nowrap rounded-full bg-white px-3.5 py-1.5 text-sm font-medium text-[#090A09] transition-colors hover:bg-slate-200 sm:px-4"
          >
            Create vault
          </button>
          <button
            onClick={() => setMenuOpen(o => !o)}
            className="flex h-9 w-9 items-center justify-center rounded-full text-slate-200 transition-colors hover:bg-white/10 md:hidden"
            aria-label={menuOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={menuOpen}
            aria-controls="landing-mobile-menu"
          >
            {menuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </nav>

      {/* Phone menu: same links, same "you are here" highlight */}
      <div
        id="landing-mobile-menu"
        className={`mx-auto mt-2 max-w-[1180px] origin-top overflow-hidden rounded-3xl border border-white/[0.12] bg-[#0E100F]/95 shadow-[0_20px_50px_rgba(0,0,0,0.7)] md:backdrop-blur-md transition-all duration-200 md:hidden ${
          menuOpen ? 'scale-y-100 opacity-100' : 'pointer-events-none scale-y-95 opacity-0'
        }`}
        aria-hidden={!menuOpen}
      >
        <div className="flex flex-col p-2">
          {NAV_LINKS.map(link => {
            const isActive = active === link.href;
            return (
              <a
                key={link.href}
                href={link.href}
                tabIndex={menuOpen ? 0 : -1}
                onClick={() => setMenuOpen(false)}
                aria-current={isActive ? 'location' : undefined}
                className={`flex items-center justify-between rounded-2xl px-4 py-3 text-[15px] transition-colors ${
                  isActive ? 'bg-white/[0.06] text-white' : 'text-slate-300 hover:bg-white/[0.04] hover:text-white'
                }`}
              >
                {link.label}
                {isActive && <span className="h-1.5 w-1.5 rounded-full bg-brand-400 shadow-[0_0_8px_rgba(0,230,91,0.8)]" />}
              </a>
            );
          })}
          <button
            onClick={() => { setMenuOpen(false); onLogin(); }}
            tabIndex={menuOpen ? 0 : -1}
            className="mt-1 rounded-2xl border-t border-white/[0.06] px-4 py-3 text-left text-[15px] text-slate-300 hover:text-white sm:hidden"
          >
            Login
          </button>
        </div>
      </div>
    </header>
  );
};

export const Landing: React.FC<LandingProps> = ({ onLogin, onRegister }) => (
  <div className="min-h-screen bg-[#090A09] text-slate-100">
    <LandingNav onLogin={onLogin} onRegister={onRegister} />

    {/* Hero: full-bleed corridor scene with the copy floating above the core */}
    <section id="top" className="relative h-[100svh] min-h-[680px] max-h-[1080px]">
      <VaultCorridor />


      {/* Copy */}
      <div className="pointer-events-none relative z-10 flex h-full items-center justify-center px-5 pb-10 pt-[96px] text-center">
        <div className="hero-enter max-w-4xl">
          <h1
            className="font-semibold text-white"
            style={{
              fontSize: 'clamp(2.6rem, 6.2vw, 5.25rem)',
              lineHeight: 1.04,
              letterSpacing: '-0.035em',
              textShadow: '0 4px 40px rgba(0,0,0,0.8)',
            }}
          >
            <TypedHeadline lines={['Password security', 'you can verify']} />
          </h1>
          <p className="mx-auto mb-8 mt-5 max-w-[540px] text-[15px] leading-relaxed text-[#B4B4BB] md:text-base">
            NexLock encrypts every password, card, note and file on your device and anchors proof of your vault on Ethereum, so no one,
            including our server, can read it or quietly change it.
          </p>
          <button onClick={onRegister} className="cta-green pointer-events-auto">
            <span>Create your vault</span>
          </button>

          {/* What you get, as a row of pills */}
          <div className="mx-auto mt-10 flex max-w-3xl flex-wrap justify-center gap-2.5">
            {HUD_BADGES.map(label => (
              <span key={label} className="hud-pill px-3.5 py-1.5 text-[11px]">
                {label}
              </span>
            ))}
          </div>
        </div>
      </div>
    </section>

    {/* How it works */}
    <section id="product" className="mx-auto max-w-[1280px] px-5 py-24 md:px-8">
      <div className="max-w-xl">
        <Eyebrow>How it works</Eyebrow>
        <h2 className="mt-3 text-3xl font-semibold tracking-tight text-slate-50">Three layers between your data and anyone else.</h2>
      </div>
      <div className="mt-12 grid gap-px overflow-hidden rounded-xl border border-white/[0.08] bg-white/[0.08] md:grid-cols-3">
        {STEPS.map(step => (
          <div key={step.n} className="bg-[#0C0D0C] p-7">
            <span className="font-mono text-xs text-brand-400">{step.n}</span>
            <h3 className="mt-4 text-base font-semibold text-slate-100">{step.title}</h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-400">{step.body}</p>
          </div>
        ))}
      </div>
    </section>

    {/* 3D models of what you store */}
    <VaultShowcase />

    {/* Security spec */}
    <section id="security" className="border-y border-white/[0.06] bg-[#0C0D0C]">
      <div className="mx-auto grid max-w-[1280px] gap-12 px-5 py-20 md:grid-cols-[1fr_1.4fr] md:px-8">
        <div>
          <Eyebrow>Security model</Eyebrow>
          <h2 className="mt-3 text-3xl font-semibold tracking-tight text-slate-50">Standard primitives. No custom crypto.</h2>
          <p className="mt-4 max-w-md text-sm leading-relaxed text-slate-400">
            Every algorithm is a vetted, widely reviewed standard. What NexLock adds is how they are composed: so the server only
            ever stores data it cannot read or silently change.
          </p>
        </div>
        <dl className="divide-y divide-white/[0.06] rounded-xl border border-white/[0.08]">
          {SPECS.map(([k, v]) => (
            <div key={k} className="flex items-center justify-between gap-6 px-5 py-3.5">
              <dt className="hud-label">{k}</dt>
              <dd className="text-right font-mono text-[13px] text-slate-200">{v}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>

    {/* Integrity */}
    <section id="integrity" className="mx-auto grid max-w-[1280px] items-center gap-12 px-5 py-24 md:grid-cols-2 md:px-8">
      <div>
        <Eyebrow>Verifiable integrity</Eyebrow>
        <h2 className="mt-3 text-3xl font-semibold tracking-tight text-slate-50">Don&apos;t trust the server. Check it.</h2>
        <p className="mt-4 max-w-md text-sm leading-relaxed text-slate-400">
          Your browser reads the anchor contract directly from Ethereum and checks a Merkle proof for your vault. If anything was
          edited, deleted or rolled back, NexLock shows it and makes the vault read-only.
        </p>
      </div>
      <div className="rounded-xl border border-white/[0.08] bg-[#0C0D0C] p-5 font-mono text-[12px] leading-relaxed">
        <div className="mb-3 flex items-center justify-between">
          <span className="hud-label">integrity.verify()</span>
          <span className="badge-success">verified</span>
        </div>
        {[
          ['commitment', '#42 · signed by your device'],
          ['vault root', '9f3a…c71e  ✓ matches 128 items'],
          ['epoch', '1,204 · NexLockAnchor'],
          ['merkle proof', '7 steps  ✓ on-chain root'],
          ['audit chain', '311 entries  ✓ intact'],
        ].map(([k, v]) => (
          <div key={k} className="flex gap-4 border-t border-white/[0.05] py-1.5">
            <span className="w-28 shrink-0 text-slate-500">{k}</span>
            <span className="text-slate-200">{v}</span>
          </div>
        ))}
      </div>
    </section>

    {/* Teams */}
    <section id="teams" className="mx-auto max-w-[1280px] px-5 pb-24 md:px-8">
      <div className="flex flex-col items-start justify-between gap-8 rounded-xl border border-white/[0.08] bg-[#0C0D0C] p-8 md:flex-row md:items-center">
        <div className="max-w-xl">
          <Eyebrow>Teams & recovery</Eyebrow>
          <h2 className="mt-3 text-2xl font-semibold tracking-tight text-slate-50">Share keys, not secrets.</h2>
          <p className="mt-3 text-sm leading-relaxed text-slate-400">
            Invite teammates with end-to-end key exchange, rotate the org key when someone leaves, and nominate emergency
            contacts with a time-locked release.
          </p>
        </div>
        <button onClick={onRegister} className="glass-button-primary shrink-0 px-5 py-2.5">
          Get started
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>
    </section>

    <footer className="border-t border-white/[0.06]">
      <div className="mx-auto flex max-w-[1280px] flex-col items-center justify-between gap-3 px-5 py-8 text-xs text-slate-500 md:flex-row md:px-8">
        <div className="flex items-center gap-2">
          <Logo size="sm" />
        </div>
        <span className="font-mono uppercase tracking-hud">Client-side encryption · on-chain integrity</span>
      </div>
    </footer>
  </div>
);
