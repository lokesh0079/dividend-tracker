import api from './api';

export const personalDividendService = {
  async getUnifiedDividends(params = {}) {
    const response = await api.get('/personal/dividends/unified', { params });
    return response.data;
  },

  async getPersonalCalendar(params = {}) {
    const response = await api.get('/personal/dividends/calendar', { params });
    return response.data;
  },

  async getPersonalEventById(id) {
    const response = await api.get(`/personal/dividends/${id}`);
    return response.data;
  },

  async verifyPersonalEvent(id, verificationReference) {
    const response = await api.patch(`/personal/dividends/${id}/verify`, {
      verificationReference,
    });
    return response.data;
  },

  async getScannerStatus() {
    const response = await api.get('/personal/dividends/scanner/status');
    return response.data;
  },
};

export default personalDividendService;
