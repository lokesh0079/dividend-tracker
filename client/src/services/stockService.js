import api from './api';

export const stockService = {
  /**
   * Fetch stocks with search, exchange, sector, and pagination
   */
  async getStocks(params = {}) {
    const response = await api.get('/stocks', { params });
    return response.data;
  },

  /**
   * Bifurcated search across Equity Shares and Mutual Funds
   */
  async searchInvestments(params = {}) {
    const response = await api.get('/stocks/investments', { params });
    return response.data;
  },

  /**
   * Fetch single stock details by ticker symbol (optionally scoped by exchange)
   */
  async getStockBySymbol(symbol, exchange = '') {
    const params = exchange ? { exchange } : {};
    const response = await api.get(`/stocks/${encodeURIComponent(symbol)}`, { params });
    return response.data;
  },

  /**
   * Fetch batch REST V3 price snapshots by instrument keys
   */
  async getSnapshots(instrumentKeys = []) {
    const keys = instrumentKeys.filter(Boolean).join(',');
    const response = await api.get('/market/snapshots', { params: { keys } });
    return response.data;
  },

  /**
   * Fetch market prices for multiple symbols
   */
  async getMarketPrices(symbols = '') {
    const response = await api.get('/market/prices', { params: { symbols } });
    return response.data;
  },

  /**
   * Fetch single market quote with classification metadata
   */
  async getQuote(symbol, exchange = 'NSE') {
    const response = await api.get(`/market/quote/${symbol}`, { params: { exchange } });
    return response.data;
  },

  /**
   * Fetch historical series for stock charts
   */
  async getHistoricalPrices(symbol, days = 30) {
    const response = await api.get(`/market/history/${symbol}`, { params: { days } });
    return response.data;
  },

  /**
   * Fetch benchmark index quotes (NIFTY 50 and SENSEX)
   */
  async getMarketIndices() {
    const response = await api.get('/market/indices');
    return response.data;
  },

  /**
   * Fetch market operational status & provider health
   */
  async getMarketStatus() {
    const response = await api.get('/market/status');
    return response.data;
  },
};

export default stockService;
