/**
 * Portfolio Controller
 * Enforces strict multi-tenant user isolation (req.user._id).
 * Supports holdings CRUD, transaction ledger (BUY/SELL), and dividend entitlement tracking.
 */
import mongoose from 'mongoose';
import Portfolio from '../models/Portfolio.js';
import Stock from '../models/Stock.js';
import User from '../models/User.js';
import portfolioService from '../services/portfolioService.js';
import notificationService from '../services/notificationService.js';
import { syncPriorityWsSubscriptions } from './watchlistController.js';
import { isDatabaseConnected } from '../config/db.js';

/**
 * Helper: ensure any legacy holdings in portfolio are materialized into transactions
 * before executing a SELL or ledger mutation.
 */
function materializeUnlinkedHoldings(portfolio) {
  const linkedIds = new Set(
    (portfolio.transactions || [])
      .filter((t) => t.linkedHoldingId)
      .map((t) => String(t.linkedHoldingId))
  );

  for (const h of portfolio.holdings || []) {
    if (!linkedIds.has(String(h._id))) {
      portfolio.transactions.push({
        stockSymbol: h.stockSymbol,
        companyName: h.companyName,
        exchange: h.exchange || 'NSE',
        type: 'BUY',
        quantity: h.shares,
        price: h.purchasePrice,
        transactionDate: h.purchaseDate,
        notes: h.notes || '',
        linkedHoldingId: h._id,
      });
    }
  }
}

/**
 * Helper: apply FIFO reduction on portfolio.holdings when a SELL transaction occurs
 */
function reduceHoldingsFIFO(portfolio, symbol, sellQty) {
  let remainingToSell = sellQty;
  const matching = portfolio.holdings
    .filter((h) => h.stockSymbol === symbol)
    .sort((a, b) => new Date(a.purchaseDate) - new Date(b.purchaseDate));

  for (const h of matching) {
    if (remainingToSell <= 0) break;
    if (h.shares <= remainingToSell) {
      remainingToSell -= h.shares;
      portfolio.holdings.pull({ _id: h._id });
    } else {
      h.shares -= remainingToSell;
      remainingToSell = 0;
    }
  }
}

/**
 * GET /api/portfolio
 * Retrieve current user's portfolio with market valuations, ledger positions, and dividend entitlements.
 */
export const getPortfolio = async (req, res, next) => {
  try {
    if (!isDatabaseConnected()) {
      return res.status(503).json({
        success: false,
        message: 'Database service is offline. Portfolio tracking unavailable.',
      });
    }

    const userId = req.user._id || req.user.id;
    const detailed = await portfolioService.getDetailedPortfolio(userId);

    return res.status(200).json({
      success: true,
      data: detailed,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/portfolio/holdings
 * Add a new stock holding (BUY lot) to user's portfolio.
 */
export const addHolding = async (req, res, next) => {
  try {
    if (!isDatabaseConnected()) {
      return res.status(503).json({
        success: false,
        message: 'Database service is offline.',
      });
    }

    const userId = req.user._id || req.user.id;
    const {
      stockSymbol,
      companyName,
      exchange = 'NSE',
      shares,
      purchasePrice,
      purchaseDate,
      notes = '',
    } = req.body;

    if (!stockSymbol || !stockSymbol.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Stock symbol is required.',
        code: 'VALIDATION_ERROR',
      });
    }

    const normalizedSymbol = stockSymbol.trim().toUpperCase();
    const rawShares = shares !== undefined ? shares : req.body.quantity;
    const numShares = Number(rawShares);
    const numPrice = Number(purchasePrice);

    if (isNaN(numShares) || numShares <= 0 || !Number.isInteger(numShares)) {
      return res.status(400).json({
        success: false,
        message: 'Shares must be a positive whole integer greater than 0.',
        code: 'VALIDATION_ERROR',
      });
    }

    if (isNaN(numPrice) || numPrice < 0) {
      return res.status(400).json({
        success: false,
        message: 'Purchase price must be a non-negative number.',
        code: 'VALIDATION_ERROR',
      });
    }

    const pDate = purchaseDate ? new Date(purchaseDate) : new Date();
    if (isNaN(pDate.getTime())) {
      return res.status(400).json({
        success: false,
        message: 'Invalid purchase date.',
        code: 'VALIDATION_ERROR',
      });
    }

    // Resolve company name if omitted
    let resolvedName = companyName ? companyName.trim() : '';
    if (!resolvedName) {
      const stock = await Stock.findOne({ symbol: normalizedSymbol });
      resolvedName = stock ? stock.name : normalizedSymbol;
    }

    let portfolio = await Portfolio.findOne({ userId });
    if (!portfolio) {
      portfolio = new Portfolio({
        userId,
        name: 'My Dividend Portfolio',
        holdings: [],
        transactions: [],
      });
    }

    const normalizedExchange = exchange.toUpperCase() === 'BSE' ? 'BSE' : 'NSE';
    const trimmedNotes = notes.trim();

    portfolio.holdings.push({
      stockSymbol: normalizedSymbol,
      companyName: resolvedName,
      exchange: normalizedExchange,
      shares: numShares,
      purchasePrice: numPrice,
      purchaseDate: pDate,
      notes: trimmedNotes,
    });

    const newHolding = portfolio.holdings[portfolio.holdings.length - 1];

    // Mirror as BUY transaction in ledger
    portfolio.transactions.push({
      stockSymbol: normalizedSymbol,
      companyName: resolvedName,
      exchange: normalizedExchange,
      type: 'BUY',
      quantity: numShares,
      price: numPrice,
      transactionDate: pDate,
      notes: trimmedNotes,
      linkedHoldingId: newHolding._id,
    });

    await portfolio.save();
    await syncPriorityWsSubscriptions();

    // Return freshly calculated portfolio
    const detailed = await portfolioService.getDetailedPortfolio(userId);

    return res.status(201).json({
      success: true,
      message: `Added ${numShares} shares of ${normalizedSymbol} to portfolio.`,
      data: detailed,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PUT /api/portfolio/holdings/:holdingId
 * Update an existing stock holding in user's portfolio.
 */
export const updateHolding = async (req, res, next) => {
  try {
    if (!isDatabaseConnected()) {
      return res.status(503).json({
        success: false,
        message: 'Database service is offline.',
      });
    }

    const userId = req.user._id || req.user.id;
    const { holdingId } = req.params;
    const { shares, purchasePrice, purchaseDate, notes } = req.body;

    const portfolio = await Portfolio.findOne({ userId });
    if (!portfolio) {
      return res.status(404).json({
        success: false,
        message: 'Portfolio not found.',
        code: 'NOT_FOUND',
      });
    }

    const holding = portfolio.holdings.id(holdingId);
    if (!holding) {
      return res.status(404).json({
        success: false,
        message: 'Holding record not found in user portfolio.',
        code: 'NOT_FOUND',
      });
    }

    const rawShares = shares !== undefined ? shares : req.body.quantity;
    if (rawShares !== undefined) {
      const numShares = Number(rawShares);
      if (isNaN(numShares) || numShares <= 0 || !Number.isInteger(numShares)) {
        return res.status(400).json({
          success: false,
          message: 'Shares must be a positive integer greater than 0.',
          code: 'VALIDATION_ERROR',
        });
      }
      holding.shares = numShares;
    }

    if (purchasePrice !== undefined) {
      const numPrice = Number(purchasePrice);
      if (isNaN(numPrice) || numPrice < 0) {
        return res.status(400).json({
          success: false,
          message: 'Purchase price cannot be negative.',
          code: 'VALIDATION_ERROR',
        });
      }
      holding.purchasePrice = numPrice;
    }

    if (purchaseDate !== undefined) {
      const pDate = new Date(purchaseDate);
      if (isNaN(pDate.getTime())) {
        return res.status(400).json({
          success: false,
          message: 'Invalid purchase date.',
          code: 'VALIDATION_ERROR',
        });
      }
      holding.purchaseDate = pDate;
    }

    if (notes !== undefined) {
      holding.notes = String(notes).trim();
    }

    // Sync linked BUY transaction if present
    const linkedTx = (portfolio.transactions || []).find(
      (t) => t.linkedHoldingId && String(t.linkedHoldingId) === String(holdingId)
    );
    if (linkedTx) {
      linkedTx.quantity = holding.shares;
      linkedTx.price = holding.purchasePrice;
      linkedTx.transactionDate = holding.purchaseDate;
      linkedTx.notes = holding.notes;
    }

    await portfolio.save();
    await syncPriorityWsSubscriptions();

    const detailed = await portfolioService.getDetailedPortfolio(userId);

    return res.status(200).json({
      success: true,
      message: `Holding for ${holding.stockSymbol} updated successfully.`,
      data: detailed,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * DELETE /api/portfolio/holdings/:holdingId
 * Remove a stock holding from user's portfolio.
 */
export const deleteHolding = async (req, res, next) => {
  try {
    if (!isDatabaseConnected()) {
      return res.status(503).json({
        success: false,
        message: 'Database service is offline.',
      });
    }

    const userId = req.user._id || req.user.id;
    const { holdingId } = req.params;

    const portfolio = await Portfolio.findOne({ userId });
    if (!portfolio) {
      return res.status(404).json({
        success: false,
        message: 'Portfolio not found.',
        code: 'NOT_FOUND',
      });
    }

    const holding = portfolio.holdings.id(holdingId);
    if (!holding) {
      return res.status(404).json({
        success: false,
        message: 'Holding record not found in user portfolio.',
        code: 'NOT_FOUND',
      });
    }

    const symbol = holding.stockSymbol;
    portfolio.holdings.pull({ _id: holdingId });

    // Remove linked BUY transaction if present
    const linkedTx = (portfolio.transactions || []).find(
      (t) => t.linkedHoldingId && String(t.linkedHoldingId) === String(holdingId)
    );
    if (linkedTx) {
      portfolio.transactions.pull({ _id: linkedTx._id });
    }

    await portfolio.save();
    await syncPriorityWsSubscriptions();

    const detailed = await portfolioService.getDetailedPortfolio(userId);

    return res.status(200).json({
      success: true,
      message: `Removed ${symbol} holding from portfolio.`,
      data: detailed,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/portfolio/transactions
 * List user's transaction ledger and per-symbol aggregated positions.
 */
export const getTransactions = async (req, res, next) => {
  try {
    if (!isDatabaseConnected()) {
      return res.status(503).json({
        success: false,
        message: 'Database service is offline.',
      });
    }

    const userId = req.user._id || req.user.id;
    const detailed = await portfolioService.getDetailedPortfolio(userId);

    return res.status(200).json({
      success: true,
      data: {
        transactions: detailed.transactions,
        positions: detailed.allPositions,
        summary: detailed.summary,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/portfolio/transactions
 * Record a BUY or SELL transaction in the user's portfolio ledger.
 * Strictly prevents selling more shares than the user owns.
 */
export const addTransaction = async (req, res, next) => {
  try {
    if (!isDatabaseConnected()) {
      return res.status(503).json({
        success: false,
        message: 'Database service is offline.',
      });
    }

    const userId = req.user._id || req.user.id;
    const {
      stockSymbol,
      companyName,
      exchange = 'NSE',
      type,
      quantity,
      price,
      transactionDate,
      notes = '',
    } = req.body;

    if (!stockSymbol || !stockSymbol.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Stock symbol is required.',
        code: 'VALIDATION_ERROR',
      });
    }

    const txType = String(type || '').trim().toUpperCase();
    if (txType !== 'BUY' && txType !== 'SELL') {
      return res.status(400).json({
        success: false,
        message: 'Transaction type must be BUY or SELL.',
        code: 'VALIDATION_ERROR',
      });
    }

    const numQty = Number(quantity !== undefined ? quantity : req.body.shares);
    if (isNaN(numQty) || numQty <= 0 || !Number.isInteger(numQty)) {
      return res.status(400).json({
        success: false,
        message: 'Quantity must be a positive whole integer greater than 0.',
        code: 'VALIDATION_ERROR',
      });
    }

    const numPrice = Number(price);
    if (isNaN(numPrice) || numPrice < 0) {
      return res.status(400).json({
        success: false,
        message: 'Transaction price must be a non-negative number.',
        code: 'VALIDATION_ERROR',
      });
    }

    const txDate = transactionDate ? new Date(transactionDate) : new Date();
    if (isNaN(txDate.getTime())) {
      return res.status(400).json({
        success: false,
        message: 'Invalid transaction date.',
        code: 'VALIDATION_ERROR',
      });
    }

    const normalizedSymbol = stockSymbol.trim().toUpperCase();
    const normalizedExchange = exchange.toUpperCase() === 'BSE' ? 'BSE' : 'NSE';

    let resolvedName = companyName ? companyName.trim() : '';
    if (!resolvedName) {
      const stock = await Stock.findOne({ symbol: normalizedSymbol });
      resolvedName = stock ? stock.name : normalizedSymbol;
    }

    let portfolio = await Portfolio.findOne({ userId });
    if (!portfolio) {
      portfolio = new Portfolio({
        userId,
        name: 'My Dividend Portfolio',
        holdings: [],
        transactions: [],
      });
    }

    // Ensure any unlinked legacy holdings are materialized into transactions
    materializeUnlinkedHoldings(portfolio);

    const newTx = {
      stockSymbol: normalizedSymbol,
      companyName: resolvedName,
      exchange: normalizedExchange,
      type: txType,
      quantity: numQty,
      price: numPrice,
      transactionDate: txDate,
      notes: String(notes).trim(),
      createdAt: new Date(),
    };

    // Validate chronological ledger for this symbol BEFORE saving (prevents overselling)
    const existingSymbolTxs = portfolioService
      .getEffectiveTransactions(portfolio)
      .filter((t) => t.stockSymbol === normalizedSymbol);

    const candidateTxs = [...existingSymbolTxs, newTx].sort((a, b) => {
      const da = new Date(a.transactionDate).setUTCHours(0, 0, 0, 0);
      const db = new Date(b.transactionDate).setUTCHours(0, 0, 0, 0);
      if (da !== db) return da - db;
      if (a.type !== b.type) return a.type === 'BUY' ? -1 : 1;
      return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
    });

    try {
      portfolioService.computeSymbolLedger(normalizedSymbol, candidateTxs, null);
    } catch (ledgerErr) {
      if (ledgerErr.code === 'INSUFFICIENT_SHARES') {
        return res.status(400).json({
          success: false,
          message: ledgerErr.message,
          code: 'INSUFFICIENT_SHARES',
        });
      }
      throw ledgerErr;
    }

    if (txType === 'BUY') {
      portfolio.holdings.push({
        stockSymbol: normalizedSymbol,
        companyName: resolvedName,
        exchange: normalizedExchange,
        shares: numQty,
        purchasePrice: numPrice,
        purchaseDate: txDate,
        notes: String(notes).trim(),
      });
      const addedHolding = portfolio.holdings[portfolio.holdings.length - 1];
      newTx.linkedHoldingId = addedHolding._id;
    } else {
      // SELL: reduce holdings FIFO to keep holdings view accurate
      reduceHoldingsFIFO(portfolio, normalizedSymbol, numQty);
    }

    portfolio.transactions.push(newTx);
    await portfolio.save();
    await syncPriorityWsSubscriptions();

    const detailed = await portfolioService.getDetailedPortfolio(userId);

    return res.status(201).json({
      success: true,
      message: `Recorded ${txType} of ${numQty} shares of ${normalizedSymbol} at ₹${numPrice}.`,
      data: detailed,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * DELETE /api/portfolio/transactions/:transactionId
 * Remove a transaction from the ledger (verifies remaining transactions stay valid).
 */
export const deleteTransaction = async (req, res, next) => {
  try {
    if (!isDatabaseConnected()) {
      return res.status(503).json({
        success: false,
        message: 'Database service is offline.',
      });
    }

    const userId = req.user._id || req.user.id;
    const { transactionId } = req.params;

    const portfolio = await Portfolio.findOne({ userId });
    if (!portfolio) {
      return res.status(404).json({
        success: false,
        message: 'Portfolio not found.',
        code: 'NOT_FOUND',
      });
    }

    const tx = portfolio.transactions.id(transactionId);
    if (!tx) {
      return res.status(404).json({
        success: false,
        message: 'Transaction not found in user portfolio.',
        code: 'NOT_FOUND',
      });
    }

    const symbol = tx.stockSymbol;

    // Simulate removal to verify no SELL becomes oversold
    const remainingSymbolTxs = portfolioService
      .getEffectiveTransactions(portfolio)
      .filter((t) => t.stockSymbol === symbol && String(t._id) !== String(transactionId));

    try {
      portfolioService.computeSymbolLedger(symbol, remainingSymbolTxs, null);
    } catch (ledgerErr) {
      if (ledgerErr.code === 'INSUFFICIENT_SHARES') {
        return res.status(400).json({
          success: false,
          message:
            'Cannot delete this BUY transaction because subsequent SELL transactions depend on these shares.',
          code: 'INSUFFICIENT_SHARES',
        });
      }
      throw ledgerErr;
    }

    if (tx.linkedHoldingId) {
      portfolio.holdings.pull({ _id: tx.linkedHoldingId });
    }
    portfolio.transactions.pull({ _id: transactionId });
    await portfolio.save();
    await syncPriorityWsSubscriptions();

    const detailed = await portfolioService.getDetailedPortfolio(userId);

    return res.status(200).json({
      success: true,
      message: `Deleted ${tx.type} transaction for ${symbol}.`,
      data: detailed,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/portfolio/dividends
 * Get dedicated dividend entitlement projections and timeline for held stocks.
 */
export const getPortfolioDividends = async (req, res, next) => {
  try {
    if (!isDatabaseConnected()) {
      return res.status(503).json({
        success: false,
        message: 'Database service is offline.',
      });
    }

    const userId = req.user._id || req.user.id;
    const detailed = await portfolioService.getDetailedPortfolio(userId);

    return res.status(200).json({
      success: true,
      data: {
        totalEstimatedPayout: detailed.summary.estimatedUpcomingDividends,
        summary: {
          totalEstimatedPayout: detailed.summary.estimatedUpcomingDividends,
          dividendYieldOnCost: detailed.summary.dividendYieldOnCost,
          totalEligibleDividends: detailed.dividendEntitlements.filter((d) => d.isEligible).length,
          pendingVerificationCount: detailed.dividendEntitlements.filter(
            (d) => d.isPendingVerification
          ).length,
        },
        entitlements: detailed.dividendEntitlements,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/portfolio/notifications
 * List user's portfolio notifications (upcoming dividends, date changes, data availability).
 */
export const getPortfolioNotifications = async (req, res, next) => {
  try {
    if (!isDatabaseConnected()) {
      return res.status(503).json({
        success: false,
        message: 'Database service is offline.',
      });
    }

    const userId = req.user._id || req.user.id;
    const { unreadOnly = 'false', refresh = 'true', page = 1, limit = 25 } = req.query;

    if (refresh === 'true') {
      await notificationService.generatePortfolioNotificationsForUser(userId);
    }

    const [feed, user] = await Promise.all([
      notificationService.getUserNotifications(userId, {
        unreadOnly: unreadOnly === 'true',
        page: Number(page),
        limit: Number(limit),
      }),
      User.findById(userId).select('notificationPreferences').lean(),
    ]);

    return res.status(200).json({
      success: true,
      data: {
        ...feed,
        preferences: user?.notificationPreferences || {
          upcomingDividends: true,
          dividendDateChanges: true,
          eligibilityChanges: true,
          dataAvailabilityAlerts: true,
        },
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PATCH /api/portfolio/notifications/:id/read
 * Mark a user's own notification as read (strictly scoped by userId).
 */
export const markPortfolioNotificationRead = async (req, res, next) => {
  try {
    const userId = req.user._id || req.user.id;
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid notification ID.',
        code: 'INVALID_ID',
      });
    }

    const updated = await notificationService.markUserNotificationRead(userId, id);
    if (!updated) {
      return res.status(404).json({
        success: false,
        message: 'Notification not found.',
        code: 'NOT_FOUND',
      });
    }

    return res.status(200).json({
      success: true,
      data: updated,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PATCH /api/portfolio/notifications/read-all
 * Mark all of the user's notifications as read.
 */
export const markAllPortfolioNotificationsRead = async (req, res, next) => {
  try {
    const userId = req.user._id || req.user.id;
    const result = await notificationService.markAllUserNotificationsRead(userId);
    return res.status(200).json({
      success: true,
      message: 'All portfolio notifications marked as read.',
      modifiedCount: result.modifiedCount || 0,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/portfolio/notifications/preferences
 * Get user's notification preferences.
 */
export const getNotificationPreferences = async (req, res, next) => {
  try {
    const userId = req.user._id || req.user.id;
    const user = await User.findById(userId).select('notificationPreferences').lean();
    return res.status(200).json({
      success: true,
      data: user?.notificationPreferences || {
        upcomingDividends: true,
        dividendDateChanges: true,
        eligibilityChanges: true,
        dataAvailabilityAlerts: true,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PUT /api/portfolio/notifications/preferences
 * Update user's notification preferences.
 */
export const updateNotificationPreferences = async (req, res, next) => {
  try {
    const userId = req.user._id || req.user.id;
    const {
      upcomingDividends,
      dividendDateChanges,
      eligibilityChanges,
      dataAvailabilityAlerts,
    } = req.body;

    const update = {};
    if (typeof upcomingDividends === 'boolean') {
      update['notificationPreferences.upcomingDividends'] = upcomingDividends;
    }
    if (typeof dividendDateChanges === 'boolean') {
      update['notificationPreferences.dividendDateChanges'] = dividendDateChanges;
    }
    if (typeof eligibilityChanges === 'boolean') {
      update['notificationPreferences.eligibilityChanges'] = eligibilityChanges;
    }
    if (typeof dataAvailabilityAlerts === 'boolean') {
      update['notificationPreferences.dataAvailabilityAlerts'] = dataAvailabilityAlerts;
    }

    const updatedUser = await User.findByIdAndUpdate(
      userId,
      { $set: update },
      { returnDocument: 'after' }
    ).select('notificationPreferences');

    return res.status(200).json({
      success: true,
      message: 'Notification preferences updated.',
      data: updatedUser.notificationPreferences,
    });
  } catch (error) {
    next(error);
  }
};
