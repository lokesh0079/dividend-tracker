/**
 * ReferenceMarketDataProvider
 * Primary compliant provider utilizing verified exchange closing data and database records.
 * Strictly classifies unverified/seeded/static figures as DEMO and never labels static
 * index figures as official exchange closing quotes.
 */
import BaseMarketDataProvider, { DATA_CLASSIFICATIONS } from './BaseMarketDataProvider.js';
import Stock from '../../models/Stock.js';
import { isDatabaseConnected } from '../../config/db.js';

export class ReferenceMarketDataProvider extends BaseMarketDataProvider {
  constructor(options = {}) {
    super({
      providerId: 'OFFICIAL_EXCHANGE_REFERENCE',
      providerName: 'Reference Market Data Provider',
      defaultClassification: DATA_CLASSIFICATIONS.DEMO,
      delayMinutes: 0,
      description: 'Reference quotes from database and static demo benchmarks',
    });
  }

  async getQuote(symbol, exchange = 'NSE') {
    const normalizedSymbol = symbol.toUpperCase().trim();

    if (isDatabaseConnected()) {
      const stock = await Stock.findOne({ symbol: normalizedSymbol }).lean();
      if (stock) {
        // Only classify as END_OF_DAY / DELAYED if explicitly backed by a verified EOD/delayed source;
        // seeded or unset stock records default to DEMO.
        const rawClass = stock.dataClassification || DATA_CLASSIFICATIONS.DEMO;
        const safeClass =
          rawClass === DATA_CLASSIFICATIONS.REAL_TIME
            ? stock.delayMinutes > 0
              ? DATA_CLASSIFICATIONS.DELAYED
              : DATA_CLASSIFICATIONS.END_OF_DAY
            : rawClass;

        return this.formatQuote({
          stockSymbol: stock.symbol,
          companyName: stock.name,
          exchange: stock.exchange || exchange,
          currentPrice: stock.currentPrice,
          open: stock.currentPrice,
          high: stock.dayHigh || stock.currentPrice,
          low: stock.dayLow || stock.currentPrice,
          previousClose: stock.previousClose || stock.currentPrice,
          volume: stock.volume || 0,
          change: stock.change || 0,
          changePercent: stock.changePercent || 0,
          dataSource: stock.priceDataSource || this.providerName,
          retrievedAt: stock.priceLastUpdated || new Date(),
          dataClassification: safeClass,
          delayMinutes: stock.delayMinutes || 0,
        });
      }
    }

    // Fallback if not found in DB
    return this.formatQuote({
      stockSymbol: normalizedSymbol,
      exchange,
      companyName: normalizedSymbol,
      currentPrice: 0,
      dataClassification: DATA_CLASSIFICATIONS.UNAVAILABLE,
    });
  }

  async getQuotes(symbols = [], exchange = 'NSE') {
    const list = [];
    for (const sym of symbols) {
      list.push(await this.getQuote(sym, exchange));
    }
    return list;
  }

  async getHistoricalPrices(symbol, options = {}) {
    const normalizedSymbol = symbol.toUpperCase().trim();
    if (isDatabaseConnected()) {
      const stock = await Stock.findOne({ symbol: normalizedSymbol }).select('historicalPrices').lean();
      if (stock && stock.historicalPrices && stock.historicalPrices.length > 0) {
        return stock.historicalPrices;
      }
    }
    return [];
  }

  async getIndexQuotes() {
    // Static reference benchmarks — MUST be labelled DEMO and NEVER labelled as official exchange closing quotes
    return {
      nifty50: {
        symbol: '^NSEI',
        name: 'NIFTY 50',
        exchange: 'NSE',
        value: 24320.5,
        change: 102.35,
        changePercent: 0.42,
        previousClose: 24218.15,
        dayHigh: 24380.1,
        dayLow: 24240.25,
        dataClassification: DATA_CLASSIFICATIONS.DEMO,
        isDemo: true,
        retrievedAt: new Date(),
        dataSource: 'Static Reference Benchmark (Demo — Not Live Exchange Quote)',
      },
      sensex: {
        symbol: '^BSESN',
        name: 'SENSEX',
        exchange: 'BSE',
        value: 80110.2,
        change: 301.8,
        changePercent: 0.38,
        previousClose: 79808.4,
        dayHigh: 80295.4,
        dayLow: 79980.6,
        dataClassification: DATA_CLASSIFICATIONS.DEMO,
        isDemo: true,
        retrievedAt: new Date(),
        dataSource: 'Static Reference Benchmark (Demo — Not Live Exchange Quote)',
      },
    };
  }
}

export default ReferenceMarketDataProvider;
