import React, { useCallback, useEffect, useState } from 'react';
import { useAuthStore } from '../store/auth.store.js';
import { api } from '../utils/api.js';
import {
  rsaUnwrap,
  importAesKeyRaw,
  encryptData,
  decryptData,
  aad,
} from '../utils/crypto.js';
import { copySecret } from '../utils/clipboard.js';
import { FileKey, Plus, Loader2, Eye, EyeOff, Copy, Pencil, Trash2, X, Check } from 'lucide-react';

interface Membership {
  orgId: string;
  role: string;
  encryptedOrgKey: string;
  organization: { id: string; name: string };
}

interface SecretMeta {
  id: string;
  name: string; // ciphertext until decrypted
  createdById: string;
  updatedById: string;
  createdAt: string;
  updatedAt: string;
}

interface Props {
  org: Membership;
}

// Manage an organization's shared secrets (project .env files). The org key is
// unwrapped once with the member's private key; names and bodies are encrypted
// and decrypted here, so the server only ever sees ciphertext.
export const EnvSecretsPanel: React.FC<Props> = ({ org }) => {
  const { privateKey } = useAuthStore();
  const canWrite = org.role === 'OWNER' || org.role === 'ADMIN';

  const [orgKey, setOrgKey] = useState<CryptoKey | null>(null);
  const [secrets, setSecrets] = useState<SecretMeta[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Reveal state: secretId -> decrypted body (null while fetching)
  const [revealed, setRevealed] = useState<Record<string, string>>({});
  const [revealing, setRevealing] = useState<string | null>(null);

  // Editor (create / edit) state
  const [editing, setEditing] = useState<{ id: string | null } | null>(null);
  const [draftName, setDraftName] = useState('');
  const [draftBody, setDraftBody] = useState('');
  const [saving, setSaving] = useState(false);

  // Unwrap the org key with the member's private key
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!privateKey) return;
      try {
        const raw = await rsaUnwrap(org.encryptedOrgKey, privateKey);
        const key = await importAesKeyRaw(raw);
        raw.fill(0);
        if (!cancelled) setOrgKey(key);
      } catch (e) {
        console.error('Org key unwrap failed:', e);
        if (!cancelled) setError('Could not open this team vault key.');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [org.encryptedOrgKey, privateKey]);

  const loadSecrets = useCallback(async () => {
    if (!orgKey) return;
    try {
      setLoading(true);
      const res = await api.get(`/enterprise/org/${org.orgId}/secrets`);
      const list: SecretMeta[] = res.data.secrets;
      setSecrets(list);
      const decrypted: Record<string, string> = {};
      await Promise.all(
        list.map(async s => {
          try {
            decrypted[s.id] = await decryptData(s.name, orgKey, aad.orgSecret(org.orgId, s.id, 'name'));
          } catch {
            decrypted[s.id] = '(unreadable)';
          }
        })
      );
      setNames(decrypted);
    } catch (e: any) {
      setError(e.response?.data?.error || 'Failed to load shared secrets.');
    } finally {
      setLoading(false);
    }
  }, [orgKey, org.orgId]);

  useEffect(() => {
    void loadSecrets();
  }, [loadSecrets]);

  const toggleReveal = async (id: string) => {
    if (revealed[id] !== undefined) {
      setRevealed(prev => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      return;
    }
    if (!orgKey) return;
    try {
      setRevealing(id);
      const res = await api.get(`/enterprise/org/${org.orgId}/secrets/${id}`);
      const body = await decryptData(res.data.secret.encryptedData, orgKey, aad.orgSecret(org.orgId, id, 'data'));
      setRevealed(prev => ({ ...prev, [id]: body }));
    } catch (e: any) {
      alert(e.response?.data?.error || 'Could not open this secret.');
    } finally {
      setRevealing(null);
    }
  };

  const openEditor = async (id: string | null) => {
    setDraftName('');
    setDraftBody('');
    if (id && orgKey) {
      try {
        const res = await api.get(`/enterprise/org/${org.orgId}/secrets/${id}`);
        setDraftName(await decryptData(res.data.secret.name, orgKey, aad.orgSecret(org.orgId, id, 'name')));
        setDraftBody(await decryptData(res.data.secret.encryptedData, orgKey, aad.orgSecret(org.orgId, id, 'data')));
      } catch {
        alert('Could not open this secret for editing.');
        return;
      }
    }
    setEditing({ id });
  };

  const saveDraft = async () => {
    if (!orgKey || !editing) return;
    if (!draftName.trim()) {
      alert('Give the secret a name (e.g. "backend/.env").');
      return;
    }
    try {
      setSaving(true);
      const id = editing.id ?? window.crypto.randomUUID();
      const encName = await encryptData(draftName.trim(), orgKey, aad.orgSecret(org.orgId, id, 'name'));
      const encBody = await encryptData(draftBody, orgKey, aad.orgSecret(org.orgId, id, 'data'));

      if (editing.id) {
        await api.put(`/enterprise/org/${org.orgId}/secrets/${id}`, { name: encName, encryptedData: encBody });
      } else {
        await api.post(`/enterprise/org/${org.orgId}/secrets`, { id, name: encName, encryptedData: encBody });
      }
      setEditing(null);
      setRevealed(prev => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      await loadSecrets();
    } catch (e: any) {
      alert(e.response?.data?.error || 'Could not save the secret.');
    } finally {
      setSaving(false);
    }
  };

  const remove = async (id: string) => {
    if (!confirm('Delete this shared secret for the whole team? This cannot be undone.')) return;
    try {
      await api.delete(`/enterprise/org/${org.orgId}/secrets/${id}`);
      await loadSecrets();
    } catch (e: any) {
      alert(e.response?.data?.error || 'Could not delete the secret.');
    }
  };

  if (!privateKey) {
    return <p className="text-xs text-amber-400/80">Unlock your vault to open shared secrets.</p>;
  }

  return (
    <div className="mt-4 border-t border-white/5 pt-4">
      <div className="flex items-center justify-between mb-3">
        <h5 className="text-sm font-semibold text-slate-300 flex items-center gap-2">
          <FileKey className="w-4 h-4 text-brand-400" />
          <span>Shared .env Secrets</span>
        </h5>
        {canWrite && (
          <button
            onClick={() => openEditor(null)}
            className="flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-md bg-brand-500/15 border border-brand-500/40 text-brand-200 hover:bg-brand-500/25 transition-all"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add .env</span>
          </button>
        )}
      </div>

      {error && <p className="text-xs text-rose-400 mb-2">{error}</p>}

      {loading || !orgKey ? (
        <div className="flex items-center gap-2 text-slate-500 text-xs py-3">
          <Loader2 className="w-4 h-4 animate-spin" /> Opening team vault…
        </div>
      ) : secrets.length === 0 ? (
        <p className="text-xs text-slate-500 italic">
          No shared secrets yet.{canWrite ? ' Add a project .env to share it end-to-end.' : ' An Owner or Admin can add one.'}
        </p>
      ) : (
        <div className="space-y-2">
          {secrets.map(s => (
            <div key={s.id} className="rounded-lg border border-white/5 bg-slate-950/40 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-mono text-slate-200 truncate">{names[s.id] ?? '…'}</span>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    onClick={() => toggleReveal(s.id)}
                    title={revealed[s.id] !== undefined ? 'Hide' : 'Reveal'}
                    className="p-1.5 rounded-md hover:bg-white/5 text-slate-400 hover:text-slate-200"
                  >
                    {revealing === s.id ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : revealed[s.id] !== undefined ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                  {revealed[s.id] !== undefined && (
                    <button
                      onClick={() => copySecret(revealed[s.id])}
                      title="Copy (clears clipboard after 30s)"
                      className="p-1.5 rounded-md hover:bg-white/5 text-slate-400 hover:text-slate-200"
                    >
                      <Copy className="w-4 h-4" />
                    </button>
                  )}
                  {canWrite && (
                    <>
                      <button
                        onClick={() => openEditor(s.id)}
                        title="Edit"
                        className="p-1.5 rounded-md hover:bg-white/5 text-slate-400 hover:text-slate-200"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => remove(s.id)}
                        title="Delete"
                        className="p-1.5 rounded-md hover:bg-white/5 text-slate-400 hover:text-rose-400"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </>
                  )}
                </div>
              </div>
              {revealed[s.id] !== undefined && (
                <pre className="mt-2 max-h-56 overflow-auto rounded-md bg-black/50 border border-white/5 p-3 text-xs font-mono text-emerald-200/90 whitespace-pre-wrap break-all">
                  {revealed[s.id] || '(empty)'}
                </pre>
              )}
            </div>
          ))}
        </div>
      )}

      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" onClick={() => !saving && setEditing(null)}>
          <div className="w-full max-w-lg rounded-2xl border border-white/10 bg-slate-900 p-6" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <h4 className="text-lg font-bold text-slate-100">{editing.id ? 'Edit' : 'Add'} shared .env</h4>
              <button onClick={() => !saving && setEditing(null)} className="p-1 text-slate-400 hover:text-slate-200">
                <X className="w-5 h-5" />
              </button>
            </div>
            <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider block mb-1.5">Name</label>
            <input
              value={draftName}
              onChange={e => setDraftName(e.target.value)}
              placeholder="backend/.env"
              className="w-full bg-slate-950 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-slate-200 font-mono focus:outline-none focus:border-brand-500/50 mb-4"
            />
            <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider block mb-1.5">
              Contents (paste your .env)
            </label>
            <textarea
              value={draftBody}
              onChange={e => setDraftBody(e.target.value)}
              spellCheck={false}
              rows={10}
              placeholder={'DATABASE_URL=postgres://…\nJWT_SECRET=…'}
              className="w-full bg-slate-950 border border-white/10 rounded-xl px-4 py-3 text-xs text-slate-200 font-mono focus:outline-none focus:border-brand-500/50 resize-y"
            />
            <p className="text-[11px] text-slate-500 mt-2">
              Encrypted in your browser with the team key before it is sent. The server never sees it in the clear.
            </p>
            <div className="flex justify-end gap-2 mt-4">
              <button onClick={() => setEditing(null)} disabled={saving} className="px-4 py-2 rounded-md text-sm text-slate-300 hover:bg-white/5 disabled:opacity-50">
                Cancel
              </button>
              <button
                onClick={saveDraft}
                disabled={saving}
                className="flex items-center gap-2 px-4 py-2 rounded-md text-sm bg-brand-500/20 border border-brand-500/50 text-white hover:bg-brand-500/30 disabled:opacity-50"
              >
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                <span>Save</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
