import React, { useState, useEffect } from 'react';
import { api } from '../utils/api.js';
import { History, Shield, Key, UserPlus, RefreshCw, AlertTriangle } from 'lucide-react';
import { motion } from 'framer-motion';

interface AuditLog {
  id: string;
  action: string;
  details: string | null;
  createdAt: string;
}

export const AuditLogsView: React.FC = () => {
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchLogs = async () => {
    try {
      setLoading(true);
      const res = await api.get('/enterprise/audit-logs');
      setLogs(res.data);
    } catch (e) {
      console.error('Failed to fetch audit logs:', e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchLogs();
  }, []);

  const getActionIcon = (action: string) => {
    switch (action) {
      case 'LOGIN':
      case 'BIOMETRIC_LOGIN':
        return <Key className="w-4 h-4 text-emerald-400" />;
      case 'KEYS_UPDATED':
        return <Shield className="w-4 h-4 text-slate-300" />;
      case 'ORG_CREATE':
      case 'ORG_MEMBER_INVITE':
        return <UserPlus className="w-4 h-4 text-slate-300" />;
      case 'EMERGENCY_NOMINATED':
      case 'EMERGENCY_REQUESTED':
        return <AlertTriangle className="w-4 h-4 text-amber-400" />;
      default:
        return <History className="w-4 h-4 text-slate-400" />;
    }
  };

  return (
    <div className="flex-1 min-w-0 flex flex-col h-full bg-slate-950/20 backdrop-blur-md page-x py-4 sm:py-6 md:py-8 overflow-y-auto">
      {/* Title */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6 md:mb-8">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-white font-display">Activity Logs</h1>
          <p className="text-slate-400 text-sm mt-1">Real-time security auditing and vault activity logs.</p>
        </div>
        <button
          onClick={fetchLogs}
          className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-white/5 border border-white/10 text-slate-300 hover:text-white rounded-lg transition-colors hover:bg-white/10"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Refresh</span>
        </button>
      </div>

      {loading ? (
        <div className="flex-1 flex items-center justify-center">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-brand-500"></div>
        </div>
      ) : logs.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center p-8 border border-white/5 bg-slate-900/20 rounded-2xl">
          <History className="w-12 h-12 text-slate-600 mb-4" />
          <h3 className="text-lg font-semibold text-slate-300">No activity logged yet</h3>
          <p className="text-slate-500 text-sm mt-1 text-center max-w-sm">
            Activity logs are created automatically when you perform key security operations.
          </p>
        </div>
      ) : (
        <div className="border border-white/5 bg-slate-900/10 rounded-2xl overflow-x-auto">
          <table className="w-full min-w-[560px] text-left border-collapse">
            <thead>
              <tr className="border-b border-white/5 bg-white/5 text-slate-400 text-xs font-semibold uppercase tracking-wider">
                <th className="px-6 py-4">Event</th>
                <th className="px-6 py-4">Action</th>
                <th className="px-6 py-4">Metadata / Details</th>
                <th className="px-6 py-4">Timestamp</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5 text-sm">
              {logs.map((log, idx) => (
                <motion.tr
                  initial={{ opacity: 0, y: 5 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: idx * 0.02 }}
                  key={log.id}
                  className="hover:bg-white/5 transition-colors text-slate-300"
                >
                  <td className="px-6 py-4">
                    <div className="w-8 h-8 rounded-lg bg-white/5 flex items-center justify-center border border-white/10">
                      {getActionIcon(log.action)}
                    </div>
                  </td>
                  <td className="px-6 py-4 font-mono text-xs font-bold text-slate-200">
                    {log.action}
                  </td>
                  <td className="px-6 py-4 text-slate-400 text-xs">
                    {log.details || 'No additional details provided'}
                  </td>
                  <td className="px-6 py-4 text-slate-500 text-xs">
                    {new Date(log.createdAt).toLocaleString()}
                  </td>
                </motion.tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
