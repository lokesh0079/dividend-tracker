import dotenv from 'dotenv';
import mongoose from 'mongoose';
import Stock from '../models/Stock.js';
import Portfolio from '../models/Portfolio.js';
import Dividend from '../models/Dividend.js';
import MarketPrice from '../models/MarketPrice.js';
import { syncUpstoxInstruments } from '../services/instrumentMasterSyncService.js';

dotenv.config();

/**
 * Migrates the Stock collection from single-field unique `symbol`
 * to compound `{ exchange, symbol }` uniqueness and search indexes.
 * Preserves all existing Stock._id values and documents.
 */
export async function migrateStockCollectionIndexes() {
  const collection = Stock.collection;
  const existingIndexes = await collection.indexes();

  let droppedLegacyUniqueSymbolIndex = false;
  const legacyUniqueSymbol = existingIndexes.find(
    (idx) => idx.name === 'symbol_1' && idx.unique === true
  );
  if (legacyUniqueSymbol) {
    await collection.dropIndex('symbol_1');
    droppedLegacyUniqueSymbolIndex = true;
  }

  // Backfill normalizedName on existing documents without modifying _id
  const docsToBackfill = await Stock.find(
    { $or: [{ normalizedName: { $exists: false } }, { normalizedName: '' }, { normalizedName: null }] },
    { _id: 1, name: 1 }
  ).lean();

  let backfilledNormalizedNameCount = 0;
  if (docsToBackfill.length > 0) {
    const ops = docsToBackfill
      .filter((d) => d.name)
      .map((d) => ({
        updateOne: {
          filter: { _id: d._id },
          update: { $set: { normalizedName: d.name.trim().toLowerCase() } },
        },
      }));
    if (ops.length > 0) {
      const res = await Stock.bulkWrite(ops, { ordered: false });
      backfilledNormalizedNameCount = res.modifiedCount || 0;
    }
  }

  await Stock.syncIndexes();
  const indexes = await collection.indexes();

  return {
    droppedLegacyUniqueSymbolIndex,
    backfilledNormalizedNameCount,
    indexCount: indexes.length,
    indexNames: indexes.map((i) => i.name),
  };
}

/**
 * Checks all referencing collections for any references to candidate Stock documents.
 */
export async function findStockReferences(candidateStocks) {
  if (!candidateStocks || candidateStocks.length === 0) {
    return { unreferenced: [], referenced: [] };
  }

  const candidateIds = candidateStocks.map((s) => s._id);
  const candidateExSymSet = new Set(
    candidateStocks.map((s) => `${s.exchange}|${String(s.symbol).toUpperCase()}`)
  );

  // 1. Portfolio.holdings and Portfolio.transactions
  const portfolios = await Portfolio.find(
    {},
    {
      'holdings.stockSymbol': 1,
      'holdings.exchange': 1,
      'transactions.stockSymbol': 1,
      'transactions.exchange': 1,
    }
  ).lean();

  const referencedExSym = new Map();
  const addRef = (key, source) => {
    if (!candidateExSymSet.has(key)) return;
    if (!referencedExSym.has(key)) referencedExSym.set(key, new Set());
    referencedExSym.get(key).add(source);
  };

  for (const p of portfolios) {
    for (const h of p.holdings || []) {
      if (h.stockSymbol) {
        addRef(`${h.exchange || 'NSE'}|${h.stockSymbol.toUpperCase()}`, 'Portfolio.holdings');
      }
    }
    for (const t of p.transactions || []) {
      if (t.stockSymbol) {
        addRef(`${t.exchange || 'NSE'}|${t.stockSymbol.toUpperCase()}`, 'Portfolio.transactions');
      }
    }
  }

  // 2. Dividend.stockId and stockSymbol+exchange
  const dividends = await Dividend.find(
    {
      $or: [
        { stockId: { $in: candidateIds } },
        { stockSymbol: { $in: candidateStocks.map((s) => s.symbol) } },
      ],
    },
    { stockId: 1, stockSymbol: 1, exchange: 1 }
  ).lean();

  const referencedIds = new Map();
  const addIdRef = (idStr, source) => {
    if (!referencedIds.has(idStr)) referencedIds.set(idStr, new Set());
    referencedIds.get(idStr).add(source);
  };

  for (const d of dividends) {
    if (d.stockId) addIdRef(String(d.stockId), 'Dividend.stockId');
    if (d.stockSymbol && d.exchange) {
      addRef(`${d.exchange}|${d.stockSymbol.toUpperCase()}`, 'Dividend');
    }
  }

  // 3. MarketPrice
  const marketPrices = await MarketPrice.find(
    { stockSymbol: { $in: candidateStocks.map((s) => s.symbol) } },
    { stockSymbol: 1, exchange: 1 }
  ).lean();

  for (const mp of marketPrices) {
    if (mp.stockSymbol && mp.exchange) {
      addRef(`${mp.exchange}|${mp.stockSymbol.toUpperCase()}`, 'MarketPrice');
    }
  }

  // 4. Watchlist collection (if present)
  const db = mongoose.connection.db;
  const collections = await db.listCollections({ name: 'watchlists' }).toArray();
  if (collections.length > 0) {
    const watchlists = await db.collection('watchlists').find({}).toArray();
    for (const w of watchlists) {
      if (w.stockId) addIdRef(String(w.stockId), 'Watchlist');
      if (w.stockSymbol && w.exchange) {
        addRef(`${w.exchange}|${String(w.stockSymbol).toUpperCase()}`, 'Watchlist');
      }
      for (const item of w.items || []) {
        if (item?.stockId) addIdRef(String(item.stockId), 'Watchlist');
        if (item?.stockSymbol && item?.exchange) {
          addRef(`${item.exchange}|${String(item.stockSymbol).toUpperCase()}`, 'Watchlist');
        }
      }
    }
  }

  const unreferenced = [];
  const referenced = [];

  for (const stock of candidateStocks) {
    const idRefs = referencedIds.get(String(stock._id));
    const exSymRefs = referencedExSym.get(`${stock.exchange}|${String(stock.symbol).toUpperCase()}`);
    if (idRefs || exSymRefs) {
      const sources = new Set([...(idRefs || []), ...(exSymRefs || [])]);
      referenced.push({
        _id: stock._id,
        symbol: stock.symbol,
        exchange: stock.exchange,
        sources: [...sources],
      });
    } else {
      unreferenced.push(stock);
    }
  }

  return { unreferenced, referenced };
}

/**
 * Reference-safe rollback for Upstox-imported Stock documents.
 * Never deletes any Stock document that is referenced by Portfolio, Watchlist, Dividend, or MarketPrice.
 */
export async function rollbackUpstoxStockImport(options = {}) {
  const {
    dryRun = true,
    batchId = null,
    deactivateOnReference = false,
  } = options;

  const query = { isUpstoxImported: true };
  if (batchId) query.instrumentSyncBatchId = batchId;

  const candidates = await Stock.find(query, { _id: 1, symbol: 1, exchange: 1 }).lean();
  const { unreferenced, referenced } = await findStockReferences(candidates);

  if (dryRun) {
    return {
      dryRun: true,
      refused: referenced.length > 0 && !deactivateOnReference,
      totalCandidates: candidates.length,
      unreferencedCount: unreferenced.length,
      referencedCount: referenced.length,
      referencedDetails: referenced,
      deletedCount: 0,
      deactivatedCount: 0,
    };
  }

  // Refuse destructive rollback when references exist unless safe deactivation is explicitly enabled
  if (referenced.length > 0 && !deactivateOnReference) {
    return {
      dryRun: false,
      refused: true,
      reason: 'REFERENCED_STOCKS_EXIST',
      totalCandidates: candidates.length,
      unreferencedCount: unreferenced.length,
      referencedCount: referenced.length,
      referencedDetails: referenced,
      deletedCount: 0,
      deactivatedCount: 0,
    };
  }

  let deletedCount = 0;
  let deactivatedCount = 0;

  if (unreferenced.length > 0) {
    const unrefIds = unreferenced.map((s) => s._id);
    const delRes = await Stock.deleteMany({ _id: { $in: unrefIds } });
    deletedCount = delRes.deletedCount || 0;
  }

  if (referenced.length > 0 && deactivateOnReference) {
    const refIds = referenced.map((s) => s._id);
    const deactRes = await Stock.updateMany(
      { _id: { $in: refIds } },
      { $set: { isActive: false, isUpstoxImported: false } }
    );
    deactivatedCount = deactRes.modifiedCount || 0;
  }

  return {
    dryRun: false,
    refused: false,
    totalCandidates: candidates.length,
    unreferencedCount: unreferenced.length,
    referencedCount: referenced.length,
    referencedDetails: referenced,
    deletedCount,
    deactivatedCount,
  };
}

async function runCli() {
  const args = new Set(process.argv.slice(2));
  const uri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/dividend_tracker';
  await mongoose.connect(uri);
  console.log(`Connected to ${mongoose.connection.name}`);

  try {
    if (args.has('--rollback')) {
      const dryRun = !args.has('--apply');
      const deactivateOnReference = args.has('--deactivate-referenced');
      const result = await rollbackUpstoxStockImport({ dryRun, deactivateOnReference });
      console.log('ROLLBACK_RESULT:', JSON.stringify(result, null, 2));
      return;
    }

    const migration = await migrateStockCollectionIndexes();
    console.log('MIGRATION_RESULT:', JSON.stringify(migration, null, 2));

    if (args.has('--sync-bod')) {
      const syncResult = await syncUpstoxInstruments();
      console.log('BOD_SYNC_RESULT:', JSON.stringify(syncResult, null, 2));
    }
  } finally {
    await mongoose.disconnect();
  }
}

const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop());
if (isMain) {
  runCli().catch((err) => {
    console.error('Migration/Sync failed:', err);
    process.exit(1);
  });
}
