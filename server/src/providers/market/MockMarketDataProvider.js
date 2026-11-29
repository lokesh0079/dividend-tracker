/**
 * MockMarketDataProvider
 * Deterministic test provider for automated testing and sandbox environments.
 */
import BaseMarketDataProvider, { DATA_CLASSIFICATIONS } from './BaseMarketDataProvider.js';

export class MockMarketDataProvider extends BaseMarketDataProvider {
  constructor(options = {}) {
    super({
      providerId: 'MOCK_MARKET_DATA',
      providerName: 'Deterministic Automated Test Provider',
      defaultClassification: options.defaultClassification || DATA_CLASSIFICATIONS.DEMO,
      delayMinutes: options.delayMinutes || 0,
      description: 'In-memory deterministic market data provider for automated vitest suites',
    });

    this.mockQuotes = new Map();
    this.mockIndices = null;
    this.mockHistorical = new Map();
    this.shouldFail = false;
    this.shouldRateLimit = false;

    // Seed default baseline quotes
    this.setQuote('INFY', {
      stockSymbol: 'INFY',
      exchange: 'NSE',
      companyName: 'Infosys Ltd',
      currentPrice: 1650.0,
      previousClose: 1640.0,
      open: 1645.0,
      high: 1660.0,
      low: 1638.0,
      volume: 4500000,
      dataClassification: DATA_CLASSIFICATIONS.DEMO,
    });

    this.setQuote('TCS', {
      stockSymbol: 'TCS',
      exchange: 'NSE',
      companyName: 'Tata Consultancy Services Ltd',
      currentPrice: 3850.0,
      previousClose: 3820.0,
      open: 3830.0,
      high: 3875.0,
      low: 3815.0,
      volume: 2100000,
      dataClassification: DATA_CLASSIFICATIONS.DEMO,
    });

    this.setQuote('RELIANCE', {
      stockSymbol: 'RELIANCE',
      exchange: 'NSE',
      companyName: 'Reliance Industries Ltd',
      currentPrice: 2950.0,
      previousClose: 2925.0,
      open: 2930.0,
      high: 2970.0,
      low: 2920.0,
      volume: 6200000,
      dataClassification: DATA_CLASSIFICATIONS.DEMO,
    });
  }

  setQuote(symbol, quoteData) {
    this.mockQuotes.set(symbol.toUpperCase(), quoteData);
  }

  setHistorical(symbol, historyArray) {
    this.mockHistorical.set(symbol.toUpperCase(), historyArray);
  }

  setSimulatedFailure(shouldFail) {
    this.shouldFail = shouldFail;
    this.isAvailable = !shouldFail;
  }

  setDowntime(shouldFail = true) {
    this.setSimulatedFailure(shouldFail);
  }

  setSimulatedRateLimit(shouldRateLimit) {
    this.shouldRateLimit = shouldRateLimit;
  }

  setRateLimited(shouldRateLimit = true) {
    this.setSimulatedRateLimit(shouldRateLimit);
  }

  async getQuote(symbol, exchange = 'NSE') {
    if (this.shouldRateLimit) {
      const err = new Error('Provider rate limit reached (429 Too Many Requests)');
      err.code = 'RATE_LIMIT_EXCEEDED';
      throw err;
    }
    if (this.shouldFail) {
      const err = new Error('Upstream provider connection failure');
      err.code = 'PROVIDER_UNAVAILABLE';
      throw err;
    }

    const key = symbol.toUpperCase().trim();
    const raw = this.mockQuotes.get(key);
    if (!raw) {
      return this.formatQuote({
        stockSymbol: key,
        exchange,
        companyName: key,
        currentPrice: 0,
        dataClassification: DATA_CLASSIFICATIONS.UNAVAILABLE,
      });
    }

    return this.formatQuote(raw);
  }

  async getQuotes(symbols = [], exchange = 'NSE') {
    return Promise.all(symbols.map((s) => this.getQuote(s, exchange)));
  }

  async getHistoricalPrices(symbol, options = {}) {
    if (this.shouldFail) throw new Error('Failed to retrieve historical price data');
    const key = symbol.toUpperCase().trim();
    const stored = this.mockHistorical.get(key);
    if (stored) return stored;

    // Default 30-day series
    const series = [];
    const basePrice = this.mockQuotes.get(key)?.currentPrice || 1000;
    const now = new Date();
    for (let i = 30; i >= 0; i--) {
      const d = new Date(now.getTime() - i * 24 * 60 * 60 * 1000);
      const variance = (Math.sin(i / 3) * 0.05 + (30 - i) * 0.002) * basePrice;
      series.push({
        date: d.toISOString().slice(0, 10),
        price: Number((basePrice + variance).toFixed(2)),
      });
    }
    return series;
  }

  async getIndexQuotes() {
    if (this.shouldFail) throw new Error('Index provider failure');
    return {
      nifty50: {
        symbol: '^NSEI',
        name: 'NIFTY 50',
        exchange: 'NSE',
        value: 24350.0,
        change: 120.5,
        changePercent: 0.5,
        previousClose: 24229.5,
        dataClassification: this.defaultClassification,
        retrievedAt: new Date(),
      },
      sensex: {
        symbol: '^BSESN',
        name: 'SENSEX',
        exchange: 'BSE',
        value: 80200.0,
        change: 350.0,
        changePercent: 0.44,
        previousClose: 79850.0,
        dataClassification: this.defaultClassification,
        retrievedAt: new Date(),
      },
    };
  }
}

export default MockMarketDataProvider;
