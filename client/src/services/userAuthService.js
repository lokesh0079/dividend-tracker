import api from './api';
import tokenStorage from './tokenStorage';

export const userAuthService = {
  /**
   * Register a new regular user account
   */
  async register(userData) {
    const response = await api.post('/user/auth/register', userData);
    if (response.data?.user) {
      tokenStorage.setUser(response.data.user);
    }
    return response.data;
  },

  /**
   * Log in an existing user account
   */
  async login(credentials) {
    const response = await api.post('/user/auth/login', credentials);
    if (response.data?.user) {
      tokenStorage.setUser(response.data.user);
    }
    return response.data;
  },

  /**
   * Verify authenticated user profile via session cookie
   */
  async getMe() {
    const response = await api.get('/user/auth/me');
    if (response.data?.user) {
      tokenStorage.setUser(response.data.user);
    }
    return response.data;
  },

  /**
   * Log out current user session
   */
  async logout() {
    try {
      await api.post('/user/auth/logout');
    } finally {
      tokenStorage.clearAuth();
    }
  },

  /**
   * Get cached user profile from tokenStorage
   */
  getCurrentUser() {
    return tokenStorage.getUser();
  },
};

export default userAuthService;
