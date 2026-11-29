import api from './api';

export const monitoringService = {
  /**
   * Fetch operational monitoring snapshot (app health, DB readiness, background jobs, locks, adapters)
   */
  async getMonitoring() {
    const response = await api.get('/admin/monitoring');
    return response.data;
  },

  /**
   * Fetch administrator notifications
   */
  async getAdminNotifications(params = {}) {
    const response = await api.get('/admin/notifications', { params });
    return response.data;
  },

  /**
   * Mark single admin notification as read
   */
  async markNotificationRead(id) {
    const response = await api.patch(`/admin/notifications/${id}/read`);
    return response.data;
  },

  /**
   * Mark all admin notifications as read
   */
  async markAllNotificationsRead() {
    const response = await api.patch('/admin/notifications/read-all');
    return response.data;
  },
};

export default monitoringService;
