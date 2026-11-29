import api from './api';

export const dividendService = {
  /**
   * Fetch public paginated dividends with filters
   */
  async getDividends(params = {}) {
    const response = await api.get('/dividends', { params });
    return response.data;
  },

  /**
   * Fetch upcoming published dividends
   */
  async getUpcomingDividends(limit = 10) {
    const response = await api.get('/dividends/upcoming', { params: { limit } });
    return response.data;
  },

  /**
   * Fetch historical published dividends
   */
  async getHistoryDividends(params = {}) {
    const response = await api.get('/dividends/history', { params });
    return response.data;
  },

  /**
   * Fetch published dividends for a calendar month
   */
  async getCalendarDividends(month, year) {
    const response = await api.get('/dividends/calendar', { params: { month, year } });
    return response.data;
  },

  /**
   * Fetch single published dividend by ID
   */
  async getDividendById(id) {
    const response = await api.get(`/dividends/${id}`);
    return response.data;
  },

  /**
   * Fetch dashboard statistics
   */
  async getDashboardStats() {
    const response = await api.get('/dashboard/stats');
    return response.data;
  },

  /* ====================================================================
   * Administrator Protected Endpoints (Phase 5)
   * ==================================================================== */

  /**
   * Fetch all dividends for admin (both Draft and Published)
   */
  async getAdminDividends(params = {}) {
    const response = await api.get('/admin/dividends', { params });
    return response.data;
  },

  /**
   * Fetch single dividend by ID for admin
   */
  async getAdminDividendById(id) {
    const response = await api.get(`/admin/dividends/${id}`);
    return response.data;
  },

  /**
   * Create a new dividend announcement (Draft or Published)
   */
  async createDividend(data) {
    const response = await api.post('/admin/dividends', data);
    return response.data;
  },

  /**
   * Update an existing dividend announcement
   */
  async updateDividend(id, data) {
    const response = await api.put(`/admin/dividends/${id}`, data);
    return response.data;
  },

  /**
   * Delete / Archive a dividend announcement
   */
  async deleteDividend(id, data = {}) {
    const response = await api.delete(`/admin/dividends/${id}`, { data });
    return response.data;
  },

  /**
   * Explicitly publish a dividend announcement
   */
  async publishDividend(id) {
    const response = await api.patch(`/admin/dividends/${id}/publish`);
    return response.data;
  },

  /**
   * Revert a dividend announcement back to Draft
   */
  async unpublishDividend(id) {
    const response = await api.patch(`/admin/dividends/${id}/unpublish`);
    return response.data;
  },
};

export default dividendService;
