/**
 * Client Session & User Profile Storage
 *
 * CRITICAL SECURITY ARCHITECTURE:
 * - JWTs are NEVER stored in browser Web Storage (localStorage or sessionStorage).
 * - Authentication is managed strictly via secure, browser-managed HttpOnly cookies (`dt_token`).
 * - This layer only caches non-sensitive user profile metadata (`name`, `email`, `role`)
 *   for immediate UI rendering, while the backend verifies the HttpOnly cookie via `/api/auth/me`.
 * - Immune to XSS token exfiltration.
 */

const USER_KEY = 'dt_user';
let inMemoryCSRFToken = null;

export const tokenStorage = {
  /**
   * Set in-memory CSRF token
   */
  setCSRFToken(token) {
    inMemoryCSRFToken = token;
  },

  /**
   * Get CSRF token: checks in-memory token first, then parses dt_csrf cookie
   */
  getCSRFToken() {
    if (inMemoryCSRFToken) return inMemoryCSRFToken;
    try {
      const match = document.cookie.match(new RegExp('(?:^|;\\s*)(?:__Host-)?dt_csrf=([^;]+)'));
      return match ? decodeURIComponent(match[1]) : null;
    } catch {
      return null;
    }
  },

  /**
   * Save sanitized user profile (NO tokens or credentials)
   */
  setUser(user) {
    try {
      if (!user) {
        this.clearUser();
        return;
      }
      const sanitized = {
        id: user.id || user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        lastLogin: user.lastLogin,
      };
      sessionStorage.setItem(USER_KEY, JSON.stringify(sanitized));
    } catch (err) {
      console.warn('[tokenStorage] Could not cache user profile:', err);
    }
  },

  /**
   * Retrieve cached user profile
   */
  getUser() {
    try {
      const raw = sessionStorage.getItem(USER_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  },

  /**
   * Purge client cached user profile and memory
   */
  clearAuth() {
    try {
      inMemoryCSRFToken = null;
      sessionStorage.removeItem(USER_KEY);
      localStorage.removeItem(USER_KEY);
      // Legacy purge to guarantee clean state
      localStorage.removeItem('dt_token');
      sessionStorage.removeItem('dt_token');
    } catch (err) {
      console.warn('[tokenStorage] Error clearing auth storage:', err);
    }
  },

  clearUser() {
    this.clearAuth();
  },
};

export default tokenStorage;
