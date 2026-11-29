import api from './api';

export const syncService = {
  /**
   * Trigger on-demand synchronization
   */
  async triggerSync(sourceId = null) {
    const payload = sourceId ? { sourceId } : {};
    const response = await api.post('/admin/sync/trigger', payload);
    return response.data;
  },

  /**
   * Get sync engine status, source adapter health, and pending conflict counts
   */
  async getSyncStatus() {
    const response = await api.get('/admin/sync/status');
    return response.data;
  },

  /**
   * Get paginated sync execution logs
   */
  async getSyncLogs(params = {}) {
    const response = await api.get('/admin/sync/logs', { params });
    return response.data;
  },

  /**
   * Get paginated data conflicts
   */
  async getConflicts(params = {}) {
    const response = await api.get('/admin/conflicts', { params });
    return response.data;
  },

  /**
   * Get single conflict details
   */
  async getConflictById(id) {
    const response = await api.get(`/admin/conflicts/${id}`);
    return response.data;
  },

  /**
   * Resolve a data conflict (Keep_Existing | Apply_Incoming | Custom_Merge)
   */
  async resolveConflict(id, data) {
    const response = await api.patch(`/admin/conflicts/${id}/resolve`, data);
    return response.data;
  },
};

export default syncService;
