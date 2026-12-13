import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { DEMO_CARD, DEMO_FILE, DEMO_LOGIN, DEMO_NOTE } from '../three/demo.js';

/* ------------------------------------------------------------------------
   Landing section showing the four 3D item models with demo data.
   three.js is only downloaded once this section scrolls near the screen,
   so the first paint of the landing page stays light.
   ------------------------------------------------------------------------ */

const Card3D = lazy(() => import('../three/Card3D.js'));
const Lock3D = lazy(() => import('../three/Lock3D.js'));
const Note3D = lazy(() => import('../three/Note3D.js'));
const File3D = lazy(() => import('../three/File3D.js'));

const useNearViewport = () => {
  const ref = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || near) return;
    if (!('IntersectionObserver' in window)) {
      setNear(true);
      return;
    }
    const io = new IntersectionObserver(entries => entries.some(e => e.isIntersecting) && setNear(true), {
      rootMargin: '300px 0px',
    });
    io.observe(el);
    return () => io.disconnect();
  }, [near]);
  return { ref, near };
};

const MODEL_HEIGHT = 300;

const Tile: React.FC<{ index: string; title: string; body: string; near: boolean; children: React.ReactNode }> = ({
  index,
  title,
  body,
  near,
  children,
}) => (
  <div className="flex flex-col overflow-hidden rounded-xl border border-white/[0.08] bg-[#0C0D0C]">
    <div className="relative" style={{ height: MODEL_HEIGHT }}>
      {near ? <Suspense fallback={<div style={{ height: MODEL_HEIGHT }} />}>{children}</Suspense> : null}
    </div>
    <div className="border-t border-white/[0.06] p-6">
      <span className="font-mono text-xs text-brand-400">{index}</span>
      <h3 className="mt-3 text-base font-semibold text-slate-100">{title}</h3>
      <p className="mt-2 text-sm leading-relaxed text-slate-400">{body}</p>
    </div>
  </div>
);

export const VaultShowcase: React.FC = () => {
  const { ref, near } = useNearViewport();

  return (
    <section id="vault" className="mx-auto max-w-[1280px] px-5 pb-24 md:px-8">
      <div className="max-w-xl">
        <span className="hud-label text-brand-400">Inside the vault</span>
        <h2 className="mt-3 text-3xl font-semibold tracking-tight text-slate-50">Every secret, sealed in its own shape.</h2>
        <p className="mt-4 text-sm leading-relaxed text-slate-400">
          Cards, logins, notes and files are each encrypted on your device. Drag a model to spin it, click to open it.
        </p>
      </div>

      <div ref={ref} className="mt-12 grid gap-4 md:grid-cols-2">
        <Tile
          index="CARD"
          title="Cards, masked by default"
          body="The number stays hidden until you reveal it, and the security code lives on the back."
          near={near}
        >
          <Card3D {...DEMO_CARD} height={MODEL_HEIGHT} />
        </Tile>
        <Tile
          index="LOGIN"
          title="Logins that show their strength"
          body="The padlock glows red, amber or green with password strength. The password itself is never drawn."
          near={near}
        >
          <Lock3D {...DEMO_LOGIN} height={MODEL_HEIGHT} />
        </Tile>
        <Tile
          index="NOTE"
          title="Notes under seal"
          body="Recovery codes, keys and private notes, encrypted end to end like everything else."
          near={near}
        >
          <Note3D {...DEMO_NOTE} height={MODEL_HEIGHT} />
        </Tile>
        <Tile
          index="FILE"
          title="Files only you can open"
          body="Scans and documents are encrypted in your browser before upload, and their fingerprint is part of your vault's proof."
          near={near}
        >
          <File3D {...DEMO_FILE} height={MODEL_HEIGHT} />
        </Tile>
      </div>
    </section>
  );
};
