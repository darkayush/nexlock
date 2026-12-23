import React, { useState, useEffect } from 'react';
import { api } from '../utils/api.js';
import { rsaWrap, rsaUnwrap, importAesKeyRaw, encryptData, decryptData, aad } from '../utils/crypto.js';
import { useAuthStore } from '../store/auth.store.js';
import { Building, Users, FolderLock, Trash2, Shield, Loader2 } from 'lucide-react';

interface OrgDetail {
  id: string;
  name: string;
  createdAt: string;
  _count: {
    members: number;
    items: number;
  };
}

interface Membership {
  id: string;
  orgId: string;
  role: string;
  createdAt: string;
  organization: {
    name: string;
  };
  user: {
    email: string;
  };
}

export const AdminConsole: React.FC = () => {
  const [stats, setStats] = useState<{
    organizationsCount: number;
    totalTeamMembers: number;
    totalTeamItems: number;
    organizations: OrgDetail[];
  } | null>(null);

  const { privateKey } = useAuthStore();
  const [members, setMembers] = useState<Membership[]>([]);
  const [loading, setLoading] = useState(true);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const fetchAdminData = async () => {
    try {
      setLoading(true);
      const [statsRes, membersRes] = await Promise.all([
        api.get('/enterprise/admin/stats'),
        api.get('/enterprise/admin/members'),
      ]);
      setStats(statsRes.data);
      setMembers(membersRes.data);
    } catch (e) {
      console.error('Failed to load admin console data:', e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAdminData();
  }, []);

  const handleRemoveMember = async (membershipId: string) => {
    if (!confirm('Are you sure you want to remove this member from the organization? They will lose access to all shared vault items.')) {
      return;
    }

    if (!privateKey) {
      alert('Unlock your vault before removing a member: the organization key and its secrets are re-encrypted in your browser.');
      return;
    }

    try {
      setDeletingId(membershipId);

      const removed = members.find(m => m.id === membershipId);
      if (!removed) throw new Error('Membership not found');

      // The removed member could have kept the old org key, so generate a new one
      // and wrap it to the public key of every member who stays (including us).
      const remaining = members.filter(m => m.orgId === removed.orgId && m.id !== membershipId);
      const newOrgKeyRaw = window.crypto.getRandomValues(new Uint8Array(32));

      const rotatedKeys = await Promise.all(
        remaining.map(async m => {
          const keyRes = await api.get(`/enterprise/users/${encodeURIComponent(m.user.email)}/public-key`);
          return {
            membershipId: m.id,
            encryptedOrgKey: await rsaWrap(newOrgKeyRaw, keyRes.data.publicKey),
          };
        })
      );

      // Re-encrypt every shared secret under the new org key, so the old key the
      // removed member may have kept no longer opens them. Decrypt with the old
      // key (unwrapped from our own membership), re-encrypt with the new one; the
      // AAD (orgId|id|field) is unchanged, so swap-protection is preserved.
      const newOrgKey = await importAesKeyRaw(newOrgKeyRaw);
      newOrgKeyRaw.fill(0);

      const myOrgs = await api.get('/enterprise/org');
      const myMembership = myOrgs.data.find((o: any) => o.orgId === removed.orgId);
      if (!myMembership?.encryptedOrgKey) throw new Error('Could not load the current organization key.');
      const oldRaw = await rsaUnwrap(myMembership.encryptedOrgKey, privateKey);
      const oldOrgKey = await importAesKeyRaw(oldRaw);
      oldRaw.fill(0);

      const listRes = await api.get(`/enterprise/org/${removed.orgId}/secrets`);
      const rewrappedSecrets = await Promise.all(
        (listRes.data.secrets as { id: string }[]).map(async meta => {
          const full = await api.get(`/enterprise/org/${removed.orgId}/secrets/${meta.id}`);
          const name = await decryptData(full.data.secret.name, oldOrgKey, aad.orgSecret(removed.orgId, meta.id, 'name'));
          const body = await decryptData(full.data.secret.encryptedData, oldOrgKey, aad.orgSecret(removed.orgId, meta.id, 'data'));
          return {
            id: meta.id,
            name: await encryptData(name, newOrgKey, aad.orgSecret(removed.orgId, meta.id, 'name')),
            encryptedData: await encryptData(body, newOrgKey, aad.orgSecret(removed.orgId, meta.id, 'data')),
          };
        })
      );

      await api.delete(`/enterprise/admin/members/${membershipId}`, { data: { rotatedKeys, rewrappedSecrets } });
      await fetchAdminData();
    } catch (e: any) {
      console.error('Failed to remove member:', e);
      alert(e.response?.data?.error || 'Failed to remove member. Verify you are the Organization Owner.');
    } finally {
      setDeletingId(null);
    }
  };

  if (loading && !stats) {
    return (
      <div className="h-full flex items-center justify-center bg-slate-950/20">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-brand-500"></div>
      </div>
    );
  }

  const isOwner = stats && stats.organizationsCount > 0;

  return (
    <div className="flex-1 min-w-0 flex flex-col h-full bg-slate-950/20 backdrop-blur-md page-x py-4 sm:py-6 md:py-8 overflow-y-auto">
      {/* Title */}
      <div className="mb-8">
        <h1 className="text-3xl font-bold tracking-tight text-white font-display">Admin Console</h1>
        <p className="text-slate-400 text-sm mt-1">Manage team organizations, view usage statistics, and configure enterprise security policies.</p>
      </div>

      {!isOwner ? (
        <div className="flex-1 flex flex-col items-center justify-center p-8 border border-white/5 bg-slate-900/20 rounded-2xl">
          <Shield className="w-12 h-12 text-slate-600 mb-4" />
          <h3 className="text-lg font-semibold text-slate-300">No organizations owned</h3>
          <p className="text-slate-500 text-sm mt-1 text-center max-w-sm">
            You must create a team organization under the Team Sharing tab to access admin configurations.
          </p>
        </div>
      ) : (
        <div className="space-y-8">
          {/* Stats Overview */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="p-6 rounded-2xl border border-white/5 bg-slate-900/20 backdrop-blur-sm">
              <div className="flex items-center gap-4">
                <div className="p-3 bg-brand-500/10 border border-brand-500/20 rounded-xl text-brand-400">
                  <Building className="w-6 h-6" />
                </div>
                <div>
                  <p className="text-xs text-slate-400 font-semibold uppercase tracking-wider">Organizations Owned</p>
                  <p className="text-2xl font-bold text-slate-100 mt-1">{stats?.organizationsCount}</p>
                </div>
              </div>
            </div>

            <div className="p-6 rounded-2xl border border-white/5 bg-slate-900/20 backdrop-blur-sm">
              <div className="flex items-center gap-4">
                <div className="p-3 bg-white/[0.04] border border-white/10 rounded-xl text-slate-300">
                  <Users className="w-6 h-6" />
                </div>
                <div>
                  <p className="text-xs text-slate-400 font-semibold uppercase tracking-wider">Total Team Members</p>
                  <p className="text-2xl font-bold text-slate-100 mt-1">{stats?.totalTeamMembers}</p>
                </div>
              </div>
            </div>

            <div className="p-6 rounded-2xl border border-white/5 bg-slate-900/20 backdrop-blur-sm">
              <div className="flex items-center gap-4">
                <div className="p-3 bg-amber-500/10 border border-amber-500/20 rounded-xl text-amber-400">
                  <FolderLock className="w-6 h-6" />
                </div>
                <div>
                  <p className="text-xs text-slate-400 font-semibold uppercase tracking-wider">Shared Organization Items</p>
                  <p className="text-2xl font-bold text-slate-100 mt-1">{stats?.totalTeamItems}</p>
                </div>
              </div>
            </div>
          </div>

          {/* Org details table */}
          <div>
            <h3 className="text-lg font-bold text-slate-200 mb-4">Your Organizations</h3>
            <div className="border border-white/5 bg-slate-900/10 rounded-2xl overflow-x-auto">
              <table className="w-full min-w-[560px] text-left border-collapse">
                <thead>
                  <tr className="border-b border-white/5 bg-white/5 text-slate-400 text-xs font-semibold uppercase tracking-wider">
                    <th className="px-6 py-4">Org Name</th>
                    <th className="px-6 py-4">Members</th>
                    <th className="px-6 py-4">Shared Vault Items</th>
                    <th className="px-6 py-4">Created At</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5 text-sm text-slate-300">
                  {stats?.organizations.map((org) => (
                    <tr key={org.id} className="hover:bg-white/5 transition-colors">
                      <td className="px-6 py-4 font-semibold text-slate-100">{org.name}</td>
                      <td className="px-6 py-4">{org._count.members}</td>
                      <td className="px-6 py-4">{org._count.items}</td>
                      <td className="px-6 py-4 text-xs text-slate-500">
                        {new Date(org.createdAt).toLocaleDateString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Members list & revocation */}
          <div>
            <h3 className="text-lg font-bold text-slate-200 mb-4">Member Seat Management</h3>
            <div className="border border-white/5 bg-slate-900/10 rounded-2xl overflow-x-auto">
              <table className="w-full min-w-[560px] text-left border-collapse">
                <thead>
                  <tr className="border-b border-white/5 bg-white/5 text-slate-400 text-xs font-semibold uppercase tracking-wider">
                    <th className="px-6 py-4">Member Email</th>
                    <th className="px-6 py-4">Organization</th>
                    <th className="px-6 py-4">Role</th>
                    <th className="px-6 py-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5 text-sm text-slate-300">
                  {members.map((member) => (
                    <tr key={member.id} className="hover:bg-white/5 transition-colors">
                      <td className="px-6 py-4 font-mono text-xs text-slate-200">{member.user.email}</td>
                      <td className="px-6 py-4 text-slate-400">{member.organization.name}</td>
                      <td className="px-6 py-4">
                        <span className={`px-2 py-1 text-[10px] font-bold rounded-md ${
                          member.role === 'OWNER' ? 'bg-brand-500/10 text-brand-400 border border-brand-500/30' :
                          member.role === 'ADMIN' ? 'bg-white/[0.06] text-slate-200 border border-white/15' :
                          'bg-slate-500/10 text-slate-400 border border-slate-500/20'
                        }`}>
                          {member.role}
                        </span>
                      </td>
                      <td className="px-6 py-4 text-right">
                        {member.role !== 'OWNER' && (
                          <button
                            onClick={() => handleRemoveMember(member.id)}
                            disabled={deletingId === member.id}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-rose-500/10 hover:bg-rose-500 border border-rose-500/20 hover:border-transparent text-rose-400 hover:text-white rounded-lg transition-all"
                          >
                            {deletingId === member.id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Trash2 className="w-3.5 h-3.5" />
                            )}
                            <span>Remove Seat</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
