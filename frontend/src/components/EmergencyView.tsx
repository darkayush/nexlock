import React, { useState, useEffect } from 'react';
import { api } from '../utils/api.js';
import { useAuthStore } from '../store/auth.store.js';
import { rsaWrap, rsaUnwrap } from '../utils/crypto.js';
import { Shield, Users, Clock, Play, Check, X, ShieldAlert, Loader2, Key } from 'lucide-react';

interface EmergencyNomination {
  id: string;
  grantorId: string;
  trusteeId: string;
  waitHours: number;
  status: string;
  requestedAt: string | null;
  grantor?: { email: string; id: string };
  trustee?: { email: string; id: string };
}

export const EmergencyView: React.FC = () => {
  const { privateKey } = useAuthStore();
  const [grantors, setGrantors] = useState<EmergencyNomination[]>([]);
  const [trustees, setTrustees] = useState<EmergencyNomination[]>([]);
  const [loading, setLoading] = useState(true);

  // Nomination form states
  const [trusteeEmail, setTrusteeEmail] = useState('');
  const [waitHours, setWaitHours] = useState(24);
  const [nominating, setNominating] = useState(false);

  // Recovery trigger states
  const [requestingId, setRequestingId] = useState<string | null>(null);
  const [retrievingId, setRetrievingId] = useState<string | null>(null);

  const fetchEmergencyData = async () => {
    try {
      setLoading(true);
      const [grantorsRes, trusteesRes] = await Promise.all([
        api.get('/enterprise/emergency/grantors'),
        api.get('/enterprise/emergency/trustees'),
      ]);
      setGrantors(grantorsRes.data);
      setTrustees(trusteesRes.data);
    } catch (e) {
      console.error('Failed to load emergency data:', e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchEmergencyData();
  }, []);

  const handleNominate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!trusteeEmail) return;

    try {
      setNominating(true);

      // 1. Fetch trustee's public RSA key to encrypt our SVK
      const trusteeKeyRes = await api.get(`/enterprise/users/${encodeURIComponent(trusteeEmail)}/public-key`);
      const trusteePublicKeyBase64 = trusteeKeyRes.data.publicKey;

      if (!trusteePublicKeyBase64) {
        throw new Error('Trustee has not initialized their secure sharing keys.');
      }

      // 2. Fetch our SVK from state (which is a CryptoKey)
      const svk = useAuthStore.getState().svk;
      if (!svk) {
        throw new Error('Symmetric Vault Key (SVK) missing from memory. Please unlock vault.');
      }

      // Wrap our SVK to the trustee's public RSA key
      const rawSvk = new Uint8Array(await window.crypto.subtle.exportKey('raw', svk));
      const encryptedSvkBase64 = await rsaWrap(rawSvk, trusteePublicKeyBase64);
      rawSvk.fill(0);

      // 3. Post nomination to server
      await api.post('/enterprise/emergency/nominate', {
        trusteeEmail,
        waitHours,
        encryptedSVK: encryptedSvkBase64,
      });

      setTrusteeEmail('');
      await fetchEmergencyData();
      alert('Trustee nominated successfully!');
    } catch (err: any) {
      console.error(err);
      alert(err.response?.data?.error || err.message || 'Nomination failed. Ensure the email is registered and has sharing keys enabled.');
    } finally {
      setNominating(false);
    }
  };

  const handleTriggerRequest = async (accessId: string) => {
    if (!confirm('Are you sure you want to trigger emergency access? The grantor will be notified and can reject this request within their wait-period.')) {
      return;
    }

    try {
      setRequestingId(accessId);
      await api.post(`/enterprise/emergency/request/${accessId}`);
      await fetchEmergencyData();
    } catch (e: any) {
      console.error(e);
      alert(e.response?.data?.error || 'Failed to trigger request.');
    } finally {
      setRequestingId(null);
    }
  };

  const handleAction = async (accessId: string, action: 'approve' | 'reject') => {
    try {
      await api.post(`/enterprise/emergency/${action}/${accessId}`);
      await fetchEmergencyData();
    } catch (e: any) {
      console.error(e);
      alert('Failed to update request.');
    }
  };

  const handleRetrieveSvk = async (nomination: EmergencyNomination) => {
    try {
      setRetrievingId(nomination.id);
      const res = await api.get(`/enterprise/emergency/retrieve/${nomination.id}`);
      const encryptedSVK = res.data.encryptedSVK;

      if (!encryptedSVK) {
        throw new Error('Encrypted SVK missing from response');
      }

      if (!privateKey) {
        throw new Error('Vault is locked. Unlock it to retrieve emergency access.');
      }

      // Unwrap the grantor's SVK with our private key to confirm it is usable.
      // Viewing the grantor's vault needs a trustee read endpoint, which does not exist yet,
      // so the key is wiped from memory straight away.
      const rawSvk = await rsaUnwrap(encryptedSVK, privateKey);
      const valid = rawSvk.length === 32;
      rawSvk.fill(0);
      if (!valid) throw new Error('Released key is malformed');

      alert('Emergency access released: the grantor\'s vault key was retrieved and verified with your private key.');
    } catch (e: any) {
      console.error(e);
      alert(e.response?.data?.error || e.message || 'Access release pending or revoked.');
    } finally {
      setRetrievingId(null);
    }
  };

  return (
    <div className="flex-1 min-w-0 flex flex-col h-full bg-slate-950/20 backdrop-blur-md page-x py-4 sm:py-6 md:py-8 overflow-y-auto">
      {/* Title */}
      <div className="mb-8">
        <h1 className="text-3xl font-bold tracking-tight text-white font-display">Emergency Access</h1>
        <p className="text-slate-400 text-sm mt-1">Nominate trusted contacts who can request access to your vault in an emergency.</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        {/* Left Column: Nominating form & nominees */}
        <div className="space-y-6">
          <div className="p-6 rounded-2xl border border-white/5 bg-slate-900/20 backdrop-blur-sm">
            <h3 className="text-lg font-bold text-slate-200 mb-2 flex items-center gap-2">
              <Shield className="w-5 h-5 text-brand-400" />
              <span>Nominate Trusted Trustee</span>
            </h3>
            <p className="text-xs text-slate-400 mb-4">
              Nominate a trustee who will be granted recovery rights if they trigger access and you do not reject it during the waiting period.
            </p>

            <form onSubmit={handleNominate} className="space-y-4">
              <div>
                <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider block mb-1.5">
                  Trustee Email Address
                </label>
                <input
                  type="email"
                  required
                  value={trusteeEmail}
                  onChange={(e) => setTrusteeEmail(e.target.value)}
                  placeholder="trusted-contact@example.com"
                  className="w-full bg-slate-950 border border-white/10 rounded-xl px-4 py-3 text-sm text-slate-200 focus:outline-none focus:border-brand-500/50"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider block mb-1.5">
                  Security Wait-Period (Hours)
                </label>
                <select
                  value={waitHours}
                  onChange={(e) => setWaitHours(Number(e.target.value))}
                  className="w-full bg-slate-950 border border-white/10 rounded-xl px-4 py-3 text-sm text-slate-200 focus:outline-none focus:border-brand-500/50"
                >
                  <option value={2}>2 Hours (Fast Recovery)</option>
                  <option value={24}>24 Hours (Standard)</option>
                  <option value={72}>72 Hours (High Security)</option>
                  <option value={168}>7 Days (Max Security)</option>
                </select>
              </div>

              <button
                type="submit"
                disabled={nominating}
                className="w-full flex items-center justify-center gap-2 py-3 px-4 bg-brand-500/15 border border-brand-500/50 hover:bg-brand-500/25 hover:shadow-glow-sm text-white font-medium rounded-md transition-all disabled:opacity-50"
              >
                {nominating ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldAlert className="w-4 h-4" />}
                <span>Authorize Trustee</span>
              </button>
            </form>
          </div>

          <div>
            <h3 className="text-lg font-bold text-slate-200 mb-4">Your Nominated Trustees</h3>
            {loading ? (
              <Loader2 className="w-6 h-6 animate-spin text-brand-500" />
            ) : trustees.length === 0 ? (
              <p className="text-slate-500 text-xs italic">You have not nominated any emergency trustees yet.</p>
            ) : (
              <div className="space-y-4">
                {trustees.map((t) => (
                  <div key={t.id} className="p-4 border border-white/5 bg-slate-900/10 rounded-xl flex items-center justify-between">
                    <div>
                      <p className="text-sm font-semibold text-slate-200">{t.trustee?.email}</p>
                      <p className="text-xs text-slate-500 mt-1 flex items-center gap-2">
                        <Clock className="w-3.5 h-3.5" />
                        <span>Wait: {t.waitHours}h</span>
                        <span className="w-1.5 h-1.5 rounded-full bg-white/10"></span>
                        <span className="capitalize">Status: {t.status}</span>
                      </p>
                    </div>

                    <div className="flex gap-2">
                      {t.status === 'REQUESTED' && (
                        <>
                          <button
                            onClick={() => handleAction(t.id, 'approve')}
                            className="p-1.5 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 hover:bg-emerald-500 hover:text-white transition-all"
                            title="Approve Early"
                          >
                            <Check className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => handleAction(t.id, 'reject')}
                            className="p-1.5 rounded-lg bg-rose-500/10 border border-rose-500/20 text-rose-400 hover:bg-rose-500 hover:text-white transition-all"
                            title="Reject/Revoke"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </>
                      )}
                      {t.status !== 'REQUESTED' && (
                        <button
                          onClick={() => handleAction(t.id, 'reject')}
                          className="px-3 py-1.5 bg-slate-900 border border-white/5 hover:border-rose-900/30 text-xs text-slate-400 hover:text-rose-400 rounded-lg transition-all"
                        >
                          Revoke
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right Column: People who nominated me */}
        <div className="space-y-6">
          <h3 className="text-lg font-bold text-slate-200">Vaults You Can Access</h3>
          {loading ? (
            <Loader2 className="w-6 h-6 animate-spin text-brand-500" />
          ) : grantors.length === 0 ? (
            <div className="p-8 border border-white/5 bg-slate-900/10 rounded-2xl text-center">
              <Users className="w-8 h-8 text-slate-600 mx-auto mb-3" />
              <p className="text-slate-400 text-sm font-semibold">No grantor vaults available</p>
              <p className="text-slate-500 text-xs mt-1">You haven't been nominated as a trustee by other users.</p>
            </div>
          ) : (
            <div className="space-y-4">
              {grantors.map((g) => (
                <div key={g.id} className="p-5 border border-white/5 bg-slate-900/10 rounded-2xl flex flex-col gap-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h4 className="font-semibold text-slate-200">{g.grantor?.email}</h4>
                      <p className="text-xs text-slate-500 mt-0.5">Emergency release timing: {g.waitHours} hours</p>
                    </div>
                    <span className={`px-2.5 py-1 text-[10px] font-bold rounded-lg border ${
                      g.status === 'APPROVED' ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20' :
                      g.status === 'REQUESTED' ? 'bg-amber-500/10 text-amber-400 border-amber-500/20' :
                      'bg-slate-500/10 text-slate-400 border-slate-500/20'
                    }`}>
                      {g.status}
                    </span>
                  </div>

                  <div className="flex gap-2">
                    {g.status === 'PENDING' && (
                      <button
                        onClick={() => handleTriggerRequest(g.id)}
                        disabled={requestingId === g.id}
                        className="w-full flex items-center justify-center gap-1.5 py-2 px-3 bg-brand-500/10 hover:bg-brand-500 border border-brand-500/20 hover:border-transparent text-xs text-brand-400 hover:text-white font-semibold rounded-lg transition-all"
                      >
                        {requestingId === g.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Play className="w-3.5 h-3.5" />
                        )}
                        <span>Request Access Release</span>
                      </button>
                    )}

                    {(g.status === 'APPROVED' || g.status === 'REQUESTED') && (
                      <button
                        onClick={() => handleRetrieveSvk(g)}
                        disabled={retrievingId === g.id}
                        className="w-full flex items-center justify-center gap-1.5 py-2 px-3 bg-emerald-500/10 hover:bg-emerald-500 border border-emerald-500/20 hover:border-transparent text-xs text-emerald-400 hover:text-white font-semibold rounded-lg transition-all"
                      >
                        {retrievingId === g.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Key className="w-3.5 h-3.5" />
                        )}
                        <span>{g.status === 'APPROVED' ? 'Decrypt & View Vault' : 'Check Release Status'}</span>
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
