import React, { useEffect, useMemo, useState } from 'react';
import {
  motion,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
  type MotionValue,
} from 'framer-motion';

/* ------------------------------------------------------------------------
   Full-bleed hero scene: a corridor lined with charcoal filing cabinets
   ("controlled chaos"), papers drifting through it and a soft green light
   at its centre. The camera eye follows the mouse a little (parallax).

   variant="backdrop" is a dimmed version, for the auth screens.
   ------------------------------------------------------------------------ */

export const HUD_BADGES = ['Zero-knowledge vault', 'Encrypted files', 'On-chain integrity', 'Phishing-aware autofill', 'Team key isolation'];

// Deterministic PRNG so the scene is identical on every render
const seeded = (seed: number) => () => {
  seed = (seed * 16807) % 2147483647;
  return (seed - 1) / 2147483646;
};

export const useIsMobile = () => {
  const query = '(max-width: 767px)';
  const [mobile, setMobile] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches);
  useEffect(() => {
    const mql = window.matchMedia(query);
    const onChange = () => setMobile(mql.matches);
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, []);
  return mobile;
};

interface Layout {
  perspective: number;
  depth: number; // how far each side wall runs into the scene
  cols: number;
  rows: number;
  cellW: number;
  cellH: number;
  papers: number;
}

// Far columns sit under nearly opaque fog, so two fewer cost nothing visible
const DESKTOP: Layout = { perspective: 900, depth: 1900, cols: 8, rows: 9, cellW: 190, cellH: 128, papers: 7 };
const MOBILE: Layout = { perspective: 520, depth: 1200, cols: 7, rows: 8, cellW: 170, cellH: 112, papers: 4 };

/* ------------------------------ corridor ------------------------------ */

const PaperFan: React.FC<{ seed: number; width: number }> = ({ seed, width }) => {
  const sheets = useMemo(() => {
    const rand = seeded(seed);
    return Array.from({ length: 4 + Math.floor(rand() * 4) }, () => ({
      left: 6 + rand() * 70,
      rot: -22 + rand() * 44,
      h: 26 + rand() * 22,
    }));
  }, [seed]);
  return (
    <div className="absolute inset-x-0 bottom-[78%] h-12 pointer-events-none" style={{ width }}>
      {sheets.map((s, i) => (
        <span
          key={i}
          className="absolute bottom-0 w-[26%] rounded-[1px]"
          style={{
            left: `${s.left}%`,
            height: s.h,
            transform: `rotate(${s.rot}deg)`,
            transformOrigin: 'bottom center',
            background: 'linear-gradient(180deg, #d9dadc, #9fa2a6)',
            boxShadow: '0 2px 6px rgba(0,0,0,0.5)',
          }}
        />
      ))}
    </div>
  );
};

// Drawers are drawn flat in their wall: open ones show it with a lighter face,
// a deep shadow and their papers. Pushing each one out in 3D made every drawer
// its own GPU layer (130+), which made the page slow to open and flicker on phones.
const Drawer: React.FC<{ w: number; h: number; open: number; fog: number; papers: boolean; seed: number }> = ({
  w,
  h,
  open,
  fog,
  papers,
  seed,
}) => (
  <div
    className="relative rounded-[3px]"
    style={{
      width: w,
      height: h,
      background: open
        ? 'linear-gradient(180deg, #3d4245 0%, #2b2f32 55%, #202325 100%)'
        : 'linear-gradient(180deg, #34383a 0%, #24272a 55%, #1b1d1f 100%)',
      border: '1px solid rgba(255,255,255,0.09)',
      boxShadow: open
        ? `0 ${Math.round(open / 2.5)}px ${Math.round(open)}px rgba(0,0,0,0.75), inset 0 1px 0 rgba(255,255,255,0.12)`
        : 'inset 0 1px 0 rgba(255,255,255,0.08), inset 0 -6px 10px rgba(0,0,0,0.35)',
    }}
  >
    {open > 0 && papers && <PaperFan seed={seed} width={w} />}
    {/* Label plate */}
    <span
      className="absolute left-1/2 top-[22%] -translate-x-1/2 rounded-[2px]"
      style={{
        width: '26%',
        height: '24%',
        border: '2px solid #7c8184',
        background: 'linear-gradient(180deg, #1c1f21, #2a2e30)',
      }}
    />
    {/* Handle */}
    <span className="absolute left-1/2 top-[60%] h-[5px] w-[22%] -translate-x-1/2 rounded-full bg-[#4b5054]" />
    {/* Distance fog */}
    <span className="absolute inset-0 rounded-[3px]" style={{ background: `rgba(9,10,9,${fog})` }} />
  </div>
);

const Wall: React.FC<{ side: 'left' | 'right'; layout: Layout; seed: number; sparse: boolean }> = ({
  side,
  layout,
  seed,
  sparse,
}) => {
  const columns = useMemo(() => {
    const rand = seeded(seed);
    return Array.from({ length: layout.cols }, (_, c) =>
      Array.from({ length: layout.rows }, () => {
        const isOpen = rand() < (sparse ? 0.1 : 0.17);
        return { open: isOpen ? Math.round(30 + rand() * 70) : 0, papers: rand() < 0.75, seed: Math.floor(rand() * 1e6) + c };
      })
    );
  }, [layout.cols, layout.rows, seed, sparse]);

  const drawerW = layout.cellW - 16;
  const drawerH = layout.cellH - 8;

  return (
    <div
      className="absolute bottom-0 flex"
      style={{
        [side]: 0,
        width: layout.cols * layout.cellW,
        height: layout.rows * layout.cellH,
        transformOrigin: side === 'left' ? '0% 50%' : '100% 50%',
        transform: `rotateY(${side === 'left' ? 90 : -90}deg)`,
        // Flat: the whole wall is drawn once, as one layer
        flexDirection: side === 'left' ? 'row' : 'row-reverse',
        background: '#060706',
      }}
    >
      {columns.map((column, c) => {
        const fog = Math.min(0.92, (c / layout.cols) * 1.05);
        return (
          <div
            key={c}
            className="flex flex-col justify-end gap-2 px-2 pb-2"
            style={{
              width: layout.cellW,
              borderLeft: '6px solid #0b0c0c',
              borderRight: '6px solid #0b0c0c',
            }}
          >
            {column.map((d, r) => (
              <Drawer key={r} w={drawerW} h={drawerH} open={d.open} fog={fog} papers={d.papers} seed={d.seed} />
            ))}
          </div>
        );
      })}
    </div>
  );
};

const Floor: React.FC<{ layout: Layout; glow: number }> = ({ layout, glow }) => (
  <div
    className="absolute inset-x-0 bottom-0"
    style={{
      height: layout.depth,
      transformOrigin: '50% 100%',
      transform: 'rotateX(90deg)',
      background: [
        `radial-gradient(ellipse 22% 16% at 50% 96%, rgba(0,230,91,${glow}), transparent 70%)`,
        'repeating-linear-gradient(90deg, rgba(255,255,255,0.025) 0 1px, transparent 1px 160px)',
        'linear-gradient(0deg, #1a1d1c 0%, #0d0f0e 45%, #090a09 100%)',
      ].join(','),
    }}
  />
);

const FloatingPaper: React.FC<{
  x: number;
  y: number;
  rotate: number;
  size: number;
  blur: number;
  delay: number;
  duration: number;
  animate: boolean;
  light: boolean;
}> = ({ x, y, rotate, size, blur, delay, duration, animate, light }) => (
  // A CSS animation (index.css, .paper-float) runs on the compositor, so the
  // drifting papers don't make the main thread redo work every frame
  <div
    className={`absolute ${animate ? 'paper-float' : ''}`}
    style={
      {
        left: `${x}%`,
        top: `${y}%`,
        transform: `rotate(${rotate}deg)`,
        '--paper-rot': `${rotate}deg`,
        animationDuration: `${duration}s`,
        animationDelay: `${delay}s`,
      } as React.CSSProperties
    }
  >
    <div
      className="rounded-[2px] p-[9%] space-y-[6%] overflow-hidden"
      style={{
        width: size,
        height: size * 1.3,
        background: 'linear-gradient(155deg, #eceded 0%, #c9cbcd 55%, #9a9da1 100%)',
        // No blur filter: it would be redrawn on every frame of the float. Near
        // ("blurred") sheets are just fainter.
        boxShadow: light ? '0 10px 18px rgba(0,0,0,0.55)' : '0 16px 26px rgba(0,0,0,0.6)',
        opacity: blur ? 0.62 : 0.85,
        transform: 'perspective(500px) rotateX(28deg) rotateY(-24deg)',
      }}
    >
      {[70, 92, 84, 60, 88, 76, 50].map((w, i) => (
        <div key={i} className="h-[2px] rounded-full bg-black/25" style={{ width: `${w}%` }} />
      ))}
    </div>
  </div>
);

/* ------------------------------ scene ------------------------------ */

const useParallaxLayer = (sx: MotionValue<number>, sy: MotionValue<number>, depth: number) => ({
  x: useTransform(sx, v => v * depth),
  y: useTransform(sy, v => v * depth),
});

interface VaultCorridorProps {
  variant?: 'hero' | 'backdrop';
}

export const VaultCorridor: React.FC<VaultCorridorProps> = ({ variant = 'hero' }) => {
  const hero = variant === 'hero';
  const compact = useIsMobile();
  const reduceMotion = useReducedMotion();
  const layout = compact ? MOBILE : DESKTOP;

  // Mouse parallax: the camera eye drifts (perspective origin), foreground layers shift ±10px
  const mx = useMotionValue(0);
  const my = useMotionValue(0);
  const sx = useSpring(mx, { stiffness: 70, damping: 20, mass: 0.6 });
  const sy = useSpring(my, { stiffness: 70, damping: 20, mass: 0.6 });
  const eye = useTransform([sx, sy], ([x, y]: number[]) => `${50 - x * 2}% ${44 - y * 2}%`);
  const paperLayer = useParallaxLayer(sx, sy, 10);

  useEffect(() => {
    if (reduceMotion || compact) return;
    const onMove = (e: MouseEvent) => {
      mx.set((e.clientX / window.innerWidth) * 2 - 1);
      my.set((e.clientY / window.innerHeight) * 2 - 1);
    };
    window.addEventListener('mousemove', onMove);
    return () => window.removeEventListener('mousemove', onMove);
  }, [reduceMotion, compact, mx, my]);

  // Paint the page (headline, buttons) first, then fade the cabinet walls in,
  // then start the drifting papers. Drawing the walls is the slowest part of
  // the first frame, so this keeps opening the site quick.
  const [wallsIn, setWallsIn] = useState(false);
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => (raf2 = requestAnimationFrame(() => setWallsIn(true))));
    const t = window.setTimeout(() => setSettled(true), 1200);
    return () => {
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
      window.clearTimeout(t);
    };
  }, []);

  const papers = useMemo(() => {
    const rand = seeded(compact ? 11 : 99);
    return Array.from({ length: layout.papers }, (_, i) => {
      const leftSide = i % 2 === 1;
      const big = i < 3;
      return {
        x: leftSide ? -4 + rand() * 24 : 74 + rand() * 24,
        y: big ? 62 + rand() * 26 : 30 + rand() * 50,
        rotate: -30 + rand() * 60,
        size: big ? (compact ? 60 : 96) + rand() * 30 : (compact ? 24 : 34) + rand() * 26,
        blur: big ? 2 : 0,
        delay: rand() * 3,
        duration: 6 + rand() * 4,
      };
    });
  }, [compact, layout.papers]);

  return (
    // `contain` keeps the scene's repaints from spreading to the page above it
    <div className="absolute inset-0 overflow-hidden select-none" style={{ contain: 'layout paint' }} aria-hidden={!hero}>
      {/* Corridor */}
      <motion.div
        className="absolute inset-0 transition-opacity duration-700"
        style={{ perspective: layout.perspective, perspectiveOrigin: eye, transformStyle: 'preserve-3d', opacity: wallsIn ? 1 : 0 }}
      >
        <Floor layout={layout} glow={hero ? 0.22 : 0.12} />
        {wallsIn && (
          <>
            <Wall side="left" layout={layout} seed={compact ? 5 : 21} sparse={compact} />
            <Wall side="right" layout={layout} seed={compact ? 8 : 77} sparse={compact} />
          </>
        )}
      </motion.div>

      {/* Ceiling darkness and centre light */}
      <div className="absolute inset-x-0 top-0 h-[38%] bg-gradient-to-b from-[#090A09] via-[#090A09]/80 to-transparent pointer-events-none" />
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background: hero
            ? `radial-gradient(ellipse ${compact ? '60% 40%' : '30% 40%'} at 50% 70%, rgba(0,230,91,0.14), transparent 70%)`
            : 'radial-gradient(ellipse 32% 40% at 50% 52%, rgba(0,230,91,0.14), transparent 70%)',
        }}
      />

      {/* Floating sheets (foreground) */}
      <motion.div className="absolute inset-0 pointer-events-none" style={paperLayer}>
        {papers.map((p, i) => (
          <FloatingPaper key={i} {...p} animate={settled && !reduceMotion} light={compact} />
        ))}
      </motion.div>

      {/* Edge masks: blend into the page */}
      <div className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-[#090A09] to-transparent pointer-events-none" />
      {!hero && <div className="absolute inset-0 bg-[#090A09]/55 pointer-events-none" />}
    </div>
  );
};
