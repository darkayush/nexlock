import { useEffect, useState, useRef, Suspense, lazy } from 'react';
import { useAuthStore } from './store/auth.store.js';
import { useVaultStore } from './store/vault.store.js';
import type { DecryptedItem, VaultItemType } from './store/vault.store.js';
import { Login } from './components/Login.js';
import { Register } from './components/Register.js';
import { LockScreen } from './components/LockScreen.js';
import { Landing } from './components/landing/Landing.js';
import { Logo } from './components/Logo.js';
import { Sidebar } from './components/Sidebar.js';
import type { SidebarTab } from './components/Sidebar.js';
import { VaultList } from './components/VaultList.js';
import { DetailView } from './components/DetailView.js';
import { ItemModal } from './components/ItemModal.js';
import { ApprovalWatcher, ApprovalAskDialog } from './components/PhoneApproval.js';
import { useApprovalStore } from './store/approval.store.js';
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts.js';
import { Loader2, Menu, Plus } from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';

// The tool tabs are loaded only when first opened. This keeps the first
// download small: Settings brings in QR codes and passkeys, the others are
// rarely used on most visits.
const SecurityDashboard = lazy(() => import('./components/SecurityDashboard.js').then(m => ({ default: m.SecurityDashboard })));
const SettingsView = lazy(() => import('./components/SettingsView.js').then(m => ({ default: m.SettingsView })));
const SharingView = lazy(() => import('./components/SharingView.js').then(m => ({ default: m.SharingView })));
const EmergencyView = lazy(() => import('./components/EmergencyView.js').then(m => ({ default: m.EmergencyView })));
const AuditLogsView = lazy(() => import('./components/AuditLogsView.js').then(m => ({ default: m.AuditLogsView })));
const AdminConsole = lazy(() => import('./components/AdminConsole.js').then(m => ({ default: m.AdminConsole })));

const TOOL_TABS: SidebarTab[] = ['security', 'settings', 'sharing', 'emergency', 'logs', 'admin'];

// Shown in the phone top bar, where the sidebar is hidden
const TAB_TITLES: Record<SidebarTab, string> = {
  all: 'All Items',
  login: 'Logins',
  card: 'Cards',
  note: 'Secure Notes',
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

const ViewLoading = () => (
  <div className="flex-1 flex items-center justify-center gap-2 hud-label">
    <Loader2 className="w-3.5 h-3.5 animate-spin text-brand-400" />
    <span>Loading</span>
  </div>
);

function App() {
  const {
    isAuthenticated,
    isLocked,
    isLoading: authLoading,
    initAuth,
    lock,
  } = useAuthStore();

  const { fetchItems, fetchTrash, clearVault } = useVaultStore();

  const [authView, setAuthView] = useState<'landing' | 'login' | 'register'>('landing');
  const [activeTab, setActiveTab] = useState<SidebarTab>('all');
  const [selectedItem, setSelectedItem] = useState<DecryptedItem | null>(null);
  // Phones: the sidebar is a drawer that slides in from the left
  const [navOpen, setNavOpen] = useState(false);
  
  // Modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [modalEditItem, setModalEditItem] = useState<DecryptedItem | null>(null);
  const [modalDefaultType, setModalDefaultType] = useState<VaultItemType>('LOGIN');

  // Auto-lock timer (15 minutes of inactivity)
  const AUTO_LOCK_TIMEOUT = 15 * 60 * 1000;
  const timerRef = useRef<any>(null);

  // Register Global Hotkeys
  useKeyboardShortcuts([
    { key: 'l', meta: true, callback: () => { if (isAuthenticated && !isLocked) lock(); } },
    { key: 'n', meta: true, callback: () => { if (isAuthenticated && !isLocked) handleAddItem('LOGIN'); } },
  ]);

  useEffect(() => {
    initAuth();
  }, []);

  // After logging out, show the login form, not whichever auth page was open before
  const wasAuthenticated = useRef(false);
  useEffect(() => {
    if (wasAuthenticated.current && !isAuthenticated) setAuthView('login');
    wasAuthenticated.current = isAuthenticated;
  }, [isAuthenticated]);

  // Escape closes the phone drawer
  useEffect(() => {
    if (!navOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setNavOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [navOpen]);

  // Fetch items when vault is unlocked
  useEffect(() => {
    if (isAuthenticated && !isLocked) {
      fetchItems();
      fetchTrash();
      useApprovalStore.getState().load().catch(() => undefined);
      // Setup activity listeners for auto-lock
      resetLockTimer();
      window.addEventListener('mousemove', resetLockTimer);
      window.addEventListener('keydown', resetLockTimer);
      window.addEventListener('click', resetLockTimer);
      window.addEventListener('scroll', resetLockTimer);
    } else {
      clearVault();
      useApprovalStore.getState().reset();
      setSelectedItem(null);
      clearLockTimer();
      window.removeEventListener('mousemove', resetLockTimer);
      window.removeEventListener('keydown', resetLockTimer);
      window.removeEventListener('click', resetLockTimer);
      window.removeEventListener('scroll', resetLockTimer);
    }

    return () => {
      clearLockTimer();
      window.removeEventListener('mousemove', resetLockTimer);
      window.removeEventListener('keydown', resetLockTimer);
      window.removeEventListener('click', resetLockTimer);
      window.removeEventListener('scroll', resetLockTimer);
    };
  }, [isAuthenticated, isLocked]);

  const resetLockTimer = () => {
    clearLockTimer();
    timerRef.current = setTimeout(() => {
      lock();
    }, AUTO_LOCK_TIMEOUT);
  };

  const clearLockTimer = () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
    }
  };

  const handleEditItem = (item: DecryptedItem) => {
    setModalEditItem(item);
    setModalDefaultType(item.type);
    setIsModalOpen(true);
  };

  // Newest item when the add dialog opened, to spot the one just created
  const newestBeforeAdd = useRef<string | null>(null);

  const handleAddItem = (type: VaultItemType) => {
    newestBeforeAdd.current = useVaultStore.getState().items[0]?.id ?? null;
    setModalEditItem(null);
    setModalDefaultType(type);
    setIsModalOpen(true);
  };

  // If loading the initial session from cookie
  if (authLoading && !isAuthenticated) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-5">
        <Logo size="lg" />
        <div className="flex items-center gap-2 hud-label">
          <Loader2 className="w-3.5 h-3.5 animate-spin text-brand-400" />
          <span>Restoring session</span>
        </div>
      </div>
    );
  }

  // Auth Screens
  if (!isAuthenticated) {
    return (
      <AnimatePresence mode="wait">
        {authView === 'landing' && (
          <Landing key="landing" onLogin={() => setAuthView('login')} onRegister={() => setAuthView('register')} />
        )}
        {authView === 'register' && (
          <Register key="register" onToggleLogin={() => setAuthView('login')} onBack={() => setAuthView('landing')} />
        )}
        {authView === 'login' && (
          <Login key="login" onToggleRegister={() => setAuthView('register')} onBack={() => setAuthView('landing')} />
        )}
      </AnimatePresence>
    );
  }

  // Locked Screen
  if (isLocked) {
    return <LockScreen />;
  }

  const isToolTab = TOOL_TABS.includes(activeTab);

  // Logged-in Dashboard
  return (
    <div className="flex h-[100dvh] md:h-screen overflow-hidden text-slate-100 font-sans">
      <Sidebar
        activeTab={activeTab}
        setActiveTab={(tab) => {
          setActiveTab(tab);
          setSelectedItem(null);
          setNavOpen(false);
        }}
        onLock={lock}
        open={navOpen}
        onClose={() => setNavOpen(false)}
      />

      <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
        {/* Phone top bar: opens the sidebar drawer. Hidden from tablet width up. */}
        <header className="md:hidden h-14 shrink-0 flex items-center gap-2 px-2 pt-[env(safe-area-inset-top)] border-b border-white/[0.06] bg-[#0B0C0B]/95 backdrop-blur">
          <button
            onClick={() => setNavOpen(true)}
            className="p-2.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/5"
            aria-label="Open menu"
            aria-expanded={navOpen}
          >
            <Menu className="w-5 h-5" />
          </button>
          <h1 className="flex-1 min-w-0 truncate text-[15px] font-semibold text-slate-100">{TAB_TITLES[activeTab]}</h1>
          {!isToolTab && activeTab !== 'trash' && (
            <button
              onClick={() => handleAddItem(activeTab === 'card' ? 'CARD' : activeTab === 'note' ? 'NOTE' : activeTab === 'file' ? 'FILE' : 'LOGIN')}
              className="p-2.5 rounded-lg text-brand-400 hover:bg-brand-400/10"
              aria-label="Add item"
            >
              <Plus className="w-5 h-5" />
            </button>
          )}
        </header>

        <main className="flex-1 min-h-0 flex overflow-hidden">
          <AnimatePresence mode="wait">
            <motion.div
              key={activeTab}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.15, ease: 'easeInOut' }}
              className="flex-1 min-w-0 flex overflow-hidden"
            >
              <Suspense fallback={<ViewLoading />}>
                {activeTab === 'security' && <SecurityDashboard />}
                {activeTab === 'settings' && <SettingsView />}
                {activeTab === 'sharing' && <SharingView />}
                {activeTab === 'emergency' && <EmergencyView />}
                {activeTab === 'logs' && <AuditLogsView />}
                {activeTab === 'admin' && <AdminConsole />}
              </Suspense>

              {!isToolTab && (
                <>
                  <VaultList
                    activeTab={activeTab}
                    selectedItemId={selectedItem?.id || null}
                    onSelectItem={(item) => setSelectedItem(item)}
                    onAddItem={handleAddItem}
                  />

                  <DetailView
                    item={selectedItem}
                    onEdit={handleEditItem}
                    onClose={() => setSelectedItem(null)}
                  />
                </>
              )}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>

      {/* Edit/Add Overlay Modal */}
      <ApprovalWatcher />
      <ApprovalAskDialog />

      <AnimatePresence>
        {isModalOpen && (
          <ItemModal
            isOpen={isModalOpen}
            onClose={() => {
              const wasEditing = !!modalEditItem;
              setIsModalOpen(false);
              setModalEditItem(null);
              // A new item was saved (it is added to the top of the list): open it
              const newest = useVaultStore.getState().items[0];
              if (!wasEditing && newest && newest.id !== newestBeforeAdd.current) {
                setSelectedItem(newest);
                // Switch to "All items" unless the current list already shows this type
                if (activeTab !== 'all' && activeTab !== newest.type.toLowerCase()) setActiveTab('all');
                return;
              }
              // Refresh details if we were editing it
              if (selectedItem) {
                const refreshed = useVaultStore.getState().items.find(i => i.id === selectedItem.id);
                setSelectedItem(refreshed || null);
              }
            }}
            editItem={modalEditItem}
            defaultType={modalDefaultType}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

export default App;
