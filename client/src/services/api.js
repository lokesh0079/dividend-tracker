import axios from 'axios';
import tokenStorage from './tokenStorage';

export function resolveApiBaseUrl() {
  if (typeof window !== 'undefined' && window.location?.hostname?.endsWith('.vercel.app')) {
    return '/api';
  }
  if (import.meta.env.PROD) {
    return '/api';
  }
  return import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
}

const api = axios.create({
  baseURL: resolveApiBaseUrl(),
  timeout: 30000,
  withCredentials: true, // Enables automatic HttpOnly cookie transmission
  headers: {
    'Content-Type': 'application/json',
  },
});

let csrfBootstrapPromise = null;

async function ensureCSRFToken() {
  const existing = tokenStorage.getCSRFToken();
  if (existing) return existing;

  if (!csrfBootstrapPromise) {
    csrfBootstrapPromise = axios
      .get(`${api.defaults.baseURL}/auth/csrf-token`, {
        withCredentials: true,
        timeout: 30000,
      })
      .then((res) => {
        const token = res?.data?.csrfToken;
        if (!token) {
          throw {
            message: 'Security (CSRF) token was missing from server bootstrap response.',
            status: res?.status || 503,
            code: 'CSRF_BOOTSTRAP_FAILED',
          };
        }
        tokenStorage.setCSRFToken(token);
        return token;
      })
      .catch((err) => {
        if (err?.code === 'CSRF_BOOTSTRAP_FAILED') throw err;
        throw {
          message:
            err?.response?.data?.message ||
            'Unable to initialize security (CSRF) session. Please wait a moment and try again.',
          status: err?.response?.status || 503,
          code: 'CSRF_BOOTSTRAP_FAILED',
        };
      })
      .finally(() => {
        csrfBootstrapPromise = null;
      });
  }

  return csrfBootstrapPromise;
}

// Request interceptor to attach CSRF protection header on state-changing requests
api.interceptors.request.use(
  async (config) => {
    config.withCredentials = true;
    const method = (config.method || 'get').toUpperCase();
    const stateChangingMethods = ['POST', 'PUT', 'DELETE', 'PATCH'];

    if (stateChangingMethods.includes(method) && !config.url?.includes('/auth/csrf-token')) {
      const csrfToken = await ensureCSRFToken();
      config.headers['X-CSRF-Token'] = csrfToken;
    }

    return config;
  },
  (error) => Promise.reject(error)
);

// Response interceptor: captures updated CSRF tokens & handles automatic session invalidation
api.interceptors.response.use(
  (response) => {
    // If backend returns a new CSRF token in response payload
    if (response.data?.csrfToken) {
      tokenStorage.setCSRFToken(response.data.csrfToken);
    }

    // Attach non-enumerable offline/cache timestamp metadata for public GET responses
    if (
      response.data &&
      typeof response.data === 'object' &&
      (response.config?.method || 'get').toUpperCase() === 'GET'
    ) {
      const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
      const headerDate = response.headers?.date ? new Date(response.headers.date) : null;
      const cachedAt =
        headerDate && !Number.isNaN(headerDate.getTime()) ? headerDate.toISOString() : null;
      try {
        Object.defineProperty(response.data, '__offlineMeta', {
          value: { fromCache: isOffline, cachedAt },
          enumerable: false,
          configurable: true,
        });
      } catch {
        // Ignore non-extensible objects
      }
    }

    return response;
  },
  (error) => {
    const config = error?.config;
    const status = error.response?.status || error.status;
    const errorCode = error.response?.data?.code || error.code;
    const method = (config?.method || '').toUpperCase();
    const isSafeRead = method === 'GET' || method === 'HEAD';
    const isTransient =
      !error.response || status === 502 || status === 503 || status === 504 || error.code === 'ECONNABORTED';

    // Bounded exponential backoff + jitter for transient safe GET/HEAD failures only (skip when browser is offline)
    const isBrowserOnline = typeof navigator === 'undefined' || navigator.onLine !== false;
    if (
      config &&
      isSafeRead &&
      isTransient &&
      !config.skipRetry &&
      (isBrowserOnline || config.forceRetry) &&
      (!import.meta.env.VITEST || config.forceRetry)
    ) {
      const retryCount = config.__retryCount || 0;
      const maxRetries = Number(config.maxRetries ?? 2);
      if (retryCount < maxRetries) {
        config.__retryCount = retryCount + 1;
        const baseDelay = Number(config.retryBaseDelayMs ?? 600);
        const jitter = Math.floor(Math.random() * 300);
        const waitMs = Math.min(4000, baseDelay * Math.pow(2, retryCount) + jitter);
        return new Promise((resolve) => setTimeout(resolve, waitMs)).then(() => api(config));
      }
    }

    // Purge cached client profile ONLY if session was explicitly revoked/expired/invalid (never on 503 DB outage)
    if (
      status === 401 &&
      (errorCode === 'TOKEN_REVOKED' ||
        errorCode === 'TOKEN_EXPIRED' ||
        errorCode === 'PASSWORD_CHANGED' ||
        errorCode === 'NO_TOKEN' ||
        errorCode === 'INVALID_TOKEN')
    ) {
      tokenStorage.clearAuth();
    }

    const customError = {
      message:
        error.response?.data?.message ||
        error.message ||
        'An unexpected error occurred',
      status,
      code: errorCode,
      data: error.response?.data,
    };
    return Promise.reject(customError);
  }
);

export default api;
