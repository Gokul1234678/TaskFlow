import axios from 'axios';

/* ==========================================================================
   SINGLE SHARED AXIOS INSTANCE
   - Stores access token in module memory ONLY (never localStorage/sessionStorage).
   - Attaches Authorization: Bearer <token> header to every request.
   - Intercepts HTTP 401 responses and calls /api/auth/refresh ONCE.
   - Shares a single in-flight refresh promise across concurrent 401 requests.
   - Prevents infinite retry loops with `_retry`.
   - Clears auth state via registered handler if refresh fails.
   ========================================================================== */

const API_BASE_URL = import.meta.env.VITE_API_URL || '';

const api = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
  },
  timeout: 20000,
});

// In-memory token store mirrored from AuthContext (never persisted to browser storage).
let memoryAccessToken = null;
let refreshPromise = null;
let onTokenRefreshed = null;
let onAuthFailure = null;

export function setApiAccessToken(token) {
  memoryAccessToken = token || null;
}

export function getApiAccessToken() {
  return memoryAccessToken;
}

export function registerAuthHandlers({ onRefreshed, onFailure }) {
  onTokenRefreshed = onRefreshed;
  onAuthFailure = onFailure;
}

const SKIP_REFRESH_PATHS = [
  '/api/auth/login',
  '/api/auth/verify-login',
  '/api/auth/register',
  '/api/auth/verify-email',
  '/api/auth/resend-otp',
  '/api/auth/captcha',
  '/api/auth/refresh',
  '/api/auth/logout',
  '/api/auth/forgot-password',
  '/api/auth/reset-password',
  '/api/health',
];

function shouldSkipRefresh(url = '') {
  return SKIP_REFRESH_PATHS.some((path) => url.includes(path));
}

api.interceptors.request.use(
  (config) => {
    if (memoryAccessToken && !config.headers.Authorization) {
      config.headers.Authorization = `Bearer ${memoryAccessToken}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;
    const status = error.response?.status;

    if (!originalRequest || status !== 401 || originalRequest._retry || shouldSkipRefresh(originalRequest.url)) {
      return Promise.reject(error);
    }

    originalRequest._retry = true;

    try {
      if (!refreshPromise) {
        refreshPromise = axios
          .post(
            `${API_BASE_URL}/api/auth/refresh`,
            {},
            {
              withCredentials: true,
              headers: {
                'Content-Type': 'application/json',
                'X-Requested-With': 'XMLHttpRequest',
              },
            }
          )
          .then((res) => {
            const payload = res.data?.data;
            if (!payload?.accessToken) {
              throw new Error('Refresh response missing access token');
            }
            memoryAccessToken = payload.accessToken;
            if (typeof onTokenRefreshed === 'function') {
              onTokenRefreshed(payload);
            }
            return payload.accessToken;
          })
          .finally(() => {
            refreshPromise = null;
          });
      }

      const newToken = await refreshPromise;
      originalRequest.headers.Authorization = `Bearer ${newToken}`;
      return api(originalRequest);
    } catch (refreshError) {
      memoryAccessToken = null;
      if (typeof onAuthFailure === 'function') {
        onAuthFailure();
      }
      return Promise.reject(refreshError);
    }
  }
);

export function getErrorMessage(error, fallback = 'Something went wrong. Please try again.') {
  return error?.response?.data?.message || error?.message || fallback;
}

export function getFieldErrors(error) {
  const list = error?.response?.data?.errors;
  if (!Array.isArray(list)) return {};
  return list.reduce((acc, item) => {
    if (item?.field && item?.message && !acc[item.field]) {
      acc[item.field] = item.message;
    }
    return acc;
  }, {});
}

export default api;
