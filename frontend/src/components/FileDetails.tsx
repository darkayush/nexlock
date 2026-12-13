import React, { useEffect, useState } from 'react';
import { Download, Eye, Loader2, Paperclip, ShieldCheck, ShieldAlert } from 'lucide-react';
import type { DecryptedItem } from '../store/vault.store.js';
import { downloadFile, saveBlob } from '../utils/fileTransfer.js';
import { FileIntegrityError, formatBytes } from '../utils/fileCrypto.js';

const PREVIEWABLE = /^image\/(png|jpe?g|gif|webp|avif|bmp)$/;

/** A FILE item: decrypt and download, or preview images, all in the browser. */
export const FileDetails: React.FC<{ item: DecryptedItem }> = ({ item }) => {
  const data = item.data;
  const [busy, setBusy] = useState<'download' | 'preview' | null>(null);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<{ text: string; integrity: boolean } | null>(null);
  const [verified, setVerified] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  // Forget the decrypted preview when leaving the item
  useEffect(() => {
    setError(null);
    setVerified(false);
    setPreviewUrl(null);
  }, [item.id]);
  useEffect(() => () => void (previewUrl && URL.revokeObjectURL(previewUrl)), [previewUrl]);

  const fetchPlain = async (mode: 'download' | 'preview') => {
    setBusy(mode);
    setProgress(0);
    setError(null);
    try {
      const blob = await downloadFile(item.id, data, setProgress);
      setVerified(true);
      return blob;
    } catch (err: any) {
      setError({
        text: err?.response?.data?.error || err?.message || 'Could not open this file.',
        integrity: err instanceof FileIntegrityError,
      });
      return null;
    } finally {
      setBusy(null);
    }
  };

  const handleDownload = async () => {
    const blob = await fetchPlain('download');
    if (blob) saveBlob(blob, data.fileName || item.name);
  };

  const handlePreview = async () => {
    const blob = await fetchPlain('preview');
    if (blob) setPreviewUrl(URL.createObjectURL(blob));
  };

  return (
    <div className="space-y-4">
      <div className="bg-slate-950/40 border border-white/5 rounded-2xl p-4 space-y-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-sky-500/10 border border-sky-500/20 flex items-center justify-center shrink-0">
            <Paperclip className="w-5 h-5 text-sky-400" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-slate-100 truncate">{data.fileName}</p>
            <p className="text-xs text-slate-500">
              {formatBytes(data.size || 0)} · {data.mimeType || 'unknown type'}
            </p>
          </div>
        </div>

        <div className="text-[11px] text-slate-500 space-y-1">
          <p>
            Fingerprint (SHA-256): <span className="font-mono text-slate-400">{String(data.sha256).slice(0, 16)}…</span>
          </p>
          <p>Encrypted on your device. The server only stores scrambled bytes and can't open this file.</p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            onClick={handleDownload}
            disabled={!!busy}
            className="glass-button-primary py-2 px-4 text-xs font-semibold flex items-center gap-1.5"
          >
            {busy === 'download' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
            {busy === 'download' ? `Decrypting ${Math.round(progress * 100)}%` : 'Download'}
          </button>
          {PREVIEWABLE.test(data.mimeType || '') && !previewUrl && (
            <button
              onClick={handlePreview}
              disabled={!!busy}
              className="glass-button-secondary py-2 px-4 text-xs font-semibold flex items-center gap-1.5"
            >
              {busy === 'preview' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Eye className="w-4 h-4" />}
              Preview
            </button>
          )}
        </div>

        {verified && !error && (
          <p className="text-xs text-emerald-400 flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4" /> Matches the fingerprint in your vault. Decrypted on this device.
          </p>
        )}
        {error && (
          <p className={`text-xs flex gap-1.5 ${error.integrity ? 'text-rose-400' : 'text-amber-300'}`}>
            <ShieldAlert className="w-4 h-4 shrink-0" /> {error.text}
          </p>
        )}
      </div>

      {previewUrl && (
        <div className="bg-slate-950/40 border border-white/5 rounded-2xl p-2">
          <img src={previewUrl} alt={data.fileName} className="max-h-[420px] w-full object-contain rounded-xl" />
        </div>
      )}
    </div>
  );
};
