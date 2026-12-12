import axios from 'axios';

const api = axios.create({
  baseURL: import.meta.env?.VITE_API_URL || 'http://localhost:5001/api',
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Refresh tokens are single-use: the server revokes the whole session if one is
// presented twice. All tabs share the same cookies, so tabs must not refresh at
// the same time. A Web Lock serialises refreshes across tabs, and a shared
// timestamp lets a tab that waited skip refreshing if another tab just did.
const REFRESH_LOCK = 'nexlock-token-refresh';
const LAST_REFRESH_KEY = 'nexlock:lastRefreshAt';

let refreshInFlight: Promise<void> | null = null;

// A 401 from these means bad credentials, not an expired session
const NO_REFRESH_PATHS = ['/auth/login', '/auth/register', '/auth/refresh', '/enterprise/biometric/login'];

const doRefresh = async (startedAt: number) => {
  // Another tab refreshed while this one waited for the lock: its new cookies
  // are already in the jar, so just retry with them.
  const last = Number(localStorage.getItem(LAST_REFRESH_KEY) || 0);
  if (last >= startedAt) return;

  await axios.post(`${api.defaults.baseURL}/auth/refresh`, {}, { withCredentials: true });
  localStorage.setItem(LAST_REFRESH_KEY, String(Date.now()));
};

const refreshSession = (): Promise<void> => {
  // Within one tab, concurrent 401s share a single refresh
  if (!refreshInFlight) {
    const startedAt = Date.now();
    const run = () => doRefresh(startedAt);
    const locked: Promise<void> = navigator.locks
      ? navigator.locks.request(REFRESH_LOCK, run).then(() => undefined)
      : run();
    refreshInFlight = locked.finally(() => {
      refreshInFlight = null;
    });
  }
  return refreshInFlight;
};

api.interceptors.response.use(
  response => response,
  async error => {
    const originalRequest = error.config;

    const skipRefresh = NO_REFRESH_PATHS.some(path => originalRequest?.url?.startsWith(path));

    if (error.response?.status === 401 && originalRequest && !originalRequest._retry && !skipRefresh) {
      originalRequest._retry = true;

      try {
        await refreshSession();
      } catch (refreshError) {
        // Invalidate frontend auth state if refresh fails
        window.dispatchEvent(new Event('auth-logout'));
        return Promise.reject(refreshError);
      }

      return api(originalRequest);
    }

    return Promise.reject(error);
  }
);

export default api;
export { api };
