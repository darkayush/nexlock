import React from 'react';
import { useAuthStore } from '../store/auth.store.js';
import { Logo } from './Logo.js';
import {
  FolderLock,
  KeyRound,
  FileText,
  CreditCard,
  Star,
  Trash2,
  Lock,
  LogOut,
  Settings,
  ShieldAlert,
  Users,
  LifeBuoy,
  Activity,
  Building,
  X,
  Paperclip,
} from 'lucide-react';

export type SidebarTab =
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

interface SidebarProps {
  activeTab: SidebarTab;
  setActiveTab: (tab: SidebarTab) => void;
  onLock: () => void;
  /** Phones only: whether the slide-in drawer is showing */
  open?: boolean;
  onClose?: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({ activeTab, setActiveTab, onLock, open = false, onClose }) => {
  const { user, logout } = useAuthStore();

  const navItems = [
    { id: 'all' as SidebarTab, label: 'All Items', icon: FolderLock },
    { id: 'login' as SidebarTab, label: 'Logins', icon: KeyRound },
    { id: 'card' as SidebarTab, label: 'Cards', icon: CreditCard },
    { id: 'note' as SidebarTab, label: 'Secure Notes', icon: FileText },
    { id: 'file' as SidebarTab, label: 'Files', icon: Paperclip },
  ];

  const secondaryItems = [
    { id: 'favorites' as SidebarTab, label: 'Favorites', icon: Star},
    { id: 'trash' as SidebarTab, label: 'Trash', icon: Trash2 },
  ];

  const toolsItems = [
    { id: 'security' as SidebarTab, label: 'Security Auditor', icon: ShieldAlert},
    { id: 'settings' as SidebarTab, label: 'Settings & 2FA', icon: Settings },
  ];

  const enterpriseItems = [
    { id: 'sharing' as SidebarTab, label: 'Team Sharing', icon: Users},
    { id: 'emergency' as SidebarTab, label: 'Emergency Access', icon: LifeBuoy},
    { id: 'logs' as SidebarTab, label: 'Activity Logs', icon: Activity},
    { id: 'admin' as SidebarTab, label: 'Admin Console', icon: Building},
  ];

  return (
    <>
    {/* Phones: dim the page behind the open drawer; tapping it closes the drawer */}
    <div
      onClick={onClose}
      aria-hidden="true"
      className={`md:hidden fixed inset-0 z-40 bg-black/60 backdrop-blur-[2px] transition-opacity duration-200 ${
        open ? 'opacity-100' : 'opacity-0 pointer-events-none'
      }`}
    />
    <aside
      className={`fixed inset-y-0 left-0 z-50 w-[min(18rem,85vw)] md:static md:z-auto md:w-60 md:translate-x-0 border-r border-white/[0.06] bg-[#0B0C0B] flex flex-col h-[100dvh] md:h-screen shrink-0 select-none transition-transform duration-200 ease-out ${
        open ? 'translate-x-0 shadow-2xl shadow-black/60' : '-translate-x-full'
      }`}
    >
      {/* Top logo */}
      <div className="h-14 px-5 border-b border-white/[0.06] flex items-center justify-between gap-2.5">
        <Logo size="sm" />
        <button
          onClick={onClose}
          className="md:hidden -mr-2 p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/5"
          aria-label="Close menu"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Nav groups */}
      <div className="flex-1 overflow-y-auto px-3 py-5 space-y-6">
        <div>
          <span className="hud-label text-slate-500 px-3 block mb-2">
            Vaults
          </span>
          <nav className="space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setActiveTab(item.id)}
                  className={`relative w-full flex items-center gap-3 px-3 py-2.5 md:py-1.5 rounded-md text-sm md:text-[13px] transition-colors ${
                    isActive
                      ? 'bg-white/[0.06] text-white before:absolute before:left-0 before:top-1.5 before:bottom-1.5 before:w-[2px] before:rounded-full before:bg-brand-400'
                      : 'text-slate-400 hover:text-slate-100 hover:bg-white/[0.03]'
                  }`}
                >
                  <Icon className={`w-4 h-4 ${isActive ? 'text-brand-400' : ''}`} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div>
          <span className="hud-label text-slate-500 px-3 block mb-2">
            Filters
          </span>
          <nav className="space-y-1">
            {secondaryItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setActiveTab(item.id)}
                  className={`relative w-full flex items-center gap-3 px-3 py-2.5 md:py-1.5 rounded-md text-sm md:text-[13px] transition-colors ${
                    isActive
                      ? 'bg-white/[0.06] text-white before:absolute before:left-0 before:top-1.5 before:bottom-1.5 before:w-[2px] before:rounded-full before:bg-brand-400'
                      : 'text-slate-400 hover:text-slate-100 hover:bg-white/[0.03]'
                  }`}
                >
                  <Icon className={`w-4 h-4 ${isActive ? 'text-brand-400' : ''}`} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div>
          <span className="hud-label text-slate-500 px-3 block mb-2">
            Tools
          </span>
          <nav className="space-y-1">
            {toolsItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setActiveTab(item.id)}
                  className={`relative w-full flex items-center gap-3 px-3 py-2.5 md:py-1.5 rounded-md text-sm md:text-[13px] transition-colors ${
                    isActive
                      ? 'bg-white/[0.06] text-white before:absolute before:left-0 before:top-1.5 before:bottom-1.5 before:w-[2px] before:rounded-full before:bg-brand-400'
                      : 'text-slate-400 hover:text-slate-100 hover:bg-white/[0.03]'
                  }`}
                >
                  <Icon className={`w-4 h-4 ${isActive ? 'text-brand-400' : ''}`} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div>
          <span className="hud-label text-slate-500 px-3 block mb-2">
            Enterprise
          </span>
          <nav className="space-y-1">
            {enterpriseItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setActiveTab(item.id)}
                  className={`relative w-full flex items-center gap-3 px-3 py-2.5 md:py-1.5 rounded-md text-sm md:text-[13px] transition-colors ${
                    isActive
                      ? 'bg-white/[0.06] text-white before:absolute before:left-0 before:top-1.5 before:bottom-1.5 before:w-[2px] before:rounded-full before:bg-brand-400'
                      : 'text-slate-400 hover:text-slate-100 hover:bg-white/[0.03]'
                  }`}
                >
                  <Icon className={`w-4 h-4 ${isActive ? 'text-brand-400' : ''}`} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>
      </div>

      {/* User profile / Lock footer */}
      <div className="p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] border-t border-white/[0.06] space-y-3">
        <div className="flex items-center gap-3 px-2 py-1">
          <div className="w-8 h-8 rounded-md border border-white/10 bg-white/[0.04] flex items-center justify-center font-mono text-slate-200 text-sm">
            {user?.email[0].toUpperCase()}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-slate-300 truncate">{user?.email}</p>
            <p className="font-mono text-[10px] uppercase tracking-hud text-brand-400 flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-[1px] bg-brand-400"></span>
              Session active
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            onClick={onLock}
            className="flex items-center justify-center gap-1.5 py-2 px-3 text-xs border border-white/[0.08] text-slate-400 hover:text-slate-100 rounded-md hover:bg-white/[0.04] transition-colors"
            title="Lock Vault"
          >
            <Lock className="w-3.5 h-3.5" />
            <span>Lock</span>
          </button>
          <button
            onClick={() => logout()}
            className="flex items-center justify-center gap-1.5 py-2 px-3 text-xs border border-white/[0.08] text-slate-400 hover:text-rose-400 rounded-md hover:bg-rose-500/[0.06] hover:border-rose-500/20 transition-all"
            title="Sign Out"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Logout</span>
          </button>
        </div>
      </div>
    </aside>
    </>
  );
};
