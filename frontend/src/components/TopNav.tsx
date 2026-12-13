import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronDown, Lock, LogOut, Menu } from 'lucide-react';
import { useAuthStore } from '../store/auth.store.js';
import { Logo } from './Logo.js';

/* ------------------------------------------------------------------------
   Top navigation bar for the unlocked app. The vault's home is the 3D model
   gallery; every other page lives in the Menu drop-down, and the account
   (email, lock, sign out) in the profile drop-down on the right.
   ------------------------------------------------------------------------ */

export type AppTab =
  | 'home'
  | 'all'
  | 'login'
  | 'note'
  | 'card'
  | 'file'
  | 'favorites'
  | 'trash'
  | 'security'
  | 'settings'
  | 'sharing'
  | 'emergency'
  | 'logs'
  | 'admin';

export const TAB_TITLES: Record<AppTab, string> = {
  home: 'Vault',
  all: 'All items',
  login: 'Logins',
  card: 'Cards',
  note: 'Secure notes',
  file: 'Files',
  favorites: 'Favorites',
  trash: 'Trash',
  security: 'Security Auditor',
  settings: 'Settings & 2FA',
  sharing: 'Team Sharing',
  emergency: 'Emergency Access',
  logs: 'Activity Logs',
  admin: 'Admin Console',
};

// Centred links on wide screens (like the landing page's pill bar)
const PRIMARY: AppTab[] = ['home', 'all', 'favorites', 'security', 'settings'];
const PRIMARY_LABEL: Partial<Record<AppTab, string>> = { home: 'Vault', security: 'Security', settings: 'Settings' };

// The Menu drop-down: on phones it lists everything, on wide screens only what isn't centred
const MENU_GROUPS: { label: string; tabs: AppTab[]; wideToo?: boolean }[] = [
  { label: 'Browse', tabs: ['home', 'all', 'favorites', 'trash'] },
  { label: 'Tools', tabs: ['security', 'settings'] },
  { label: 'Enterprise', tabs: ['sharing', 'emergency', 'logs', 'admin'], wideToo: true },
];
const isPrimary = (tab: AppTab) => PRIMARY.includes(tab);
// The item-type lists belong to the Vault page
const TYPE_TABS: AppTab[] = ['login', 'card', 'note', 'file'];

/** Open/close state for a drop-down that closes on outside click or Escape. */
const useDropdown = () => {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);
  return { open, setOpen, ref };
};

const panel = 'absolute top-full mt-2 z-50 rounded-xl border border-white/10 bg-[#101211] p-1.5 shadow-2xl shadow-black/60';
const panelMotion = {
  initial: { opacity: 0, y: -6, scale: 0.98 },
  animate: { opacity: 1, y: 0, scale: 1 },
  exit: { opacity: 0, y: -6, scale: 0.98 },
  transition: { duration: 0.15 },
};

interface TopNavProps {
  activeTab: AppTab;
  setActiveTab: (tab: AppTab) => void;
  onLock: () => void;
}

export const TopNav: React.FC<TopNavProps> = ({ activeTab, setActiveTab, onLock }) => {
  const { user, logout } = useAuthStore();
  const menu = useDropdown();
  const profile = useDropdown();
  const go = (tab: AppTab) => {
    menu.setOpen(false);
    profile.setOpen(false);
    setActiveTab(tab);
  };
  const initial = (user?.email?.[0] || '?').toUpperCase();

  const isActive = (tab: AppTab) => activeTab === tab || (tab === 'home' && TYPE_TABS.includes(activeTab));

  return (
    <header className="relative z-40 shrink-0 px-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-2 sm:px-4 md:px-8 select-none">
      <nav className="mx-auto grid max-w-[1180px] grid-cols-[1fr_auto_1fr] items-center rounded-full border border-white/10 bg-[#161817]/75 py-1.5 pl-4 pr-1.5 shadow-[0_10px_40px_rgba(0,0,0,0.5)] backdrop-blur-md sm:pl-6 md:pl-7">
        <button
          onClick={() => go('home')}
          className="flex items-center justify-self-start rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/60"
          aria-label="Vault home"
        >
          <Logo />
        </button>

        {/* Main pages, centred, with the green underline for where you are */}
        <div className="hidden items-center gap-7 md:flex">
          {PRIMARY.map(tab => {
            const active = isActive(tab);
            return (
              <button
                key={tab}
                onClick={() => go(tab)}
                aria-current={active ? 'page' : undefined}
                className={`relative py-1 text-sm transition-colors ${active ? 'text-white' : 'text-slate-300/80 hover:text-white'}`}
              >
                {PRIMARY_LABEL[tab] ?? TAB_TITLES[tab]}
                <span
                  className={`absolute inset-x-0 -bottom-0.5 mx-auto h-[2px] rounded-full bg-brand-400 transition-all duration-300 ${
                    active ? 'w-full opacity-100 shadow-[0_0_8px_rgba(0,230,91,0.7)]' : 'w-0 opacity-0'
                  }`}
                />
              </button>
            );
          })}
        </div>

        <div className="col-start-3 flex items-center gap-1.5 justify-self-end sm:gap-2">
        {/* Everything else */}
        <div ref={menu.ref} className="relative">
          <button
            onClick={() => menu.setOpen(o => !o)}
            aria-haspopup="menu"
            aria-expanded={menu.open}
            className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm transition-colors ${
              menu.open ? 'bg-white/10 text-white' : 'text-slate-300/80 hover:text-white hover:bg-white/[0.06]'
            }`}
          >
            <Menu className="w-4 h-4 md:hidden" />
            <span className="hidden sm:inline">{'More'}</span>
            <ChevronDown className={`w-3.5 h-3.5 transition-transform ${menu.open ? 'rotate-180' : ''}`} />
          </button>
          <AnimatePresence>
            {menu.open && (
              <motion.div role="menu" {...panelMotion} className={`${panel} right-0 w-64 origin-top-right`}>
                {MENU_GROUPS.map((group, gi) => {
                  const wideTabs = group.tabs.filter(t => !isPrimary(t));
                  return (
                    <div
                      key={group.label}
                      className={`${gi ? 'mt-1 pt-1 border-t border-white/[0.06]' : ''} ${wideTabs.length || group.wideToo ? '' : 'md:hidden'}`}
                    >
                      <p className="hud-label text-slate-500 px-2.5 pt-2 pb-1">{group.label}</p>
                      {group.tabs.map(tab => (
                        <button
                          key={tab}
                          role="menuitem"
                          onClick={() => go(tab)}
                          className={`w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-sm transition-colors ${
                            isPrimary(tab) ? 'flex md:hidden' : 'flex'
                          } ${isActive(tab) ? 'bg-white/[0.06] text-white' : 'text-slate-300 hover:bg-white/[0.04] hover:text-white'}`}
                        >
                          {TAB_TITLES[tab]}
                          {isActive(tab) && <span className="w-1.5 h-1.5 rounded-full bg-brand-400 shadow-[0_0_8px_rgba(0,230,91,0.8)]" />}
                        </button>
                      ))}
                    </div>
                  );
                })}
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Account */}
        <div ref={profile.ref} className="relative">
          <button
            onClick={() => profile.setOpen(o => !o)}
            aria-haspopup="menu"
            aria-expanded={profile.open}
            aria-label="Account"
            className={`w-9 h-9 rounded-full flex items-center justify-center text-sm font-semibold transition-colors ${
              profile.open ? 'bg-brand-400 text-[#090A09]' : 'bg-white text-[#090A09] hover:bg-slate-200'
            }`}
          >
            {initial}
          </button>
          <AnimatePresence>
            {profile.open && (
              <motion.div role="menu" {...panelMotion} className={`${panel} right-0 w-72 origin-top-right`}>
                <div className="flex items-center gap-3 px-2.5 py-2.5">
                  <div className="w-9 h-9 shrink-0 rounded-full border border-white/15 bg-white/[0.04] flex items-center justify-center font-mono text-sm text-slate-200">
                    {initial}
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-100 truncate">{user?.email}</p>
                    <p className="font-mono text-[10px] uppercase tracking-hud text-brand-400 flex items-center gap-1.5">
                      <span className="w-1.5 h-1.5 rounded-[1px] bg-brand-400" />
                      Session active
                    </p>
                  </div>
                </div>
                <div className="mt-1 pt-1 border-t border-white/[0.06]">
                  <button role="menuitem" onClick={() => go('settings')} className="w-full rounded-lg px-2.5 py-2 text-left text-sm text-slate-300 hover:bg-white/[0.04] hover:text-white">
                    Settings & 2FA
                  </button>
                  <button
                    role="menuitem"
                    onClick={() => {
                      profile.setOpen(false);
                      onLock();
                    }}
                    className="w-full flex items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm text-slate-300 hover:bg-white/[0.04] hover:text-white"
                  >
                    <Lock className="w-4 h-4" /> Lock vault
                  </button>
                  <button
                    role="menuitem"
                    onClick={() => logout()}
                    className="w-full flex items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm text-rose-400 hover:bg-rose-500/[0.08]"
                  >
                    <LogOut className="w-4 h-4" /> Sign out
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
        </div>
      </nav>
    </header>
  );
};
