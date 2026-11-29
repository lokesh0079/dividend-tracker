import zlib from 'node:zlib';
import crypto from 'node:crypto';
import Stock from '../models/Stock.js';

export const UPSTOX_BOD_URLS = Object.freeze({
  NSE: 'https://assets.upstox.com/market-quote/instruments/exchange/NSE.json.gz',
  BSE: 'https://assets.upstox.com/market-quote/instruments/exchange/BSE.json.gz',
  SUSPENDED: 'https://assets.upstox.com/market-quote/instruments/exchange/suspended-instrument.json.gz',
});

const NSE_EQUITY_TYPES = new Set(['EQ', 'BE', 'BZ', 'SM', 'ST']);
const BSE_EQUITY_TYPES = new Set(['A', 'B', 'T', 'X', 'XT', 'Z', 'M', 'MT']);

/**
 * Returns true if the Upstox BOD record represents an NSE or BSE equity cash instrument.
 */
export function isEquityCashInstrument(item) {
  if (!item || typeof item !== 'object') return false;
  const symbol = (item.trading_symbol || '').trim();
  const isin = (item.isin || '').trim().toUpperCase();
  if (!symbol || !item.instrument_key) return false;

  if (item.exchange === 'NSE' && item.segment === 'NSE_EQ') {
    return NSE_EQUITY_TYPES.has(item.instrument_type) && (isin.startsWith('INE') || item.instrument_type === 'EQ');
  }
  if (item.exchange === 'BSE' && item.segment === 'BSE_EQ') {
    return BSE_EQUITY_TYPES.has(item.instrument_type) && isin.startsWith('INE');
  }
  return false;
}

async function downloadGzipJson(url, fetchFn = fetch) {
  const response = await fetchFn(url);
  if (!response.ok) {
    throw new Error(`Failed to download ${url}: HTTP ${response.status}`);
  }
  const arrayBuffer = await response.arrayBuffer();
  const buf = Buffer.from(arrayBuffer);
  // Support both gzipped and plain JSON buffers (useful in tests)
  const isGzip = buf.length >= 2 && buf[0] === 0x1f && buf[1] === 0x8b;
  const text = (isGzip ? zlib.gunzipSync(buf) : buf).toString('utf8');
  return JSON.parse(text);
}

/**
 * Synchronizes NSE, BSE, and Suspended equity instruments from Upstox BOD files
 * into the Stock collection while preserving existing Stock._id values and references.
 */
export async function syncUpstoxInstruments(options = {}) {
  const fetchFn = options.fetchFn || fetch;
  const urls = { ...UPSTOX_BOD_URLS, ...(options.urls || {}) };
  const batchId = options.batchId || `upstox_bod_${new Date().toISOString().slice(0, 10)}_${crypto.randomBytes(3).toString('hex')}`;
  const now = new Date();

  const [nseRaw, bseRaw, suspendedRaw] = options.datasets
    ? [options.datasets.nse || [], options.datasets.bse || [], options.datasets.suspended || []]
    : await Promise.all([
        downloadGzipJson(urls.NSE, fetchFn),
        downloadGzipJson(urls.BSE, fetchFn),
        downloadGzipJson(urls.SUSPENDED, fetchFn),
      ]);

  const suspendedSeriesKeySet = new Set();
  for (const item of suspendedRaw) {
    if (item?.exchange && item?.instrument_key && item?.trading_symbol && item?.instrument_type) {
      suspendedSeriesKeySet.add(
        `${item.exchange}|${item.instrument_key.trim()}|${item.trading_symbol.trim().toUpperCase()}|${item.instrument_type.trim()}`
      );
    }
  }

  // Filter and deduplicate by exchange|symbol and instrument_key
  const dedupedByExSymbol = new Map();
  const seenInstrumentKeys = new Set();
  let duplicatePayloadSkipped = 0;

  for (const raw of [...nseRaw, ...bseRaw]) {
    if (!isEquityCashInstrument(raw)) continue;
    const exchange = raw.exchange;
    const symbol = raw.trading_symbol.trim().toUpperCase();
    const instrumentKey = raw.instrument_key.trim();
    const isin = raw.isin ? raw.isin.trim().toUpperCase() : undefined;
    const exSymKey = `${exchange}|${symbol}`;

    if (dedupedByExSymbol.has(exSymKey) || seenInstrumentKeys.has(instrumentKey)) {
      duplicatePayloadSkipped += 1;
      continue;
    }

    const seriesKey = `${exchange}|${instrumentKey}|${symbol}|${String(raw.instrument_type).trim()}`;
    const isSuspended = suspendedSeriesKeySet.has(seriesKey);

    seenInstrumentKeys.add(instrumentKey);
    dedupedByExSymbol.set(exSymKey, {
      symbol,
      exchange,
      name: (raw.name || raw.short_name || symbol).trim(),
      normalizedName: (raw.name || raw.short_name || symbol).trim().toLowerCase(),
      isin,
      instrumentKey,
      segment: raw.segment,
      instrumentType: raw.instrument_type,
      securityType: raw.security_type || undefined,
      shortName: raw.short_name ? raw.short_name.trim() : undefined,
      exchangeToken: raw.exchange_token ? String(raw.exchange_token) : undefined,
      lotSize: Number(raw.lot_size) || 1,
      tickSize: Number(raw.tick_size) || 0.05,
      isSuspended,
      isActive: true,
    });
  }

  // Inspect existing Stock records for exact non-ambiguous mapping (never guess exchange)
  const existingStocks = await Stock.find(
    {},
    { _id: 1, symbol: 1, exchange: 1, isin: 1, instrumentKey: 1, isUpstoxImported: 1 }
  ).lean();

  const existingByExSym = new Map();
  const existingByExIsin = new Map();
  const ambiguousIds = [];

  for (const s of existingStocks) {
    if (s.exchange !== 'NSE' && s.exchange !== 'BSE') {
      ambiguousIds.push(s._id);
      continue;
    }
    if (s.symbol) {
      existingByExSym.set(`${s.exchange}|${s.symbol.toUpperCase()}`, s);
    }
    if (s.isin) {
      existingByExIsin.set(`${s.exchange}|${s.isin.toUpperCase()}`, s);
    }
  }

  if (ambiguousIds.length > 0) {
    await Stock.updateMany(
      { _id: { $in: ambiguousIds } },
      { $set: { mappingStatus: 'UNMAPPED_AMBIGUOUS' } }
    );
  }

  const bulkOps = [];
  let matchedExistingCount = 0;
  let newInsertCount = 0;
  let suspendedEquityCount = 0;

  for (const [exSymKey, inst] of dedupedByExSymbol.entries()) {
    if (inst.isSuspended) suspendedEquityCount += 1;

    const existing =
      existingByExSym.get(exSymKey) ||
      (inst.isin ? existingByExIsin.get(`${inst.exchange}|${inst.isin}`) : null);

    if (existing) {
      matchedExistingCount += 1;
      bulkOps.push({
        updateOne: {
          filter: { _id: existing._id },
          update: {
            $set: {
              name: inst.name,
              normalizedName: inst.normalizedName,
              isin: inst.isin,
              instrumentKey: inst.instrumentKey,
              segment: inst.segment,
              instrumentType: inst.instrumentType,
              securityType: inst.securityType,
              shortName: inst.shortName,
              exchangeToken: inst.exchangeToken,
              lotSize: inst.lotSize,
              tickSize: inst.tickSize,
              isSuspended: inst.isSuspended,
              isActive: true,
              mappingStatus: 'MAPPED',
              instrumentLastSyncedAt: now,
            },
          },
        },
      });
    } else {
      newInsertCount += 1;
      bulkOps.push({
        updateOne: {
          filter: { exchange: inst.exchange, symbol: inst.symbol },
          update: {
            $setOnInsert: {
              symbol: inst.symbol,
              exchange: inst.exchange,
              currentPrice: 0,
              previousClose: 0,
              dataClassification: 'UNAVAILABLE',
              priceDataSource: 'Upstox Instrument Master (Price Pending)',
              isUpstoxImported: true,
              instrumentSyncBatchId: batchId,
            },
            $set: {
              name: inst.name,
              normalizedName: inst.normalizedName,
              isin: inst.isin,
              instrumentKey: inst.instrumentKey,
              segment: inst.segment,
              instrumentType: inst.instrumentType,
              securityType: inst.securityType,
              shortName: inst.shortName,
              exchangeToken: inst.exchangeToken,
              lotSize: inst.lotSize,
              tickSize: inst.tickSize,
              isSuspended: inst.isSuspended,
              isActive: true,
              mappingStatus: 'MAPPED',
              instrumentLastSyncedAt: now,
            },
          },
          upsert: true,
        },
      });
    }
  }

  const CHUNK_SIZE = 1000;
  let upsertedCount = 0;
  let modifiedCount = 0;

  for (let i = 0; i < bulkOps.length; i += CHUNK_SIZE) {
    const chunk = bulkOps.slice(i, i + CHUNK_SIZE);
    const res = await Stock.bulkWrite(chunk, { ordered: false });
    upsertedCount += res.upsertedCount || 0;
    modifiedCount += res.modifiedCount || 0;
  }

  // Flag any legacy/existing NSE/BSE records that were not matched in BOD as UNMAPPED_AMBIGUOUS
  const unmappedLegacyResult = await Stock.updateMany(
    {
      isUpstoxImported: { $ne: true },
      instrumentKey: { $in: [null, ''] },
    },
    { $set: { mappingStatus: 'UNMAPPED_AMBIGUOUS' } }
  );

  const uniqueActiveIsins = new Set(
    [...dedupedByExSymbol.values()]
      .filter((i) => !i.isSuspended && i.isin)
      .map((i) => i.isin)
  ).size;

  return {
    batchId,
    totalDownloaded: nseRaw.length + bseRaw.length,
    nseDownloaded: nseRaw.length,
    bseDownloaded: bseRaw.length,
    suspendedFileCount: suspendedRaw.length,
    equityInstrumentsProcessed: dedupedByExSymbol.size,
    suspendedEquityCount,
    uniqueActiveIsins,
    duplicatePayloadSkipped,
    matchedExistingCount,
    newInsertCount,
    upsertedCount,
    modifiedCount,
    ambiguousExistingCount: ambiguousIds.length + (unmappedLegacyResult.modifiedCount || 0),
    syncedAt: now.toISOString(),
  };
}

export default {
  UPSTOX_BOD_URLS,
  isEquityCashInstrument,
  syncUpstoxInstruments,
};
