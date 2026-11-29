import axios from 'axios';
import tokenStorage from './tokenStorage';

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || 'http://localhost:5000/api',
  timeout: 10000,
  withCredentials: true, // Enables automatic HttpOnly cookie transmission
  headers: {
    'Content-Type': 'application/json',
  },
});

// Request interceptor to attach CSRF protection header on state-changing requests
api.interceptors.request.use(
  async (config) => {
    const method = (config.method || 'get').toUpperCase();
    const stateChangingMethods = ['POST', 'PUT', 'DELETE', 'PATCH'];

    if (stateChangingMethods.includes(method)) {
      let csrfToken = tokenStorage.getCSRFToken();

      // If token not yet present in memory/cookie, obtain one from the CSRF endpoint
      if (!csrfToken && !config.url?.includes('/auth/csrf-token')) {
        try {
          const res = await axios.get(
            `${api.defaults.baseURL}/auth/csrf-token`,
            { withCredentials: true }
          );
          if (res.data?.csrfToken) {
            csrfToken = res.data.csrfToken;
            tokenStorage.setCSRFToken(csrfToken);
          }
        } catch {
          // Proceed; backend will reject with 403 if CSRF is required
        }
      }

      if (csrfToken) {
        config.headers['X-CSRF-Token'] = csrfToken;
      }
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
    const status = error.response?.status;
    const errorCode = error.response?.data?.code;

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
      status: error.response?.status,
      code: errorCode,
      data: error.response?.data,
    };
    return Promise.reject(customError);
  }
);

export default api;
