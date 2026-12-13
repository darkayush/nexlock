import React, { useState, useEffect } from 'react';
import { useAuthStore } from '../store/auth.store.js';
import { useVaultStore } from '../store/vault.store.js';
import { PhoneApprovalCard } from './PhoneApprovalCard.js';
import { api } from '../utils/api.js';
import { startRegistration } from '@simplewebauthn/browser';
import QRCode from 'qrcode';
import { deriveMasterKey, deriveAH, arrayBufferToBase64 } from '../utils/crypto.js';
import { ShieldCheck, ShieldAlert, Laptop, Trash2, Key, Loader2, Fingerprint, Download } from 'lucide-react';

interface Session {
  id: string;
  deviceName: string;
  ipAddress: string;
  lastActive: string;
  createdAt: string;
  isCurrent: boolean;
}

/** "Mozilla/5.0 (Macintosh; …) Chrome/…" -> "Chrome on macOS". */
const describeDevice = (ua: string) => {
  const browser = /Edg\//.test(ua) ? 'Edge'
    : /OPR\//.test(ua) ? 'Opera'
    : /Firefox\//.test(ua) ? 'Firefox'
    : /Chrome\//.test(ua) ? 'Chrome'
    : /Safari\//.test(ua) ? 'Safari'
    : '';
  const os = /iPhone|iPad/.test(ua) ? 'iOS'
    : /Android/.test(ua) ? 'Android'
    : /Mac OS X|Macintosh/.test(ua) ? 'macOS'
    : /Windows/.test(ua) ? 'Windows'
    : /Linux/.test(ua) ? 'Linux'
    : '';
  if (browser && os) return `${browser} on ${os}`;
  return browser || os || 'Unknown device';
};

export const SettingsView: React.FC = () => {
  const { user } = useAuthStore();

  // 2FA state
  const [is2FAEnabled, setIs2FAEnabled] = useState(user?.isTwoFactorEnabled || false);
  const [setupStep, setSetupStep] = useState<'idle' | 'qrcode' | 'verify'>('idle');
  // QR code rendered locally: the otpauth URL contains the TOTP secret and must
  // never be sent to a third-party QR service
  const [otpQrDataUrl, setOtpQrDataUrl] = useState('');
  const [otpSecret, setOtpSecret] = useState('');
  const [code, setCode] = useState('');
  const [mfaError, setMfaError] = useState<string | null>(null);
  const [mfaSuccess, setMfaSuccess] = useState<string | null>(null);
  const [disablePassword, setDisablePassword] = useState('');
  const [showDisableModal, setShowDisableModal] = useState(false);

  // Session state
  const [sessions, setSessions] = useState<Session[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(false);

  // General loading states
  const [loading2fa, setLoading2fa] = useState(false);

  // Biometric and Backup state
  const [registeringBio, setRegisteringBio] = useState(false);

  const handleRegisterBiometrics = async () => {
    try {
      setRegisteringBio(true);
      const res = await api.get('/enterprise/biometric/register/options');
      const optionsJSON = res.data;

      // Run the real WebAuthn ceremony; the server verifies the attestation
      // and stores the authenticator's public key
      const response = await startRegistration({ optionsJSON });
      await api.post('/enterprise/biometric/register/verify', { response });

      alert('Touch ID / Biometric authentication successfully registered!');
    } catch (e: any) {
      console.error(e);
      alert('Failed to register biometrics: ' + (e.response?.data?.error || e.message));
    } finally {
      setRegisteringBio(false);
    }
  };

  const handleExportBackup = async () => {
    try {
      const items = useVaultStore.getState().items;
      if (items.length === 0) {
        alert('Vault is empty. Nothing to back up.');
        return;
      }

      const password = prompt('Enter a secure passphrase to encrypt your backup file:');
      if (!password) return;

      const salt = window.crypto.getRandomValues(new Uint8Array(16));
      const saltHex = Array.from(salt).map(b => b.toString(16).padStart(2, '0')).join('');

      const backupKey = await deriveMasterKey(password, saltHex);
      const cryptoKey = await window.crypto.subtle.importKey(
        'raw',
        backupKey as any,
        { name: 'AES-GCM', length: 256 },
        false,
        ['encrypt']
      );

      const plaintext = JSON.stringify(items);
      const iv = window.crypto.getRandomValues(new Uint8Array(12));
      const encryptedBuffer = await window.crypto.subtle.encrypt(
        { name: 'AES-GCM', iv: iv as any },
        cryptoKey,
        new TextEncoder().encode(plaintext) as any
      );

      const payload = {
        salt: saltHex,
        iv: arrayBufferToBase64(iv),
        ciphertext: arrayBufferToBase64(encryptedBuffer)
      };

      const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `nexlock_vault_backup_${Date.now()}.json`;
      a.click();
    } catch (e: any) {
      console.error(e);
      alert('Backup failed: ' + e.message);
    }
  };

  useEffect(() => {
    fetchSessions();
  }, []);

  const fetchSessions = async () => {
    setLoadingSessions(true);
    try {
      const response = await api.get('/auth/sessions');
      setSessions(response.data);
    } catch (err) {
      console.error('Failed to fetch sessions:', err);
    } finally {
      setLoadingSessions(false);
    }
  };

  const handleRevokeSession = async (sessionId: string) => {
    try {
      await api.delete(`/auth/sessions/${sessionId}`);
      // Refresh session list
      fetchSessions();
    } catch (err) {
      console.error('Failed to revoke session:', err);
    }
  };

  const handleSetup2FA = async () => {
    setLoading2fa(true);
    setMfaError(null);
    setMfaSuccess(null);
    try {
      const response = await api.post('/auth/2fa/setup');
      const { secret, otpauthUrl } = response.data;
      setOtpSecret(secret);
      setOtpQrDataUrl(await QRCode.toDataURL(otpauthUrl, { width: 180, margin: 1 }));
      setSetupStep('qrcode');
    } catch (err: any) {
      setMfaError(err.response?.data?.error || 'Failed to initialize 2FA.');
    } finally {
      setLoading2fa(false);
    }
  };

  const handleVerifyEnable2FA = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!code) return;

    setLoading2fa(true);
    setMfaError(null);
    try {
      await api.post('/auth/2fa/enable', { code });
      setIs2FAEnabled(true);
      setSetupStep('idle');
      setMfaSuccess('Two-factor authentication successfully enabled!');
      // Update global user store
      if (user) user.isTwoFactorEnabled = true;
    } catch (err: any) {
      setMfaError(err.response?.data?.error || 'Invalid verification code.');
    } finally {
      setLoading2fa(false);
    }
  };

  const handleDisable2FA = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!disablePassword) return;

    setLoading2fa(true);
    setMfaError(null);
    try {
      // 1. Fetch salt
      const saltRes = await api.get(`/auth/salt?email=${encodeURIComponent(user?.email || '')}`);
      const { salt } = saltRes.data;

      // 2. Derive MK and AH to verify credential
      const mk = await deriveMasterKey(disablePassword, salt);
      const ah = await deriveAH(mk);

      // 3. Request disable
      await api.post('/auth/2fa/disable', { passwordHash: ah });

      setIs2FAEnabled(false);
      setShowDisableModal(false);
      setDisablePassword('');
      setMfaSuccess('Two-factor authentication disabled.');
      if (user) user.isTwoFactorEnabled = false;
    } catch (err: any) {
      setMfaError(err.response?.data?.error || 'Incorrect master password.');
    } finally {
      setLoading2fa(false);
    }
  };

  return (
    <div className="flex-1 min-w-0 page-x py-4 sm:py-6 md:py-8 space-y-6 overflow-y-auto bg-slate-900/10 h-full select-none">
      {/* Header, styled like the other full-page views */}
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-white font-display">Settings</h1>
        <p className="text-slate-400 text-sm mt-1">Two-factor, phone approval, biometrics, sessions and backups.</p>
      </div>

      {mfaSuccess && (
        <div className="bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-sm rounded-xl py-3 px-4 flex gap-2">
          <ShieldCheck className="w-5 h-5 shrink-0" />
          <span>{mfaSuccess}</span>
        </div>
      )}

      {mfaError && (
        <div className="bg-rose-500/10 border border-rose-500/20 text-rose-400 text-sm rounded-xl py-3 px-4 flex gap-2">
          <ShieldAlert className="w-5 h-5 shrink-0" />
          <span>{mfaError}</span>
        </div>
      )}

      {/* Cards flow into balanced columns, so short cards leave no gaps */}
      <div className="columns-1 lg:columns-2 gap-6 [&>*]:break-inside-avoid [&>*]:mb-6">
        {/* Two-Factor Section */}
        <div className="glass-card p-6 space-y-5">
          <h3 className="text-sm font-bold text-slate-400 uppercase tracking-wider border-b border-white/5 pb-2">
            Two-Factor Authentication (2FA)
          </h3>

          <div className="space-y-4">
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold text-slate-200">Authenticator App</span>
                  <span className={`text-[10px] font-bold border px-2 py-0.5 rounded-full ${
                    is2FAEnabled ? 'text-emerald-400 border-emerald-500/20 bg-emerald-500/5' : 'text-slate-400 border-white/5 bg-slate-900/30'
                  }`}>
                    {is2FAEnabled ? 'ACTIVE' : 'INACTIVE'}
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">A 6-digit code from an authenticator app at every sign-in.</p>
              </div>
              {setupStep === 'idle' && !is2FAEnabled && (
                <button
                  onClick={handleSetup2FA}
                  disabled={loading2fa}
                  className="shrink-0 glass-button px-4 py-2 text-xs font-semibold"
                >
                  {loading2fa ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Set up'}
                </button>
              )}
            </div>

            {setupStep === 'qrcode' && (
              <div className="bg-slate-950/40 p-4 border border-white/5 rounded-xl space-y-4 text-center">
                <p className="text-xs text-slate-300">
                  Scan this QR code in Google Authenticator or Authy:
                </p>
                <div className="inline-block bg-white p-2 rounded-lg">
                  <img
                    src={otpQrDataUrl}
                    alt="QR Code"
                    className="w-40 h-40"
                  />
                </div>
                <div className="space-y-1">
                  <span className="text-[9px] font-bold text-slate-500 uppercase tracking-wider block">Secret Key</span>
                  <code className="text-xs font-mono select-all bg-slate-900/80 px-2 py-1 border border-white/5 rounded text-brand-300">
                    {otpSecret}
                  </code>
                </div>
                <button
                  onClick={() => setSetupStep('verify')}
                  className="w-full glass-button-primary py-2 text-xs font-semibold"
                >
                  Continue to Verify
                </button>
              </div>
            )}

            {setupStep === 'verify' && (
              <form onSubmit={handleVerifyEnable2FA} className="bg-slate-950/40 p-4 border border-white/5 rounded-xl space-y-4">
                <p className="text-xs text-slate-300 text-center">
                  Enter the 6-digit authentication code:
                </p>
                <input
                  type="text"
                  maxLength={6}
                  placeholder="000000"
                  className="glass-input text-center text-xl tracking-widest"
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                  required
                  disabled={loading2fa}
                />
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setSetupStep('qrcode')}
                    className="flex-1 glass-button-secondary py-2 text-xs font-semibold"
                  >
                    Back
                  </button>
                  <button
                    type="submit"
                    disabled={loading2fa || code.length !== 6}
                    className="flex-1 glass-button-primary py-2 text-xs font-semibold flex items-center justify-center gap-1.5"
                  >
                    {loading2fa ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Enable 2FA'}
                  </button>
                </div>
              </form>
            )}

            {is2FAEnabled && (
              <button
                onClick={() => {
                  setMfaError(null);
                  setShowDisableModal(true);
                }}
                className="w-full py-2 bg-rose-500/10 border border-rose-500/20 text-rose-400 hover:bg-rose-500 hover:text-white rounded-xl text-xs font-semibold transition-all"
              >
                Disable Two-Factor Authentication
              </button>
            )}
          </div>
        </div>

        {/* Sessions Section */}
        <div className="glass-card p-6 space-y-5">
          <h3 className="text-sm font-bold text-slate-400 uppercase tracking-wider border-b border-white/5 pb-2 flex justify-between items-center">
            <span>Device Sessions</span>
            <button
              onClick={fetchSessions}
              className="text-[10px] text-brand-400 hover:text-brand-300 transition-colors uppercase font-bold"
              disabled={loadingSessions}
            >
              Refresh
            </button>
          </h3>

          <div className="space-y-3 max-h-[300px] overflow-y-auto pr-1">
            {loadingSessions ? (
              <div className="py-8 text-center text-slate-500">
                <Loader2 className="w-6 h-6 animate-spin mx-auto text-slate-600 mb-2" />
                <span className="text-xs">Loading sessions...</span>
              </div>
            ) : (
              sessions.map((sess) => (
                <div
                  key={sess.id}
                  className={`p-3 border rounded-xl flex items-center justify-between gap-3 bg-slate-950/20 ${
                    sess.isCurrent ? 'border-brand-500/30' : 'border-white/5'
                  }`}
                >
                  <div className="min-w-0 flex-1 flex gap-2.5 items-start">
                    <Laptop className={`w-4 h-4 mt-0.5 shrink-0 ${sess.isCurrent ? 'text-brand-400' : 'text-slate-500'}`} />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-200 truncate" title={sess.deviceName}>
                        {describeDevice(sess.deviceName)}
                        <span className="font-normal text-slate-500"> · {sess.ipAddress === '::1' || sess.ipAddress === '127.0.0.1' ? 'localhost' : sess.ipAddress}</span>
                      </p>
                      <p className="text-[9px] text-slate-500 mt-0.5">
                        {sess.isCurrent ? 'Current Session' : `Active: ${new Date(sess.lastActive).toLocaleDateString()}`}
                      </p>
                    </div>
                  </div>

                  <button
                    onClick={() => handleRevokeSession(sess.id)}
                    className="p-1.5 hover:bg-rose-950/20 rounded-lg text-slate-500 hover:text-rose-400 transition-colors shrink-0"
                    title={sess.isCurrent ? 'Logout current session' : 'Revoke Session'}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
        {/* Biometric Touch ID Card */}
        <div className="glass-card p-6 space-y-5">
          <h3 className="text-sm font-bold text-slate-400 uppercase tracking-wider border-b border-white/5 pb-2 flex justify-between items-center">
            <span>Biometric Credentials</span>
          </h3>
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <span className="text-sm font-semibold text-slate-200">Touch ID / Face ID</span>
              <p className="text-xs text-slate-500 mt-0.5">Unlock your vault with this device's biometrics.</p>
            </div>
            <button
              onClick={handleRegisterBiometrics}
              disabled={registeringBio}
              className="shrink-0 flex items-center justify-center gap-2 py-2 px-4 bg-brand-500/10 border border-brand-500/20 text-xs font-semibold text-brand-400 rounded-xl hover:bg-brand-500 hover:text-white transition-all disabled:opacity-50"
            >
              {registeringBio ? <Loader2 className="w-4 h-4 animate-spin" /> : <Fingerprint className="w-4 h-4" />}
              <span>Register</span>
            </button>
          </div>
        </div>

        <PhoneApprovalCard />

        {/* Secure Backup & Recovery Card */}
        <div className="glass-card p-6 space-y-5">
          <h3 className="text-sm font-bold text-slate-400 uppercase tracking-wider border-b border-white/5 pb-2 flex justify-between items-center">
            <span>Vault Backup & Recovery</span>
          </h3>
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <span className="text-sm font-semibold text-slate-200">Encrypted JSON Backup</span>
              <p className="text-xs text-slate-500 mt-0.5">Download an encrypted copy of your vault. Only your master password opens it.</p>
            </div>
            <button
              onClick={handleExportBackup}
              className="shrink-0 flex items-center justify-center gap-2 py-2 px-4 bg-white/[0.04] border border-white/10 text-xs font-semibold text-slate-300 rounded-xl hover:bg-white/[0.08] hover:text-white transition-all"
            >
              <Download className="w-4 h-4" />
              <span>Export</span>
            </button>
          </div>
        </div>
      </div>

      {/* Disable 2FA Modal */}
      {showDisableModal && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-950/90 backdrop-blur-sm">
          <div className="w-full max-w-sm glass-card p-6 space-y-4">
            <h4 className="font-bold text-slate-100 flex items-center gap-2">
              <Key className="w-5 h-5 text-rose-400" />
              <span>Verify Password</span>
            </h4>
            <p className="text-xs text-slate-400">
              Confirm your master password to disable two-factor authentication.
            </p>
            <form onSubmit={handleDisable2FA} className="space-y-4">
              <input
                type="password"
                placeholder="Master Password"
                className="glass-input text-sm"
                value={disablePassword}
                onChange={(e) => setDisablePassword(e.target.value)}
                required
                disabled={loading2fa}
                autoFocus
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowDisableModal(false);
                    setDisablePassword('');
                  }}
                  className="flex-1 glass-button-secondary py-2 text-xs font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={loading2fa}
                  className="flex-1 py-2 bg-rose-500 hover:bg-rose-600 text-white rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5"
                >
                  {loading2fa ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Confirm Disable'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
