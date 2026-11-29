import api from './api';

export const watchlistService = {
  async getWatchlist() {
    const response = await api.get('/watchlist');
    return response.data;
  },

  async addToWatchlist({ stockId, symbol, exchange, instrumentKey }) {
    const response = await api.post('/watchlist', {
      stockId,
      symbol,
      exchange,
      instrumentKey,
    });
    return response.data;
  },

  async removeFromWatchlist(idOrKey) {
    const response = await api.delete(`/watchlist/${encodeURIComponent(idOrKey)}`);
    return response.data;
  },
};

export default watchlistService;
