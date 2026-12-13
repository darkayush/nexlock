import React, { useState, useEffect, Suspense, lazy } from 'react';
import { copySecret } from '../utils/clipboard.js';
import { useVaultStore } from '../store/vault.store.js';
import type { DecryptedItem } from '../store/vault.store.js';
import { useApprovalStore, isProtectedLogin } from '../store/approval.store.js';
import { FileDetails } from './FileDetails.js';
import {
  Star,
  Copy,
  Check,
  Eye,
  EyeOff,
  Edit2,
  Trash2,
  CornerUpLeft,
  ExternalLink,
  Calendar,
  Lock,
  Globe,
  CreditCard,
  FileText,
  Clock,
  ArrowLeft,
  Smartphone,
  Loader2,
  Paperclip,
} from 'lucide-react';

// three.js is loaded only when an item is opened
const Card3D = lazy(() => import('./three/Card3D.js'));
const Lock3D = lazy(() => import('./three/Lock3D.js'));
const Note3D = lazy(() => import('./three/Note3D.js'));
const File3D = lazy(() => import('./three/File3D.js'));

interface DetailViewProps {
  item: DecryptedItem | null;
  onEdit: (item: DecryptedItem) => void;
  onClose: () => void;
}

export const DetailView: React.FC<DetailViewProps> = ({ item, onEdit, onClose }) => {
  const { toggleFavorite, moveToTrash, restoreFromTrash, deletePermanently } = useVaultStore();

  const [showPassword, setShowPassword] = useState(false);
  const [showCardNumber, setShowCardNumber] = useState(false);
  const [showCvc, setShowCvc] = useState(false);

  const [copiedField, setCopiedField] = useState<string | null>(null);

  // Phone-protected logins: the password is only here after the phone approves
  const isProtected = isProtectedLogin(item);
  const [revealed, setRevealed] = useState<string | null>(null);
  const [revealing, setRevealing] = useState(false);
  const [revealError, setRevealError] = useState<string | null>(null);

  // Reset show states when item changes
  useEffect(() => {
    setShowPassword(false);
    setShowCardNumber(false);
    setShowCvc(false);
    setCopiedField(null);
    setRevealed(null);
    setRevealError(null);
    setRevealing(false);
  }, [item]);

  // An approved password is forgotten again after a minute
  useEffect(() => {
    if (revealed === null) return;
    const timer = setTimeout(() => {
      setRevealed(null);
      setShowPassword(false);
    }, 60_000);
    return () => clearTimeout(timer);
  }, [revealed]);

  const getPassword = async (): Promise<string | null> => {
    if (!item) return null;
    if (!isProtected) return item.data.password || '';
    if (revealed !== null) return revealed;
    setRevealing(true);
    setRevealError(null);
    try {
      const password = await useApprovalStore.getState().reveal(item);
      setRevealed(password);
      return password;
    } catch (err: any) {
      setRevealError(err?.message || 'Your phone did not approve.');
      return null;
    } finally {
      setRevealing(false);
    }
  };

  const togglePassword = async () => {
    if (showPassword) return setShowPassword(false);
    if ((await getPassword()) !== null) setShowPassword(true);
  };

  const copyPassword = async () => {
    const password = await getPassword();
    if (password) handleCopy(password, 'password');
  };

  const shownPassword = isProtected ? revealed ?? '' : item?.data.password || '';

  if (!item) {
    return (
      <div className="hidden md:flex flex-1 flex-col items-center justify-center p-8 text-center text-slate-500 bg-slate-900/10">
        <Lock className="w-12 h-12 mb-4 text-slate-600 stroke-[1.5]" />
        <h3 className="text-lg font-medium text-slate-400">No Item Selected</h3>
        <p className="text-sm text-slate-500 max-w-xs mt-1">
          Select an item from the list to view its details or edit them.
        </p>
      </div>
    );
  }

  const handleCopy = (text: string, fieldName: string) => {
    copySecret(text).catch(err => console.error('Copy failed:', err));
    setCopiedField(fieldName);
    setTimeout(() => {
      setCopiedField(null);
    }, 1500);
  };

  const getCardTypeIcon = (num: string) => {
    if (num.startsWith('4')) return 'Visa';
    if (num.startsWith('5')) return 'Mastercard';
    if (num.startsWith('3')) return 'Amex';
    return 'Card';
  };

  return (
    <div className="flex-1 min-w-0 flex flex-col h-full bg-slate-900/20 overflow-y-auto">
      {/* Header Panel */}
      <div className="px-4 py-3 md:p-6 border-b border-white/5 flex items-center justify-between gap-2 sticky top-0 bg-slate-950/80 backdrop-blur-md z-10">
        <div className="flex items-center gap-2 md:gap-3 min-w-0">
          {/* Phones show the list or the item, never both: this goes back to the list */}
          <button
            onClick={onClose}
            className="md:hidden -ml-1 p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/5"
            aria-label="Back to list"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="hidden sm:flex w-12 h-12 shrink-0 rounded-xl bg-slate-800/50 border border-white/5 flex items-center justify-center text-slate-300">
            {item.type === 'LOGIN' && <Globe className="w-6 h-6 text-brand-400" />}
            {item.type === 'CARD' && <CreditCard className="w-6 h-6 text-slate-300" />}
            {item.type === 'NOTE' && <FileText className="w-6 h-6 text-emerald-400" />}
            {item.type === 'FILE' && <Paperclip className="w-6 h-6 text-sky-400" />}
          </div>
          <div className="min-w-0">
            <h2 className="text-lg md:text-xl font-bold text-slate-100 truncate">{item.name}</h2>
            <p className="text-xs text-slate-400 capitalize">{item.type.toLowerCase()}</p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 md:gap-2 shrink-0">
          {!item.isTrash && (
            <>
              <button
                onClick={() => toggleFavorite(item.id)}
                className={`p-2.5 rounded-xl border border-white/5 bg-slate-900/60 hover:bg-slate-800 transition-colors ${
                  item.favorite ? 'text-amber-400' : 'text-slate-500 hover:text-slate-300'
                }`}
                title="Favorite"
              >
                <Star className="w-4 h-4 fill-current" />
              </button>
              <button
                onClick={() => onEdit(item)}
                className="p-2.5 rounded-xl border border-white/5 bg-slate-900/60 hover:bg-slate-800 text-slate-400 hover:text-slate-200 transition-colors"
                title="Edit Item"
              >
                <Edit2 className="w-4 h-4" />
              </button>
            </>
          )}

          {item.isTrash ? (
            <>
              <button
                onClick={() => {
                  restoreFromTrash(item.id);
                  onClose();
                }}
                className="p-2.5 rounded-xl border border-emerald-500/20 bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500 hover:text-white transition-all flex items-center gap-1.5 text-xs font-semibold"
              >
                <CornerUpLeft className="w-4 h-4" />
                <span className="hidden sm:inline">Restore</span>
              </button>
              <button
                onClick={() => {
                  if (confirm('Are you sure you want to permanently delete this item? This action is irreversible.')) {
                    deletePermanently(item.id);
                    onClose();
                  }
                }}
                className="p-2.5 rounded-xl border border-rose-500/20 bg-rose-500/10 text-rose-400 hover:bg-rose-500 hover:text-white transition-all flex items-center gap-1.5 text-xs font-semibold"
              >
                <Trash2 className="w-4 h-4" />
                <span className="hidden sm:inline">Delete</span>
              </button>
            </>
          ) : (
            <button
              onClick={() => {
                moveToTrash(item.id);
                onClose();
              }}
              className="p-2.5 rounded-xl border border-white/5 bg-slate-900/60 hover:bg-rose-950/20 hover:border-rose-900/30 text-slate-400 hover:text-rose-400 transition-all"
              title="Move to Trash"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Content Pane */}
      <div className="p-4 md:p-6 space-y-6 flex-1">
        {/* LOGIN Fields */}
        {item.type === 'LOGIN' && (
          <div className="space-y-4">
            {/* 3D padlock: glows with password strength, opens while the password is shown */}
            <Suspense fallback={<div className="h-[260px]" />}>
              <Lock3D
                key={item.id}
                title={item.name}
                url={item.data.url || ''}
                username={item.data.username || ''}
                password={shownPassword}
                open={showPassword}
              />
            </Suspense>
            <div className="bg-slate-950/40 border border-white/5 rounded-2xl p-4 space-y-4">
              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
                  Username
                </label>
                <div className="flex gap-2 items-center">
                  <input
                    type="text"
                    readOnly
                    value={item.data.username || ''}
                    className="w-full bg-slate-900/30 border border-transparent rounded-lg px-3 py-2 text-slate-200 text-sm focus:outline-none"
                  />
                  {item.data.username && (
                    <button
                      onClick={() => handleCopy(item.data.username, 'username')}
                      className="p-2 hover:bg-white/5 rounded-lg text-slate-400 hover:text-slate-200 transition-colors"
                    >
                      {copiedField === 'username' ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                    </button>
                  )}
                </div>
              </div>

              <div className="border-t border-white/5 pt-4">
                <label className="flex items-center gap-2 text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
                  Password
                  {isProtected && (
                    <span className="inline-flex items-center gap-1 normal-case tracking-normal font-semibold text-brand-400">
                      <Smartphone className="w-3 h-3" /> Needs phone approval
                    </span>
                  )}
                </label>
                <div className="flex gap-2 items-center">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    readOnly
                    value={isProtected && revealed === null ? 'protected-password' : shownPassword}
                    className="w-full bg-slate-900/30 border border-transparent rounded-lg px-3 py-2 text-slate-200 text-sm font-mono tracking-wider focus:outline-none"
                  />
                  <button
                    onClick={togglePassword}
                    disabled={revealing}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="p-2 hover:bg-white/5 rounded-lg text-slate-400 hover:text-slate-200 transition-colors"
                  >
                    {revealing ? <Loader2 className="w-4 h-4 animate-spin" /> : showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                  {(isProtected || item.data.password) && (
                    <button
                      onClick={copyPassword}
                      disabled={revealing}
                      aria-label="Copy password"
                      className="p-2 hover:bg-white/5 rounded-lg text-slate-400 hover:text-slate-200 transition-colors"
                    >
                      {copiedField === 'password' ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                    </button>
                  )}
                </div>
                {revealError && <p className="mt-2 text-xs text-rose-400">{revealError}</p>}
              </div>
            </div>

            {item.data.url && (
              <div className="bg-slate-950/40 border border-white/5 rounded-2xl p-4">
                <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
                  Website URL
                </label>
                <div className="flex gap-2 items-center justify-between">
                  <span className="text-slate-300 text-sm truncate pr-4">{item.data.url}</span>
                  <div className="flex gap-1.5 shrink-0">
                    <a
                      href={item.data.url.startsWith('http') ? item.data.url : `https://${item.data.url}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="p-2 hover:bg-white/5 rounded-lg text-brand-400 hover:text-brand-300 transition-colors"
                    >
                      <ExternalLink className="w-4 h-4" />
                    </a>
                    <button
                      onClick={() => handleCopy(item.data.url, 'url')}
                      className="p-2 hover:bg-white/5 rounded-lg text-slate-400 hover:text-slate-200 transition-colors"
                    >
                      {copiedField === 'url' ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* CARD Fields */}
        {item.type === 'CARD' && (
          <div className="space-y-4">
            {/* 3D card: number and CVC follow the reveal toggles below; showing the CVC flips it over */}
            <Suspense fallback={<div className="h-[260px]" />}>
              <Card3D
                key={item.id}
                title={item.name}
                cardholder={item.data.cardholder || ''}
                number={item.data.number || ''}
                expiration={item.data.expiration || ''}
                cvc={item.data.cvc || ''}
                revealNumber={showCardNumber}
                revealCvc={showCvc}
                showBack={showCvc}
              />
            </Suspense>
            <div className="bg-slate-950/40 border border-white/5 rounded-2xl p-4 space-y-4">
              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
                  Cardholder Name
                </label>
                <div className="flex gap-2 items-center">
                  <input
                    type="text"
                    readOnly
                    value={item.data.cardholder || ''}
                    className="w-full bg-slate-900/30 border border-transparent rounded-lg px-3 py-2 text-slate-200 text-sm focus:outline-none"
                  />
                  {item.data.cardholder && (
                    <button
                      onClick={() => handleCopy(item.data.cardholder, 'cardholder')}
                      className="p-2 hover:bg-white/5 rounded-lg text-slate-400 hover:text-slate-200 transition-colors"
                    >
                      {copiedField === 'cardholder' ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                    </button>
                  )}
                </div>
              </div>

              <div className="border-t border-white/5 pt-4">
                <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
                  Card Number ({getCardTypeIcon(item.data.number || '')})
                </label>
                <div className="flex gap-2 items-center">
                  <input
                    type={showCardNumber ? 'text' : 'password'}
                    readOnly
                    value={item.data.number ? item.data.number.replace(/(\d{4})/g, '$1 ').trim() : ''}
                    className="w-full bg-slate-900/30 border border-transparent rounded-lg px-3 py-2 text-slate-200 text-sm font-mono tracking-wider focus:outline-none"
                  />
                  <button
                    onClick={() => setShowCardNumber(!showCardNumber)}
                    className="p-2 hover:bg-white/5 rounded-lg text-slate-400 hover:text-slate-200 transition-colors"
                  >
                    {showCardNumber ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                  {item.data.number && (
                    <button
                      onClick={() => handleCopy(item.data.number, 'number')}
                      className="p-2 hover:bg-white/5 rounded-lg text-slate-400 hover:text-slate-200 transition-colors"
                    >
                      {copiedField === 'number' ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4 border-t border-white/5 pt-4">
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
                    Expiration
                  </label>
                  <div className="flex gap-2 items-center">
                    <span className="text-slate-300 text-sm font-mono">{item.data.expiration || 'MM/YY'}</span>
                    {item.data.expiration && (
                      <button
                        onClick={() => handleCopy(item.data.expiration, 'expiration')}
                        className="p-1 hover:bg-white/5 rounded text-slate-500 hover:text-slate-300 transition-colors"
                      >
                        {copiedField === 'expiration' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                      </button>
                    )}
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
                    Security Code (CVC)
                  </label>
                  <div className="flex gap-2 items-center">
                    <input
                      type={showCvc ? 'text' : 'password'}
                      readOnly
                      value={item.data.cvc || ''}
                      className="w-16 bg-slate-900/30 border border-transparent rounded-lg px-2.5 py-1 text-slate-200 text-sm font-mono text-center focus:outline-none"
                    />
                    <button
                      onClick={() => setShowCvc(!showCvc)}
                      className="p-1.5 hover:bg-white/5 rounded-lg text-slate-500 hover:text-slate-300 transition-colors"
                    >
                      {showCvc ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                    {item.data.cvc && (
                      <button
                        onClick={() => handleCopy(item.data.cvc, 'cvc')}
                        className="p-1.5 hover:bg-white/5 rounded-lg text-slate-500 hover:text-slate-300 transition-colors"
                      >
                        {copiedField === 'cvc' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* 3D folder for encrypted files: shows name, size and fingerprint, never the contents */}
        {item.type === 'FILE' && (
          <Suspense fallback={<div className="h-[280px]" />}>
            <File3D
              key={item.id}
              title={item.name}
              fileName={item.data.fileName || ''}
              size={item.data.size || 0}
              mimeType={item.data.mimeType || ''}
              sha256={item.data.sha256 || ''}
            />
          </Suspense>
        )}

        {item.type === 'FILE' && <FileDetails item={item} />}

        {/* Notes (For logins/cards or standalone Secure Notes) */}
        {/* 3D paper stack for secure notes */}
        {item.type === 'NOTE' && (
          <Suspense fallback={<div className="h-[280px]" />}>
            <Note3D key={item.id} title={item.name} body={item.data.notes || ''} />
          </Suspense>
        )}

        {((item.type === 'NOTE') || (item.data.notes)) && (
          <div className="bg-slate-950/40 border border-white/5 rounded-2xl p-4">
            <div className="flex justify-between items-center mb-2">
              <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                {item.type === 'NOTE' ? 'Secure Note Content' : 'Item Notes'}
              </label>
              <button
                onClick={() => handleCopy(item.type === 'NOTE' ? item.data.notes : item.data.notes, 'notes')}
                className="p-1.5 hover:bg-white/5 rounded-lg text-slate-400 hover:text-slate-200 transition-colors"
              >
                {copiedField === 'notes' ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
              </button>
            </div>
            <p className="text-slate-300 text-sm whitespace-pre-wrap leading-relaxed font-sans bg-slate-900/10 p-2.5 rounded-xl border border-white/5 min-h-[120px]">
              {item.type === 'NOTE' ? item.data.notes : item.data.notes}
            </p>
          </div>
        )}

        {/* Date Timestamps */}
        <div className="border-t border-white/5 pt-4 grid grid-cols-2 gap-4 text-xs text-slate-500">
          <div className="flex items-center gap-1.5">
            <Calendar className="w-3.5 h-3.5 shrink-0" />
            <span>Created: {new Date(item.createdAt).toLocaleDateString()}</span>
          </div>
          <div className="flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 shrink-0" />
            <span>Updated: {new Date(item.updatedAt).toLocaleDateString()}</span>
          </div>
        </div>
      </div>
    </div>
  );
};
