import api from './api';

export const portfolioService = {
  /**
   * Fetch current user's portfolio with market valuations, ledger positions, P&L, and dividend entitlements
   */
  async getPortfolio() {
    const response = await api.get('/portfolio');
    return response.data;
  },

  /**
   * Add a new stock holding to the user's portfolio
   */
  async addHolding(holdingData) {
    const response = await api.post('/portfolio/holdings', holdingData);
    return response.data;
  },

  /**
   * Update an existing stock holding
   */
  async updateHolding(holdingId, updateData) {
    const response = await api.put(`/portfolio/holdings/${holdingId}`, updateData);
    return response.data;
  },

  /**
   * Delete a holding from portfolio
   */
  async deleteHolding(holdingId) {
    const response = await api.delete(`/portfolio/holdings/${holdingId}`);
    return response.data;
  },

  /**
   * Fetch transaction ledger (BUY / SELL)
   */
  async getTransactions() {
    const response = await api.get('/portfolio/transactions');
    return response.data;
  },

  /**
   * Record a BUY or SELL transaction
   */
  async addTransaction(txData) {
    const response = await api.post('/portfolio/transactions', txData);
    return response.data;
  },

  /**
   * Delete a transaction from ledger
   */
  async deleteTransaction(txId) {
    const response = await api.delete(`/portfolio/transactions/${txId}`);
    return response.data;
  },

  /**
   * Fetch portfolio dividend entitlements and breakdown
   */
  async getPortfolioDividends() {
    const response = await api.get('/portfolio/dividends');
    return response.data;
  },

  /**
   * Fetch user's portfolio notifications
   */
  async getNotifications(params = {}) {
    const response = await api.get('/portfolio/notifications', { params });
    return response.data;
  },

  /**
   * Mark a user notification as read
   */
  async markNotificationRead(id) {
    const response = await api.patch(`/portfolio/notifications/${id}/read`);
    return response.data;
  },

  /**
   * Mark all user notifications as read
   */
  async markAllNotificationsRead() {
    const response = await api.patch('/portfolio/notifications/read-all');
    return response.data;
  },

  /**
   * Update user notification preferences
   */
  async updateNotificationPreferences(preferences) {
    const response = await api.put('/portfolio/notifications/preferences', preferences);
    return response.data;
  },
};

export default portfolioService;
