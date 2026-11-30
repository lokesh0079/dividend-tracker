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
    return response;
  },
  (error) => {
    const status = error.response?.status || error.status;
    const errorCode = error.response?.data?.code || error.code;

    // Purge cached client profile if session was revoked, expired, or invalid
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
