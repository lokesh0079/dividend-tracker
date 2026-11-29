import api from './api';

export const authService = {
  /**
   * Fetch a fresh CSRF token
   */
  async getCSRFToken() {
    const response = await api.get('/auth/csrf-token');
    return response.data;
  },

  /**
   * Authenticate administrator credentials
   * Backend issues HttpOnly cookie automatically
   */
  async login(email, password) {
    const response = await api.post('/auth/login', { email, password });
    return response.data;
  },

  /**
   * Validate HttpOnly session cookie and fetch current administrator profile
   */
  async getMe() {
    const response = await api.get('/auth/me');
    return response.data;
  },

  /**
   * Invalidate administrator session
   * Backend clears HttpOnly cookie and registers token revocation
   */
  async logout() {
    try {
      const response = await api.post('/auth/logout');
      return response.data;
    } catch {
      // Return success to allow local cleanup even if offline
      return { success: true };
    }
  },

  /**
   * Fetch authenticated admin dashboard metrics
   */
  async getAdminOverview() {
    const response = await api.get('/auth/admin-overview');
    return response.data;
  },
};

export default authService;
