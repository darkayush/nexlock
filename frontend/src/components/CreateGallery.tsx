import React, { Suspense, lazy, useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { Plus } from 'lucide-react';
import type { VaultItemType } from '../store/vault.store.js';
import { ModelInteractiveContext } from './three/hintContext.js';
import { DEMO_CARD, DEMO_FILE, DEMO_LOGIN, DEMO_NOTE } from './three/demo.js';

/* ------------------------------------------------------------------------
   The vault's home screen: the four 3D models filling the viewport. Each
   tile can open the saved items of that type, or add a new one; the add
   form grows out of the tile that was clicked.
   ------------------------------------------------------------------------ */

// three.js is loaded only when this pane is shown
const Card3D = lazy(() => import('./three/Card3D.js'));
const Lock3D = lazy(() => import('./three/Lock3D.js'));
const Note3D = lazy(() => import('./three/Note3D.js'));
const File3D = lazy(() => import('./three/File3D.js'));

interface Tile {
  type: VaultItemType;
  /** Singular and plural names, e.g. "card" / "cards". */
  one: string;
  many: string;
  body: string;
  model: (height: number) => React.ReactNode;
}

const TILES: Tile[] = [
  {
    type: 'LOGIN',
    one: 'login',
    many: 'logins',
    body: 'Website passwords, with a strength check as you type.',
    model: h => <Lock3D {...DEMO_LOGIN} height={h} />,
  },
  {
    type: 'CARD',
    one: 'card',
    many: 'cards',
    body: 'Payment cards, masked until you reveal them.',
    model: h => <Card3D {...DEMO_CARD} height={h} />,
  },
  {
    type: 'NOTE',
    one: 'note',
    many: 'notes',
    body: 'Recovery codes, keys and private notes.',
    model: h => <Note3D {...DEMO_NOTE} height={h} />,
  },
  {
    type: 'FILE',
    one: 'file',
    many: 'files',
    body: 'Scans and documents, encrypted before upload.',
    model: h => <File3D {...DEMO_FILE} height={h} />,
  },
];

const TITLES: Record<VaultItemType, string> = { LOGIN: 'Logins', CARD: 'Cards', NOTE: 'Secure notes', FILE: 'Files' };

// Model height that lets the 2x2 grid fill the screen without scrolling
const useModelHeight = () => {
  const measure = () => {
    if (typeof window === 'undefined') return 220;
    if (window.innerWidth < 768) return 210;
    // navbar 76 + heading 96 + paddings 64 + gap 16 + two tile footers 2x72
    return Math.max(170, Math.min(380, Math.floor((window.innerHeight - 76 - 96 - 64 - 16 - 144) / 2)));
  };
  const [h, setH] = useState(measure);
  useEffect(() => {
    const on = () => setH(measure());
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return h;
};

interface CreateGalleryProps {
  counts: Record<VaultItemType, number>;
  onCreate: (type: VaultItemType, origin: DOMRect) => void;
  onView: (type: VaultItemType) => void;
}

export const CreateGallery: React.FC<CreateGalleryProps> = ({ counts, onCreate, onView }) => {
  const reduceMotion = useReducedMotion();
  const modelH = useModelHeight();
  const total = counts.LOGIN + counts.CARD + counts.NOTE + counts.FILE;

  return (
    // page-x: same width as the navbar pill, so the edges line up
    <div className="flex-1 min-w-0 overflow-y-auto bg-slate-900/10 page-x py-4 sm:py-6 lg:py-8">
      <div>
        <div className="mb-6">
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-50">{total ? 'Your vault' : 'Start your vault'}</h1>
          <p className="mt-1 text-sm text-slate-400">
            {total
              ? `${total} item${total === 1 ? '' : 's'}, each encrypted on your device. Open a type to see what's saved, or add something new.`
              : 'Pick what to add first. Everything is encrypted on this device before it is saved.'}
          </p>
        </div>

        {/* The models are decoration: no hint, and clicks go to the tile's own buttons */}
        <ModelInteractiveContext.Provider value={false}>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {TILES.map((tile, i) => (
              <motion.div
                key={tile.type}
                initial={reduceMotion ? false : { opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: i * 0.06, duration: 0.35 }}
                className="group flex flex-col overflow-hidden rounded-xl border border-white/[0.08] bg-[#0C0D0C] transition-colors hover:border-brand-500/30"
              >
                {/* Clicking the model also adds one, growing the form out of the tile */}
                <button
                  type="button"
                  onClick={e => onCreate(tile.type, (e.currentTarget.parentElement ?? e.currentTarget).getBoundingClientRect())}
                  className="block w-full focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500/60"
                  aria-label={`New ${tile.one}`}
                  tabIndex={-1}
                >
                  <div className="pointer-events-none transition-transform duration-300 group-hover:scale-[1.03]" style={{ height: modelH }}>
                    <Suspense fallback={<div style={{ height: modelH }} />}>{tile.model(modelH)}</Suspense>
                  </div>
                </button>
                <div className="flex flex-wrap items-center gap-3 border-t border-white/[0.06] px-5 py-4">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-slate-100">{TITLES[tile.type]}</p>
                    <p className="text-xs text-slate-500 truncate">{tile.body}</p>
                  </div>
                  <div className="flex shrink-0 gap-2">
                    <button
                      type="button"
                      onClick={() => onView(tile.type)}
                      className="rounded-lg border border-white/10 px-3 py-1.5 text-xs font-semibold text-slate-300 transition-colors hover:border-white/25 hover:bg-white/[0.04] hover:text-white"
                    >
                      View saved {tile.many}
                      <span className="ml-1.5 rounded-full bg-white/[0.08] px-1.5 py-0.5 font-mono text-[10px] text-slate-300">{counts[tile.type]}</span>
                    </button>
                    <button
                      type="button"
                      onClick={e => onCreate(tile.type, e.currentTarget.closest('.group')!.getBoundingClientRect())}
                      className="flex items-center gap-1 rounded-lg bg-brand-500 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-brand-400"
                    >
                      <Plus className="w-3.5 h-3.5" /> New {tile.one}
                    </button>
                  </div>
                </div>
              </motion.div>
            ))}
          </div>
        </ModelInteractiveContext.Provider>
      </div>
    </div>
  );
};
