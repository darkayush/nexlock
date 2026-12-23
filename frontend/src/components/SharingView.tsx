import React, { useState, useEffect } from 'react';
import { useAuthStore } from '../store/auth.store.js';
import { api } from '../utils/api.js';
import {
  arrayBufferToBase64,
  generateSharingKeyPair,
  encryptPrivateKey,
  decryptPrivateKey,
  rsaWrap,
  rsaUnwrap,
} from '../utils/crypto.js';
import { Users, Building, Sparkles, Loader2, Plus, Mail, ShieldAlert } from 'lucide-react';
import { EnvSecretsPanel } from './EnvSecretsPanel.js';

interface OrganizationMembership {
  id: string;
  orgId: string;
  role: string;
  encryptedOrgKey: string;
  organization: {
    id: string;
    name: string;
  };
}

export const SharingView: React.FC = () => {
  const { user, ek, privateKey, setSharingKeys } = useAuthStore();
  const [keyPairLoading, setKeyPairLoading] = useState(false);
  const [orgs, setOrgs] = useState<OrganizationMembership[]>([]);
  const [orgsLoading, setOrgsLoading] = useState(true);

  // Form states
  const [newOrgName, setNewOrgName] = useState('');
  const [creatingOrg, setCreatingOrg] = useState(false);

  const [inviteEmail, setInviteEmail] = useState('');
  const [selectedOrgId, setSelectedOrgId] = useState('');
  const [inviteRole, setInviteRole] = useState('MEMBER');
  const [inviting, setInviting] = useState(false);

  const [hasKeys, setHasKeys] = useState(!!user?.publicKey);

  const fetchOrgs = async () => {
    try {
      setOrgsLoading(true);
      const res = await api.get('/enterprise/org');
      setOrgs(res.data);
      if (res.data.length > 0) {
        setSelectedOrgId(res.data[0].orgId);
      }
    } catch (e) {
      console.error('Failed to fetch organizations:', e);
    } finally {
      setOrgsLoading(false);
    }
  };

  useEffect(() => {
    if (hasKeys) {
      fetchOrgs();
    }
  }, [hasKeys]);

  // Generate Asymmetric Keypair
  const handleGenerateKeys = async () => {
    try {
      setKeyPairLoading(true);
      if (!user || !ek) {
        throw new Error('Vault is locked. Unlock it to generate sharing keys.');
      }

      // 1. Generate RSA key pair for key exchange
      const keyPair = await generateSharingKeyPair();

      // 2. Export public key in SPKI format
      const exportedPubKey = await window.crypto.subtle.exportKey('spki', keyPair.publicKey);
      const publicKeyBase64 = arrayBufferToBase64(exportedPubKey);

      // 3. Encrypt the private key with EK, bound to this user (zero-knowledge storage)
      const privateKeyEnc = await encryptPrivateKey(keyPair.privateKey, ek, user.id);

      // 4. Send keys to server
      await api.post('/enterprise/user/keys', {
        publicKey: publicKeyBase64,
        privateKeyEnc,
      });

      // 5. Keep only a non-extractable copy of the private key in memory
      setSharingKeys(publicKeyBase64, privateKeyEnc, await decryptPrivateKey(privateKeyEnc, ek, user.id));
      setHasKeys(true);
    } catch (e: any) {
      console.error('Failed to generate keypair:', e);
      alert(e.response?.data?.error || e.message || 'Keypair generation failed');
    } finally {
      setKeyPairLoading(false);
    }
  };

  // Create Organization
  const handleCreateOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newOrgName) return;

    try {
      setCreatingOrg(true);

      const publicKeyBase64 = user?.publicKey;
      if (!publicKeyBase64) throw new Error('Public key missing');

      // Generate a random 256-bit symmetric key for the Organization Vault (Org Key)
      // and wrap it to our own public key
      const orgRawKey = window.crypto.getRandomValues(new Uint8Array(32));
      const encryptedOrgKey = await rsaWrap(orgRawKey, publicKeyBase64);
      orgRawKey.fill(0);

      await api.post('/enterprise/org', {
        name: newOrgName,
        encryptedOrgKey,
      });

      setNewOrgName('');
      await fetchOrgs();
    } catch (e: any) {
      console.error('Create organization failed:', e);
      alert(e.response?.data?.error || e.message || 'Organization creation failed');
    } finally {
      setCreatingOrg(false);
    }
  };

  // Invite Member (Asymmetric Organization Key Exchange)
  const handleInviteMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteEmail || !selectedOrgId) return;

    try {
      setInviting(true);
      if (!privateKey) throw new Error('Vault is locked. Unlock it to invite members.');

      // 1. Fetch invitee's public key
      const userKeyRes = await api.get(`/enterprise/users/${encodeURIComponent(inviteEmail)}/public-key`);
      const inviteePublicKeyBase64 = userKeyRes.data.publicKey;

      if (!inviteePublicKeyBase64) {
        throw new Error('Invitee has not initialized their secure sharing keys.');
      }

      // 2. Unwrap the org key with our private key
      const membership = orgs.find(o => o.orgId === selectedOrgId);
      if (!membership) throw new Error('Organization membership not found.');
      const orgRawKey = await rsaUnwrap(membership.encryptedOrgKey, privateKey);

      // 3. Re-wrap it to the invitee's public key; the server never sees it in the clear
      const encryptedOrgKey = await rsaWrap(orgRawKey, inviteePublicKeyBase64);
      orgRawKey.fill(0);

      await api.post(`/enterprise/org/${selectedOrgId}/members`, {
        email: inviteEmail,
        role: inviteRole,
        encryptedOrgKey,
      });

      setInviteEmail('');
      await fetchOrgs();
      alert(`${inviteEmail} was added to the organization.`);
    } catch (err: any) {
      console.error('Invite member failed:', err);
      alert(err.response?.data?.error || err.message || 'Invite failed');
    } finally {
      setInviting(false);
    }
  };

  return (
    <div className="flex-1 min-w-0 flex flex-col h-full bg-slate-950/20 backdrop-blur-md page-x py-4 sm:py-6 md:py-8 overflow-y-auto">
      {/* Title */}
      <div className="mb-8">
        <h1 className="text-3xl font-bold tracking-tight text-white font-display">Team Sharing</h1>
        <p className="text-slate-400 text-sm mt-1">Create Zero-Knowledge team vaults and securely share credentials with colleagues.</p>
      </div>

      {!hasKeys ? (
        <div className="flex-1 flex flex-col items-center justify-center p-8 border border-white/5 bg-slate-900/20 rounded-2xl max-w-xl mx-auto my-12 text-center">
          <ShieldAlert className="w-12 h-12 text-brand-400 mb-4" />
          <h3 className="text-xl font-bold text-slate-100">Initialize Sharing Keys</h3>
          <p className="text-slate-400 text-sm mt-2 mb-6">
            NexLock uses end-to-end asymmetric cryptography (RSA-2048) for team sharing. 
            To get started, you must generate a sharing keypair. Your private key will be encrypted client-side using your master key.
          </p>
          <button
            onClick={handleGenerateKeys}
            disabled={keyPairLoading}
            className="flex items-center gap-2 px-6 py-3 bg-brand-500/15 border border-brand-500/50 hover:bg-brand-500/25 hover:shadow-glow-sm text-white font-medium rounded-md transition-all disabled:opacity-50"
          >
            {keyPairLoading ? (
              <Loader2 className="w-5 h-5 animate-spin" />
            ) : (
              <Sparkles className="w-5 h-5" />
            )}
            <span>Generate Secure Keypair</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          {/* Create org form */}
          <div className="space-y-6">
            <div className="p-6 rounded-2xl border border-white/5 bg-slate-900/20 backdrop-blur-sm">
              <h3 className="text-lg font-bold text-slate-200 mb-2 flex items-center gap-2">
                <Building className="w-5 h-5 text-brand-400" />
                <span>Create Team Vault</span>
              </h3>
              <p className="text-xs text-slate-400 mb-4">
                Organizations host shared passwords and items. A unique team key will be created and encrypted.
              </p>

              <form onSubmit={handleCreateOrg} className="space-y-4">
                <div>
                  <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider block mb-1.5">
                    Organization Name
                  </label>
                  <input
                    type="text"
                    required
                    value={newOrgName}
                    onChange={(e) => setNewOrgName(e.target.value)}
                    placeholder="Acme Corp, Engineering Team"
                    className="w-full bg-slate-950 border border-white/10 rounded-xl px-4 py-3 text-sm text-slate-200 focus:outline-none focus:border-brand-500/50"
                  />
                </div>
                <button
                  type="submit"
                  disabled={creatingOrg}
                  className="w-full flex items-center justify-center gap-2 py-3 px-4 bg-brand-500/15 border border-brand-500/50 hover:bg-brand-500/25 hover:shadow-glow-sm text-white font-medium rounded-md transition-all disabled:opacity-50"
                >
                  {creatingOrg ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                  <span>Create Organization</span>
                </button>
              </form>
            </div>

            {/* Invite members form */}
            <div className="p-6 rounded-2xl border border-white/5 bg-slate-900/20 backdrop-blur-sm">
              <h3 className="text-lg font-bold text-slate-200 mb-2 flex items-center gap-2">
                <Users className="w-5 h-5 text-slate-300" />
                <span>Invite Team Member</span>
              </h3>
              <p className="text-xs text-slate-400 mb-4">
                Securely transfer the organization vault key to another user by encrypting it with their public key.
              </p>

              {orgs.length === 0 ? (
                <p className="text-xs text-slate-500 italic">Create an organization first to invite members.</p>
              ) : (
                <form onSubmit={handleInviteMember} className="space-y-4">
                  <div>
                    <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider block mb-1.5">
                      Target Organization
                    </label>
                    <select
                      value={selectedOrgId}
                      onChange={(e) => setSelectedOrgId(e.target.value)}
                      className="w-full bg-slate-950 border border-white/10 rounded-xl px-4 py-3 text-sm text-slate-200 focus:outline-none focus:border-brand-500/50"
                    >
                      {orgs.map((o) => (
                        <option key={o.orgId} value={o.orgId}>
                          {o.organization.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider block mb-1.5">
                      Member Email
                    </label>
                    <div className="relative">
                      <Mail className="absolute left-4 top-3.5 w-4 h-4 text-slate-500" />
                      <input
                        type="email"
                        required
                        value={inviteEmail}
                        onChange={(e) => setInviteEmail(e.target.value)}
                        placeholder="collaborator@example.com"
                        className="w-full bg-slate-950 border border-white/10 rounded-xl pl-11 pr-4 py-3 text-sm text-slate-200 focus:outline-none focus:border-brand-500/50"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider block mb-1.5">
                      Organizational Role
                    </label>
                    <select
                      value={inviteRole}
                      onChange={(e) => setInviteRole(e.target.value)}
                      className="w-full bg-slate-950 border border-white/10 rounded-xl px-4 py-3 text-sm text-slate-200 focus:outline-none focus:border-brand-500/50"
                    >
                      <option value="MEMBER">Member (Read/Write)</option>
                      <option value="ADMIN">Admin (Invite/Revoke)</option>
                    </select>
                  </div>

                  <button
                    type="submit"
                    disabled={inviting}
                    className="w-full flex items-center justify-center gap-2 py-3 px-4 bg-brand-500/15 border border-brand-500/50 hover:bg-brand-500/25 hover:shadow-glow-sm text-white font-medium rounded-md transition-all disabled:opacity-50"
                  >
                    {inviting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Users className="w-4 h-4" />}
                    <span>Invite Member</span>
                  </button>
                </form>
              )}
            </div>
          </div>

          {/* List organization vaults */}
          <div className="space-y-6">
            <h3 className="text-lg font-bold text-slate-200">Active Organization Vaults</h3>
            {orgsLoading ? (
              <div className="flex items-center justify-center p-8">
                <Loader2 className="w-6 h-6 animate-spin text-brand-500" />
              </div>
            ) : orgs.length === 0 ? (
              <div className="p-8 border border-white/5 bg-slate-900/10 rounded-2xl text-center">
                <Building className="w-8 h-8 text-slate-600 mx-auto mb-3" />
                <p className="text-slate-400 text-sm font-semibold">No active organizations</p>
                <p className="text-slate-500 text-xs mt-1">You are not a member of any team organizations yet.</p>
              </div>
            ) : (
              <div className="space-y-4">
                {orgs.map((o) => (
                  <div
                    key={o.id}
                    className="p-5 rounded-2xl border border-white/5 bg-slate-900/10 hover:border-white/10 transition-all"
                  >
                    <div className="flex items-center justify-between">
                      <div>
                        <h4 className="font-bold text-slate-200 text-base">{o.organization.name}</h4>
                        <p className="text-xs text-slate-500 mt-1 flex items-center gap-1.5">
                          <span className="w-1.5 h-1.5 rounded-full bg-brand-400"></span>
                          <span>Role: {o.role}</span>
                        </p>
                      </div>
                      <div className="px-3 py-1.5 rounded-lg bg-white/5 border border-white/10 text-xs font-bold text-slate-300">
                        Zero-Knowledge Verified
                      </div>
                    </div>
                    <EnvSecretsPanel org={o} />
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
