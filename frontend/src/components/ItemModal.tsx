import React, { useState, useEffect, Suspense, lazy } from 'react';
import { useVaultStore } from '../store/vault.store.js';
import type { DecryptedItem, VaultItemType } from '../store/vault.store.js';
import { PasswordGenerator } from './PasswordGenerator.js';
import { useApprovalStore, isProtectedLogin } from '../store/approval.store.js';
import { X, Eye, EyeOff, Sparkles, Loader2, Smartphone, Upload, Paperclip } from 'lucide-react';
import { uploadFile, getFilesInfo, type FilesInfo } from '../utils/fileTransfer.js';
import { formatBytes } from '../utils/fileCrypto.js';
import { motion, AnimatePresence } from 'framer-motion';
import type { CardField } from './three/cardFaces.js';
import type { LockField } from './three/Lock3D.js';
import type { NoteField } from './three/Note3D.js';
import type { FileField } from './three/File3D.js';

// three.js is loaded only when a 3D preview is actually shown
const Card3D = lazy(() => import('./three/Card3D.js'));
const Lock3D = lazy(() => import('./three/Lock3D.js'));
const Note3D = lazy(() => import('./three/Note3D.js'));
const File3D = lazy(() => import('./three/File3D.js'));

interface ItemModalProps {
  isOpen: boolean;
  onClose: () => void;
  editItem: DecryptedItem | null;
  defaultType?: VaultItemType;
  /** Screen rectangle the dialog grows out of (e.g. the tile that was clicked). */
  origin?: DOMRect | null;
}

// Two columns (model left, fields right) from this width up
const WIDE_QUERY = '(min-width: 768px)';
const useWide = () => {
  const [wide, setWide] = useState(() => typeof window !== 'undefined' && window.matchMedia(WIDE_QUERY).matches);
  useEffect(() => {
    const mq = window.matchMedia(WIDE_QUERY);
    const on = () => setWide(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return wide;
};

export const ItemModal: React.FC<ItemModalProps> = ({
  isOpen,
  onClose,
  editItem,
  defaultType = 'LOGIN',
  origin = null,
}) => {
  const wide = useWide();
  const { createItem, updateItem } = useVaultStore();
  const approverDevice = useApprovalStore(state => state.device);

  const [type, setType] = useState<VaultItemType>(defaultType);
  const [name, setName] = useState('');
  const [favorite, setFavorite] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Login Specific
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [url, setUrl] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showGenerator, setShowGenerator] = useState(false);
  // Phone approval: the password is sealed so only the approver device can open it
  const [protect, setProtect] = useState(false);
  const wasProtected = isProtectedLogin(editItem);

  // Card Specific
  const [cardholder, setCardholder] = useState('');
  const [cardNumber, setCardNumber] = useState('');
  const [expiration, setExpiration] = useState('');
  const [cvc, setCvc] = useState('');
  // Which card field is being typed in, so the 3D card can follow along
  const [cardFocus, setCardFocus] = useState<CardField | null>(null);
  const focusCard = (f: CardField) => ({
    onFocus: () => setCardFocus(f),
    onBlur: () => setCardFocus(cur => (cur === f ? null : cur)),
  });
  // Same for the login padlock
  const [lockFocus, setLockFocus] = useState<LockField | null>(null);
  const focusLock = (f: LockField) => ({
    onFocus: () => setLockFocus(f),
    onBlur: () => setLockFocus(cur => (cur === f ? null : cur)),
  });
  // And the secure note's paper sheet
  const [noteFocus, setNoteFocus] = useState<NoteField | null>(null);
  const focusNote = (f: NoteField) => ({
    onFocus: () => setNoteFocus(f),
    onBlur: () => setNoteFocus(cur => (cur === f ? null : cur)),
  });
  // And the file folder: naming it, or hovering/dragging over the drop zone
  const [fileFocus, setFileFocus] = useState<FileField | null>(null);
  const focusFile = (f: FileField) => ({
    onFocus: () => setFileFocus(f),
    onBlur: () => setFileFocus(cur => (cur === f ? null : cur)),
  });
  const leaveDropZone = (e: React.MouseEvent | React.DragEvent) => {
    // Ignore moves onto the zone's own children
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setFileFocus(cur => (cur === 'file' ? null : cur));
  };

  // File Specific (the file is encrypted in the browser before upload)
  const [file, setFile] = useState<File | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [filesInfo, setFilesInfo] = useState<FilesInfo | null>(null);

  // Common Notes
  const [notes, setNotes] = useState('');

  useEffect(() => {
    if (isOpen && type === 'FILE' && !filesInfo) getFilesInfo().then(setFilesInfo).catch(() => undefined);
  }, [isOpen, type, filesInfo]);

  useEffect(() => {
    if (isOpen) {
      if (editItem) {
        setType(editItem.type);
        setName(editItem.name);
        setFavorite(editItem.favorite);
        setNotes(editItem.data.notes || '');

        if (editItem.type === 'LOGIN') {
          setUsername(editItem.data.username || '');
          setPassword(editItem.data.password || '');
          setUrl(editItem.data.url || '');
          setProtect(isProtectedLogin(editItem));
        } else if (editItem.type === 'CARD') {
          setCardholder(editItem.data.cardholder || '');
          setCardNumber(editItem.data.number || '');
          setExpiration(editItem.data.expiration || '');
          setCvc(editItem.data.cvc || '');
        }
      } else {
        // Reset fields for new item
        setType(defaultType);
        setName('');
        setFavorite(false);
        setNotes('');
        setUsername('');
        setPassword('');
        setUrl('');
        setProtect(false);
        setCardholder('');
        setCardNumber('');
        setExpiration('');
        setCvc('');
      }
      setError(null);
      setShowPassword(false);
      setShowGenerator(false);
      setFile(null);
      setProgress(null);
    }
  }, [isOpen, editItem, defaultType]);

  const pickFile = (picked: File | null) => {
    setError(null);
    if (picked && filesInfo && picked.size > filesInfo.maxBytes) {
      setError(`This file is ${formatBytes(picked.size)}. The limit is ${formatBytes(filesInfo.maxBytes)}.`);
      return;
    }
    setFile(picked);
    if (picked && !name.trim()) setName(picked.name.replace(/\.[^.]+$/, '') || picked.name);
  };

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Item name is required');
      return;
    }

    setIsLoading(true);
    setError(null);

    let data: any = { notes };
    // Built per item ID, because a sealed password is bound to the item it belongs to
    let buildData: ((id: string) => Promise<any>) | null = null;
    if (type === 'LOGIN') {
      if (protect) {
        if (!password && !wasProtected) {
          setError('Enter a password to protect with your phone.');
          setIsLoading(false);
          return;
        }
        const keepSealed = !password && wasProtected;
        buildData = async id => ({
          ...data,
          username,
          url,
          password: '',
          protected: keepSealed ? editItem!.data.protected : await useApprovalStore.getState().seal(password, id),
        });
      } else {
        let plain = password;
        if (!plain && wasProtected) {
          // Turning protection off needs the real password back, from the phone
          try {
            plain = await useApprovalStore.getState().reveal(editItem!);
          } catch (err: any) {
            setError(err?.message || 'Your phone did not approve.');
            setIsLoading(false);
            return;
          }
        }
        data = { ...data, username, password: plain, url };
      }
    } else if (type === 'CARD') {
      data = { ...data, cardholder, number: cardNumber, expiration, cvc };
    } else if (type === 'FILE') {
      if (editItem) {
        // The file itself can't be swapped; only its name and notes change
        data = { ...editItem.data, notes };
      } else {
        if (!file) {
          setError('Choose a file to upload.');
          setIsLoading(false);
          return;
        }
        const chosen = file;
        setProgress(0);
        buildData = async id => ({ ...(await uploadFile(id, chosen, setProgress)), notes });
      }
    }

    let success = false;
    try {
      if (editItem) {
        success = await updateItem(editItem.id, name, buildData ? await buildData(editItem.id) : data, favorite);
      } else {
        success = await createItem(type, name, buildData ?? data, favorite);
      }
    } catch (err: any) {
      setError(err?.response?.data?.error || err?.message || 'Failed to save the item.');
      setIsLoading(false);
      setProgress(null);
      return;
    }
    setProgress(null);

    setIsLoading(false);
    if (success) {
      onClose();
    } else {
      // Show the real reason (e.g. integrity check failed, server rejected the data)
      setError(useVaultStore.getState().error || 'Failed to save vault item. Please check your data.');
    }
  };

  // The live 3D model for the chosen type, shown beside the fields
  const modelH = wide ? 400 : 190;
  const preview =
    type === 'LOGIN' ? (
      <Lock3D height={modelH} title={name} url={url} username={username} password={password} open={showPassword} focus={lockFocus} />
    ) : type === 'CARD' ? (
      <Card3D
        height={modelH}
        title={name}
        cardholder={cardholder}
        number={cardNumber}
        expiration={expiration}
        cvc={cvc}
        revealNumber
        revealCvc={false}
        showBack={cardFocus === 'cvc'}
        focus={cardFocus}
      />
    ) : type === 'NOTE' ? (
      <Note3D height={modelH} title={name} body={notes} focus={noteFocus} />
    ) : (
      <File3D
        height={modelH}
        title={name}
        fileName={editItem ? editItem.data.fileName || '' : file?.name || ''}
        size={editItem ? editItem.data.size || 0 : file?.size || 0}
        mimeType={editItem ? editItem.data.mimeType || '' : file?.type || ''}
        sha256={editItem ? editItem.data.sha256 || '' : ''}
        focus={fileFocus}
      />
    );

  // Grow out of the clicked tile (and shrink back into it on close)
  const from = origin
    ? {
        x: origin.left + origin.width / 2 - window.innerWidth / 2,
        y: origin.top + origin.height / 2 - window.innerHeight / 2,
        scale: Math.min(0.9, Math.max(0.2, origin.width / Math.min(window.innerWidth, 1024))),
      }
    : { x: 0, y: wide ? 0 : 40, scale: 0.95 };

  return (
    <motion.div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/80 backdrop-blur-sm"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.2 }}
    >
      <motion.div
        initial={{ opacity: 0, ...from }}
        animate={{ opacity: 1, x: 0, y: 0, scale: 1 }}
        exit={{ opacity: 0, ...from }}
        transition={{ type: 'spring', stiffness: 260, damping: 28 }}
        className="w-full max-w-lg md:max-w-5xl glass-card !rounded-b-none sm:!rounded-xl flex flex-col max-h-[92dvh] sm:max-h-[90vh] overflow-hidden"
      >
        {/* Header */}
        <div className="p-5 border-b border-white/5 flex justify-between items-center bg-slate-950/20">
          <h3 className="text-lg font-bold text-slate-100">
            {editItem ? `Edit ${editItem.name}` : `New ${{ LOGIN: 'login', CARD: 'card', NOTE: 'secure note', FILE: 'file' }[type]}`}
          </h3>
          <button
            onClick={onClose}
            className="p-1.5 hover:bg-white/5 rounded-lg text-slate-400 hover:text-slate-200 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 min-h-0 flex flex-col md:flex-row">
        {/* Live 3D model: left column on wide screens, a strip on top on phones */}
        <div className="shrink-0 md:w-[44%] flex flex-col justify-center border-b md:border-b-0 md:border-r border-white/5 bg-slate-950/30 md:px-4">
          <Suspense fallback={<div style={{ height: modelH }} />}>{preview}</Suspense>
          <p className="hidden md:block text-center text-[11px] text-slate-500 pb-5 -mt-1">
            Live preview · encrypted on this device before it is saved
          </p>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="flex-1 min-w-0 overflow-y-auto p-4 sm:p-6 space-y-5 pb-[max(1rem,env(safe-area-inset-bottom))]">
          {error && (
            <div className="bg-rose-500/10 border border-rose-500/20 text-rose-400 text-sm rounded-xl py-3 px-4">
              {error}
            </div>
          )}

          {/* Type Selector (Only for new items) */}
          {!editItem && (
            <div className="space-y-2">
              <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                Item Type
              </label>
              <div className="grid grid-cols-4 gap-2 bg-slate-950/60 p-1 border border-white/5 rounded-xl">
                {(['LOGIN', 'CARD', 'NOTE', 'FILE'] as VaultItemType[]).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => {
                      setType(t);
                      setError(null);
                    }}
                    className={`py-2 rounded-lg text-xs font-semibold uppercase tracking-wider transition-all ${
                      type === t
                        ? 'bg-white/[0.08] text-white'
                        : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'
                    }`}
                  >
                    {t.toLowerCase()}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Common Item Name */}
          <div>
            <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-2">
              Item Name
            </label>
            <input
              type="text"
              placeholder={type === 'LOGIN' ? 'e.g. Google Account, GitHub' : type === 'CARD' ? 'e.g. Chase Sapphire' : type === 'FILE' ? 'e.g. Passport scan' : 'e.g. Server Credentials'}
              className="glass-input text-sm"
              value={name}
              onChange={(e) => setName(e.target.value)}
              {...(type === 'CARD' ? focusCard('title') : type === 'LOGIN' ? focusLock('site') : type === 'NOTE' ? focusNote('title') : type === 'FILE' ? focusFile('title') : {})}
              required
              disabled={isLoading}
            />
          </div>

          {/* LOGIN fields */}
          {type === 'LOGIN' && (
            <div className="space-y-4">
              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-2">
                  Username or Email
                </label>
                <input
                  type="text"
                  placeholder="name@example.com"
                  className="glass-input text-sm"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  {...focusLock('username')}
                  disabled={isLoading}
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-2">
                  Password
                </label>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      placeholder={wasProtected ? 'Protected by your phone. Leave blank to keep it.' : '••••••••••••'}
                      className="glass-input pr-10 text-sm font-mono tracking-wider"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      {...focusLock('password')}
                      disabled={isLoading}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-3 top-3 text-slate-500 hover:text-slate-300"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowGenerator(!showGenerator)}
                    className={`px-3 border rounded-xl flex items-center justify-center gap-1.5 transition-all text-xs font-semibold ${
                      showGenerator
                        ? 'bg-brand-500 border-brand-500 text-white'
                        : 'border-white/5 bg-slate-900/50 text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    <Sparkles className="w-4 h-4" />
                    <span>Generate</span>
                  </button>
                </div>
              </div>

              {/* Generator Accordion */}
              <AnimatePresence>
                {showGenerator && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    className="overflow-hidden border border-white/5 bg-slate-950/40 rounded-xl p-4"
                  >
                    <PasswordGenerator
                      inlineMode={true}
                      onUsePassword={(p) => {
                        setPassword(p);
                        setShowGenerator(false);
                        setShowPassword(true);
                      }}
                    />
                  </motion.div>
                )}
              </AnimatePresence>

              {(approverDevice || wasProtected) && (
                <label className="flex items-start gap-3 bg-slate-950/40 border border-white/5 rounded-xl p-3 cursor-pointer">
                  <input
                    type="checkbox"
                    className="mt-0.5 accent-brand-500"
                    checked={protect}
                    onChange={e => setProtect(e.target.checked)}
                    disabled={isLoading || (!approverDevice && !protect)}
                  />
                  <span className="text-xs text-slate-400 leading-relaxed">
                    <span className="flex items-center gap-1.5 text-sm font-semibold text-slate-200">
                      <Smartphone className="w-4 h-4 text-brand-400" /> Require phone approval
                    </span>
                    The password can only be shown, copied or filled after you approve it on
                    {approverDevice ? ` ${approverDevice.name}` : ' your phone'}.
                  </span>
                </label>
              )}

              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-2">
                  Website URL
                </label>
                <input
                  type="text"
                  placeholder="https://example.com"
                  className="glass-input text-sm"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  {...focusLock('site')}
                  disabled={isLoading}
                />
              </div>
            </div>
          )}

          {/* CARD fields */}
          {type === 'CARD' && (
            <div className="space-y-4">
              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-2">
                  Cardholder Name
                </label>
                <input
                  type="text"
                  placeholder="John Doe"
                  className="glass-input text-sm"
                  value={cardholder}
                  onChange={(e) => setCardholder(e.target.value)}
                  {...focusCard('holder')}
                  disabled={isLoading}
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-2">
                  Card Number
                </label>
                <input
                  type="text"
                  maxLength={19}
                  placeholder="4111 2222 3333 4444"
                  className="glass-input text-sm font-mono tracking-wider"
                  value={cardNumber}
                  onChange={(e) => setCardNumber(e.target.value.replace(/\D/g, '').replace(/(\d{4})/g, '$1 ').trim())}
                  {...focusCard('number')}
                  disabled={isLoading}
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-2">
                    Expiration Date
                  </label>
                  <input
                    type="text"
                    maxLength={5}
                    placeholder="MM/YY"
                    className="glass-input text-sm font-mono text-center"
                    value={expiration}
                    onChange={(e) => {
                      let val = e.target.value.replace(/\D/g, '');
                      if (val.length > 2) {
                        val = val.substring(0, 2) + '/' + val.substring(2, 4);
                      }
                      setExpiration(val);
                    }}
                    {...focusCard('expiry')}
                    disabled={isLoading}
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-2">
                    Security Code (CVC)
                  </label>
                  <input
                    type="password"
                    maxLength={4}
                    placeholder="123"
                    className="glass-input text-sm font-mono text-center"
                    value={cvc}
                    onChange={(e) => setCvc(e.target.value.replace(/\D/g, ''))}
                    {...focusCard('cvc')}
                    disabled={isLoading}
                  />
                </div>
              </div>
            </div>
          )}

          {/* FILE: encrypted in this browser, then uploaded */}
          {type === 'FILE' && (
            <div className="space-y-2">
              <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">File</label>
              {editItem ? (
                <div className="flex items-center gap-3 bg-slate-950/40 border border-white/5 rounded-xl p-3 text-sm">
                  <Paperclip className="w-4 h-4 text-sky-400 shrink-0" />
                  <span className="truncate text-slate-200">{editItem.data.fileName}</span>
                  <span className="ml-auto text-xs text-slate-500 shrink-0">{formatBytes(editItem.data.size || 0)}</span>
                </div>
              ) : (
                <label
                  className="flex flex-col items-center justify-center gap-2 border border-dashed border-white/15 hover:border-brand-500/50 rounded-xl p-6 cursor-pointer text-center transition-colors"
                  onDragOver={e => e.preventDefault()}
                  onDragEnter={() => setFileFocus('file')}
                  onDragLeave={leaveDropZone}
                  onMouseEnter={() => setFileFocus('file')}
                  onMouseLeave={leaveDropZone}
                  onDrop={e => {
                    e.preventDefault();
                    setFileFocus(null);
                    pickFile(e.dataTransfer.files?.[0] ?? null);
                  }}
                >
                  <Upload className="w-6 h-6 text-slate-400" />
                  {file ? (
                    <span className="text-sm text-slate-200 break-all">
                      {file.name} <span className="text-slate-500">({formatBytes(file.size)})</span>
                    </span>
                  ) : (
                    <span className="text-sm text-slate-400">Choose a file or drop it here</span>
                  )}
                  <span className="text-[11px] text-slate-500">
                    Encrypted on this device before upload
                    {filesInfo ? ` · up to ${formatBytes(filesInfo.maxBytes)} · ${formatBytes(Math.max(0, filesInfo.quotaBytes - filesInfo.usedBytes))} free` : ''}
                  </span>
                  <input
                    type="file"
                    className="sr-only"
                    data-testid="file-input"
                    onChange={e => pickFile(e.target.files?.[0] ?? null)}
                    {...focusFile('file')}
                    disabled={isLoading}
                  />
                </label>
              )}
              {progress !== null && (
                <div className="h-1.5 bg-slate-800 rounded-full overflow-hidden" aria-label="Upload progress">
                  <div className="h-full bg-brand-500 transition-all" style={{ width: `${Math.round(progress * 100)}%` }} />
                </div>
              )}
            </div>
          )}

          {/* Notes (Common to all, but displays larger for NOTE type) */}
          <div>
            <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-2">
              {type === 'NOTE' ? 'Secure Note Text' : 'Notes'}
            </label>
            <textarea
              rows={type === 'NOTE' ? 8 : 3}
              placeholder={type === 'NOTE' ? 'Type your secure encrypted note here...' : 'Add any extra details...'}
              className="w-full bg-slate-900/50 border border-white/5 rounded-xl p-3 text-slate-100 placeholder-slate-500 text-sm focus:outline-none focus:border-brand-500/50 focus:ring-1 focus:ring-brand-500/50 transition-all resize-none"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              {...(type === 'NOTE' ? focusNote('body') : {})}
              disabled={isLoading}
            />
          </div>

          {/* Favorite Toggle */}
          <div className="flex items-center justify-between bg-slate-950/40 p-4 border border-white/5 rounded-xl">
            <div className="space-y-0.5">
              <span className="text-sm font-semibold text-slate-200">Mark as Favorite</span>
              <p className="text-[10px] text-slate-500">Pins this item to the favorites filter list.</p>
            </div>
            <label className="relative inline-flex items-center cursor-pointer select-none">
              <input
                type="checkbox"
                checked={favorite}
                onChange={(e) => setFavorite(e.target.checked)}
                className="sr-only peer"
                disabled={isLoading}
              />
              <div className="w-11 h-6 bg-slate-800 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-slate-400 peer-checked:after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-brand-500"></div>
            </label>
          </div>
        </form>
        </div>

        {/* Footer Actions */}
        <div className="p-4 border-t border-white/5 flex justify-end gap-3 bg-slate-950/20">
          <button
            type="button"
            onClick={onClose}
            disabled={isLoading}
            className="glass-button-secondary py-2 px-4 text-xs font-semibold"
          >
            Cancel
          </button>
          <button
            onClick={handleSubmit}
            disabled={isLoading}
            className="glass-button-primary py-2 px-5 text-xs font-semibold flex items-center gap-1.5"
          >
            {isLoading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>
                  {progress !== null ? `Uploading ${Math.round(progress * 100)}%...` : 'Encrypting & Saving...'}
                </span>
              </>
            ) : (
              <span>Save Item</span>
            )}
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
};;
