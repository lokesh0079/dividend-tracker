/**
 * Base Market Data Provider Contract
 * All market data provider adapters must implement this standardized interface.
 * Strictly enforces transparent data classification:
 * REAL_TIME, DELAYED, END_OF_DAY, CACHED, DEMO, UNAVAILABLE.
 */

export const DATA_CLASSIFICATIONS = {
  REAL_TIME: 'REAL_TIME',
  DELAYED: 'DELAYED',
  END_OF_DAY: 'END_OF_DAY',
  CACHED: 'CACHED',
  DEMO: 'DEMO',
  UNAVAILABLE: 'UNAVAILABLE',
};

export class BaseMarketDataProvider {
  constructor({
    providerId,
    providerName,
    defaultClassification = DATA_CLASSIFICATIONS.END_OF_DAY,
    delayMinutes = 0,
    description = '',
  }) {
    if (!providerId || !providerName) {
      throw new Error('Market data provider must have providerId and providerName');
    }
    this.providerId = providerId;
    this.providerName = providerName;
    this.defaultClassification = defaultClassification;
    this.delayMinutes = delayMinutes;
    this.description = description;
    this.isAvailable = true;
    this.lastHealthCheck = null;
    this.lastError = null;
  }

  /**
   * Health check method
   */
  async healthCheck() {
    this.lastHealthCheck = new Date();
    return {
      providerId: this.providerId,
      providerName: this.providerName,
      isAvailable: this.isAvailable,
      isHealthy: this.isAvailable,
      defaultClassification: this.defaultClassification,
      delayMinutes: this.delayMinutes,
      lastError: this.lastError,
      timestamp: this.lastHealthCheck,
    };
  }

  /**
   * Normalize quote to canonical format
   */
  formatQuote(raw) {
    if (!raw) return null;

    const currentPrice = Number(raw.currentPrice ?? raw.price ?? 0);
    const previousClose = Number(raw.previousClose ?? currentPrice);
    const change = Number((raw.change ?? (currentPrice - previousClose)).toFixed(2));
    const changePercent = previousClose > 0
      ? Number(((change / previousClose) * 100).toFixed(2))
      : Number((raw.changePercent ?? 0).toFixed(2));

    const classification = raw.dataClassification || this.defaultClassification;

    // Strict validation: NEVER label missing, delayed, cached or simulated prices as real-time!
    let validatedClassification = classification;
    let delay = raw.delayMinutes !== undefined ? raw.delayMinutes : this.delayMinutes;

    if (currentPrice <= 0) {
      validatedClassification = DATA_CLASSIFICATIONS.UNAVAILABLE;
    } else if (validatedClassification === DATA_CLASSIFICATIONS.REAL_TIME && delay > 0) {
      validatedClassification = DATA_CLASSIFICATIONS.DELAYED;
    }

    return {
      stockSymbol: String(raw.stockSymbol || raw.symbol || '').toUpperCase().trim(),
      exchange: raw.exchange || 'NSE',
      companyName: raw.companyName || raw.name || raw.stockSymbol,
      currentPrice: Math.max(0, currentPrice),
      open: Number(raw.open ?? currentPrice),
      high: Number(raw.high ?? raw.dayHigh ?? currentPrice),
      low: Number(raw.low ?? raw.dayLow ?? currentPrice),
      previousClose: Math.max(0, previousClose),
      volume: Number(raw.volume ?? 0),
      change,
      changePercent,
      dataSource: raw.dataSource || this.providerName,
      retrievedAt: raw.retrievedAt ? new Date(raw.retrievedAt) : new Date(),
      dataClassification: validatedClassification,
      delayMinutes: delay,
    };
  }

  /**
   * Abstract quote methods
   */
  async getQuote(symbol, exchange = 'NSE') {
    throw new Error('getQuote must be implemented by concrete provider');
  }

  async getQuotes(symbols = [], exchange = 'NSE') {
    throw new Error('getQuotes must be implemented by concrete provider');
  }

  async getHistoricalPrices(symbol, options = {}) {
    throw new Error('getHistoricalPrices must be implemented by concrete provider');
  }

  async getIndexQuotes() {
    throw new Error('getIndexQuotes must be implemented by concrete provider');
  }
}

export default BaseMarketDataProvider;
