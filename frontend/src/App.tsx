import { useEffect, useState, useRef, Suspense, lazy } from 'react';
import { useAuthStore } from './store/auth.store.js';
import { useVaultStore } from './store/vault.store.js';
import type { DecryptedItem, VaultItemType } from './store/vault.store.js';
import { Login } from './components/Login.js';
import { Register } from './components/Register.js';
import { LockScreen } from './components/LockScreen.js';
import { Landing } from './components/landing/Landing.js';
import { Logo } from './components/Logo.js';
import { TopNav, type AppTab } from './components/TopNav.js';
import { CreateGallery } from './components/CreateGallery.js';
import { VaultList } from './components/VaultList.js';
import { DetailView } from './components/DetailView.js';
import { ItemModal } from './components/ItemModal.js';
import { ApprovalWatcher, ApprovalAskDialog } from './components/PhoneApproval.js';
import { useApprovalStore } from './store/approval.store.js';
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts.js';
import { Loader2 } from 'lucide-react';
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

const TOOL_TABS: AppTab[] = ['security', 'settings', 'sharing', 'emergency', 'logs', 'admin'];

// Which list page shows each item type
const TYPE_TAB: Record<VaultItemType, AppTab> = { LOGIN: 'login', CARD: 'card', NOTE: 'note', FILE: 'file' };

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
    isRestoring,
    initAuth,
    lock,
  } = useAuthStore();

  const { fetchItems, fetchTrash, clearVault } = useVaultStore();
  const vaultItems = useVaultStore(state => state.items);
  const typeCounts: Record<VaultItemType, number> = { LOGIN: 0, CARD: 0, NOTE: 0, FILE: 0 };
  for (const it of vaultItems) typeCounts[it.type] += 1;

  const [authView, setAuthView] = useState<'landing' | 'login' | 'register'>('landing');
  const [activeTab, setActiveTab] = useState<AppTab>('home');
  const [selectedItem, setSelectedItem] = useState<DecryptedItem | null>(null);
  
  // Modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [modalEditItem, setModalEditItem] = useState<DecryptedItem | null>(null);
  const [modalDefaultType, setModalDefaultType] = useState<VaultItemType>('LOGIN');
  // Where the add dialog grows from (the clicked tile or button)
  const [modalOrigin, setModalOrigin] = useState<DOMRect | null>(null);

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
    setModalOrigin(null);
    setModalEditItem(item);
    setModalDefaultType(item.type);
    setIsModalOpen(true);
  };

  // Newest item when the add dialog opened, to spot the one just created
  const newestBeforeAdd = useRef<string | null>(null);

  const handleAddItem = (type: VaultItemType, origin: DOMRect | null = null) => {
    newestBeforeAdd.current = useVaultStore.getState().items[0]?.id ?? null;
    setModalOrigin(origin);
    setModalEditItem(null);
    setModalDefaultType(type);
    setIsModalOpen(true);
  };

  // While the saved session is checked at start-up. Sign-in and sign-up keep
  // their own forms on screen while they work.
  if (isRestoring && !isAuthenticated) {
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
    <div className="flex flex-col h-[100dvh] md:h-screen overflow-hidden text-slate-100 font-sans">
      <TopNav
        activeTab={activeTab}
        setActiveTab={(tab) => {
          setActiveTab(tab);
          setSelectedItem(null);
        }}
        onLock={lock}
      />

      <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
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

              {activeTab === 'home' && (
                <CreateGallery
                  counts={typeCounts}
                  onCreate={handleAddItem}
                  onView={type => {
                    // Wide screens show the list and details side by side: open the first one right away
                    const first = window.matchMedia('(min-width: 768px)').matches ? vaultItems.find(i => i.type === type) : undefined;
                    setSelectedItem(first ?? null);
                    setActiveTab(TYPE_TAB[type]);
                  }}
                />
              )}

              {!isToolTab && activeTab !== 'home' && (
                // List and details in one framed panel, as wide as the navbar pill
                <div className="flex-1 min-w-0 flex page-x pt-2 pb-3 md:pb-6">
                <div className="flex-1 min-w-0 flex overflow-hidden md:rounded-2xl md:border md:border-white/[0.06] bg-[#0B0C0B]/60">
                  <VaultList
                    activeTab={activeTab}
                    selectedItemId={selectedItem?.id || null}
                    onSelectItem={(item) => setSelectedItem(item)}
                  />

                  <DetailView
                    item={selectedItem}
                    onEdit={handleEditItem}
                    onClose={() => setSelectedItem(null)}
                  />
                </div>
                </div>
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
                // Show it in its type's list, unless the current list already shows it
                if (activeTab !== 'all' && activeTab !== TYPE_TAB[newest.type]) setActiveTab(TYPE_TAB[newest.type]);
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
            origin={modalOrigin}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

export default App;
