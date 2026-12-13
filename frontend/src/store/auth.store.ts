import { create } from 'zustand';
import { api } from '../utils/api.js';
import {
  deriveMasterKey,
  deriveEK,
  deriveAH,
  deriveIK,
  generateRandomSaltHex,
  generateRandomKey,
  encryptSVK,
  decryptSVK,
  decryptPrivateKey,
} from '../utils/crypto.js';

export interface User {
  id: string;
  email: string;
  isTwoFactorEnabled: boolean;
  publicKey: string | null;      // RSA-OAEP SPKI, base64 (sharing / emergency access)
  privateKeyEnc: string | null;  // Private key encrypted client-side with EK
}

interface AuthState {
  user: User | null;
  protectedSVK: string | null;
  // In-memory key material, all non-extractable except SVK; wiped on lock/logout
  svk: CryptoKey | null;
  ek: CryptoKey | null;
  ik: CryptoKey | null; // integrity key: authenticates vault commitments
  privateKey: CryptoKey | null;
  isAuthenticated: boolean;
  isLocked: boolean;
  isLoading: boolean;
  /** Only while the saved session is checked at start-up (not during sign-in or sign-up, so their forms stay on screen). */
  isRestoring: boolean;
  error: string | null;

  initAuth: () => Promise<void>;
  login: (email: string, password: string, code?: string) => Promise<{ requires2Factor?: boolean; success: boolean }>;
  /** `onCreated` runs once the server has stored the new vault, just before it opens (e.g. a short animation). */
  register: (email: string, password: string, onCreated?: () => Promise<void>) => Promise<boolean>;
  unlock: (password: string) => Promise<boolean>;
  setSharingKeys: (publicKey: string, privateKeyEnc: string, privateKey: CryptoKey) => void;
  lock: () => void;
  logout: () => Promise<void>;
  clearError: () => void;
}

const lockedKeys = { svk: null, ek: null, ik: null, privateKey: null };

// Decrypt the sharing private key if the account has one. A failure here must
// not block vault access, so it is logged and sharing stays unavailable.
const loadPrivateKey = async (user: User, ek: CryptoKey): Promise<CryptoKey | null> => {
  if (!user.privateKeyEnc) return null;
  try {
    return await decryptPrivateKey(user.privateKeyEnc, ek, user.id);
  } catch (err) {
    console.error('Failed to decrypt sharing private key:', err);
    return null;
  }
};

export const useAuthStore = create<AuthState>((set, get) => {
  // Listen for global logout event (e.g. from axios 401 interceptor)
  if (typeof window !== 'undefined') {
    window.addEventListener('auth-logout', () => {
      set({
        user: null,
        protectedSVK: null,
        ...lockedKeys,
        isAuthenticated: false,
        isLocked: false,
      });
    });
  }

  return {
    user: null,
    protectedSVK: null,
    ...lockedKeys,
    isAuthenticated: false,
    isLocked: false,
    isLoading: false,
    // True from the start: the app checks for a saved session before showing any
    // page, so the landing scene isn't built, torn down and built again on open
    isRestoring: true,
    error: null,

    clearError: () => set({ error: null }),

    initAuth: async () => {
      set({ isRestoring: true, error: null });
      try {
        // /auth/me does not spend a refresh token. If the access token has
        // expired, the API client refreshes once (coordinated across tabs) and retries.
        const response = await api.get('/auth/me');
        const { user, protectedSVK } = response.data ?? {};
        // Anything but a real session (e.g. an HTML error page from a proxy) means signed out
        if (!user?.id || !protectedSVK) throw new Error('No session');
        set({
          user,
          protectedSVK,
          isAuthenticated: true,
          isLocked: true, // Need master password to decrypt SVK
          isRestoring: false,
        });
      } catch (err: any) {
        // Silently fail if not logged in
        set({ isRestoring: false });
      }
    },

    login: async (email, password, code) => {
      set({ isLoading: true, error: null });
      try {
        // 1. Fetch salt for email
        const saltRes = await api.get(`/auth/salt?email=${encodeURIComponent(email)}`);
        const { salt } = saltRes.data;

        // 2. Derive MK, EK, AH
        const mk = await deriveMasterKey(password, salt);
        const ek = await deriveEK(mk);
        const ik = await deriveIK(mk);
        const ah = await deriveAH(mk);

        // 3. Login to server
        const loginRes = await api.post('/auth/login', {
          email,
          passwordHash: ah,
          twoFactorCode: code,
        });

        if (loginRes.data.requires2Factor) {
          set({ isLoading: false });
          return { requires2Factor: true, success: false };
        }

        const { user, protectedSVK } = loginRes.data;

        // 4. Decrypt SVK (and sharing private key) using derived EK
        const svk = await decryptSVK(protectedSVK, ek);
        const privateKey = await loadPrivateKey(user, ek);

        set({
          user,
          protectedSVK,
          svk,
          ek,
          ik,
          privateKey,
          isAuthenticated: true,
          isLocked: false,
          isLoading: false,
        });

        return { success: true };
      } catch (err: any) {
        const errMsg = err.response?.data?.error || 'Failed to login. Please try again.';
        set({ error: errMsg, isLoading: false });
        return { success: false };
      }
    },

    register: async (email, password, onCreated) => {
      set({ isLoading: true, error: null });
      try {
        // 1. Generate client-side salt
        const salt = generateRandomSaltHex();

        // 2. Derive MK and EK and AH
        const mk = await deriveMasterKey(password, salt);
        const ek = await deriveEK(mk);
        const ik = await deriveIK(mk);
        const ah = await deriveAH(mk);

        // 3. Generate symmetric vault key (SVK)
        const svk = await generateRandomKey();

        // 4. Encrypt SVK with EK
        const protectedSVK = await encryptSVK(svk, ek);

        // 5. Register with backend
        const regRes = await api.post('/auth/register', {
          email,
          userSalt: salt,
          passwordHash: ah,
          protectedSVK,
        });

        const { user } = regRes.data;

        // Let the sign-up screen finish its "vault stored" animation before switching to the vault
        if (onCreated) await onCreated().catch(() => undefined);

        set({
          user,
          protectedSVK,
          svk,
          ek,
          ik,
          privateKey: null,
          isAuthenticated: true,
          isLocked: false,
          isLoading: false,
        });

        return true;
      } catch (err: any) {
        const errMsg = err.response?.data?.error || 'Registration failed.';
        set({ error: errMsg, isLoading: false });
        return false;
      }
    },

    unlock: async (password) => {
      const { user, protectedSVK } = get();
      if (!user || !protectedSVK) {
        set({ error: 'No active session found.' });
        return false;
      }

      set({ isLoading: true, error: null });
      try {
        // 1. Fetch salt
        const saltRes = await api.get(`/auth/salt?email=${encodeURIComponent(user.email)}`);
        const { salt } = saltRes.data;

        // 2. Derive MK and EK
        const mk = await deriveMasterKey(password, salt);
        const ek = await deriveEK(mk);
        const ik = await deriveIK(mk);

        // 3. Decrypt SVK and sharing private key
        const svk = await decryptSVK(protectedSVK, ek);
        const privateKey = await loadPrivateKey(user, ek);

        set({
          svk,
          ek,
          ik,
          privateKey,
          isLocked: false,
          isLoading: false,
        });

        return true;
      } catch (err: any) {
        set({ error: 'Incorrect master password.', isLoading: false });
        return false;
      }
    },

    setSharingKeys: (publicKey, privateKeyEnc, privateKey) => {
      const { user } = get();
      if (!user) return;
      set({ user: { ...user, publicKey, privateKeyEnc }, privateKey });
    },

    lock: () => {
      set({
        ...lockedKeys,
        isLocked: true,
      });
    },

    logout: async () => {
      set({ isLoading: true });
      try {
        await api.post('/auth/logout');
      } catch (err) {
        console.error('Logout error:', err);
      } finally {
        set({
          user: null,
          protectedSVK: null,
          ...lockedKeys,
          isAuthenticated: false,
          isLocked: false,
          isLoading: false,
          error: null,
        });
      }
    },
  };
});
