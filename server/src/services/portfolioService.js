/**
 * Portfolio Service
 * Handles financial calculations for holdings, transaction ledger accounting (BUY/SELL,
 * weighted average cost basis, realized & unrealized P&L), asset allocation,
 * and cum-dividend / record-date dividend entitlement projections.
 */
import Portfolio from '../models/Portfolio.js';
import Dividend from '../models/Dividend.js';
import dividendService from './dividendService.js';
import marketDataService from './marketDataService.js';
import {
  parseDateOnly,
  toISODateString,
  determineCumDividendDate,
} from '../utils/tradingCalendar.js';

const ENTITLEMENT_DISCLAIMER =
  'Estimated entitlement is based on trade dates relative to cum-dividend and ex-dividend dates (T+1 settlement) and does not infer or guarantee actual demat ownership. Actual dividend eligibility and payment depend on beneficial ownership on the official record date, depository settlement, and company board/shareholder approval.';

export class PortfolioService {
  /**
   * Build unified chronological transaction list from portfolio.transactions
   * plus any unlinked legacy holdings (treated as BUY lots).
   */
  getEffectiveTransactions(portfolio) {
    const txs = (portfolio.transactions || []).map((t) => ({
      _id: t._id,
      stockSymbol: (t.stockSymbol || '').toUpperCase().trim(),
      companyName: t.companyName || t.stockSymbol,
      exchange: t.exchange || 'NSE',
      type: (t.type || 'BUY').toUpperCase(),
      quantity: Number(t.quantity),
      price: Number(t.price),
      transactionDate: t.transactionDate,
      notes: t.notes || '',
      linkedHoldingId: t.linkedHoldingId ? String(t.linkedHoldingId) : null,
      createdAt: t.createdAt || t.transactionDate || new Date(0),
    }));

    const linkedIds = new Set(
      txs.filter((t) => t.linkedHoldingId).map((t) => t.linkedHoldingId)
    );

    // Include any legacy/unlinked holdings as synthetic BUY transactions
    for (const h of portfolio.holdings || []) {
      if (!linkedIds.has(String(h._id))) {
        txs.push({
          _id: h._id,
          stockSymbol: (h.stockSymbol || '').toUpperCase().trim(),
          companyName: h.companyName || h.stockSymbol,
          exchange: h.exchange || 'NSE',
          type: 'BUY',
          quantity: Number(h.shares),
          price: Number(h.purchasePrice),
          transactionDate: h.purchaseDate,
          notes: h.notes || '',
          linkedHoldingId: String(h._id),
          createdAt: h.createdAt || h.purchaseDate || new Date(0),
          isSyntheticFromHolding: true,
        });
      }
    }

    // Sort chronologically: date asc, BUY before SELL on same day, then createdAt asc
    txs.sort((a, b) => {
      const da = parseDateOnly(a.transactionDate)?.getTime() ?? 0;
      const db = parseDateOnly(b.transactionDate)?.getTime() ?? 0;
      if (da !== db) return da - db;
      if (a.type !== b.type) return a.type === 'BUY' ? -1 : 1;
      return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
    });

    return txs;
  }

  /**
   * Compute weighted-average cost basis, remaining quantity, realized P&L,
   * and unrealized P&L for a single stock symbol from its chronological transactions.
   */
  computeSymbolLedger(symbol, symbolTransactions, quote) {
    let remainingQuantity = 0;
    let totalCostBasis = 0;
    let averageCostBasis = 0;
    let realizedPnL = 0;
    let totalBoughtQuantity = 0;
    let totalBoughtCost = 0;
    let totalSoldQuantity = 0;
    let totalSoldProceeds = 0;

    let companyName = quote?.companyName || symbol;
    let exchange = quote?.exchange || 'NSE';

    const enrichedTransactions = [];

    for (const tx of symbolTransactions) {
      if (tx.companyName) companyName = tx.companyName;
      if (tx.exchange) exchange = tx.exchange;

      let txRealizedPnL = 0;

      if (tx.type === 'BUY') {
        const cost = tx.quantity * tx.price;
        totalCostBasis += cost;
        remainingQuantity += tx.quantity;
        averageCostBasis = remainingQuantity > 0 ? totalCostBasis / remainingQuantity : 0;
        totalBoughtQuantity += tx.quantity;
        totalBoughtCost += cost;
      } else if (tx.type === 'SELL') {
        if (tx.quantity > remainingQuantity) {
          const err = new Error(
            `Cannot sell ${tx.quantity} shares of ${symbol}; only ${remainingQuantity} shares available on ${toISODateString(tx.transactionDate)}.`
          );
          err.code = 'INSUFFICIENT_SHARES';
          err.status = 400;
          throw err;
        }

        const costOfSold = tx.quantity * averageCostBasis;
        const proceeds = tx.quantity * tx.price;
        txRealizedPnL = Number((proceeds - costOfSold).toFixed(2));
        realizedPnL += txRealizedPnL;
        totalCostBasis -= costOfSold;
        remainingQuantity -= tx.quantity;

        if (remainingQuantity === 0) {
          totalCostBasis = 0;
          averageCostBasis = 0;
        }

        totalSoldQuantity += tx.quantity;
        totalSoldProceeds += proceeds;
      }

      enrichedTransactions.push({
        ...tx,
        realizedPnL: txRealizedPnL,
        runningQuantity: remainingQuantity,
        runningAvgCostBasis: Number(averageCostBasis.toFixed(2)),
      });
    }

    const roundedCostBasis = Number(totalCostBasis.toFixed(2));
    const roundedAvgCost = Number(averageCostBasis.toFixed(2));
    const roundedRealizedPnL = Number(realizedPnL.toFixed(2));

    const hasMarketQuote = Boolean(quote && quote.currentPrice > 0);
    const currentPrice = Number(hasMarketQuote ? quote.currentPrice : roundedAvgCost);
    const currentValue = Number((remainingQuantity * currentPrice).toFixed(2));
    const unrealizedPnL = Number((currentValue - roundedCostBasis).toFixed(2));
    const unrealizedPnLPercent =
      roundedCostBasis > 0
        ? Number(((unrealizedPnL / roundedCostBasis) * 100).toFixed(2))
        : 0;

    return {
      stockSymbol: symbol,
      companyName,
      exchange,
      remainingQuantity,
      averageCostBasis: roundedAvgCost,
      totalCostBasis: roundedCostBasis,
      currentPrice,
      currentValue,
      realizedPnL: roundedRealizedPnL,
      unrealizedPnL,
      unrealizedPnLPercent,
      totalBoughtQuantity,
      totalBoughtCost: Number(totalBoughtCost.toFixed(2)),
      totalSoldQuantity,
      totalSoldProceeds: Number(totalSoldProceeds.toFixed(2)),
      dataClassification: quote?.dataClassification || 'UNAVAILABLE',
      dataSource: quote?.dataSource || 'Official Reference Quote',
      priceLastUpdated: quote?.retrievedAt || new Date(),
      transactions: enrichedTransactions,
    };
  }

  /**
   * Calculate financial valuation for a single holding lot using verified market quote.
   * Never trusts client-supplied market prices!
   */
  evaluateHolding(holding, quote) {
    const shares = Number(holding.shares);
    const purchasePrice = Number(holding.purchasePrice);
    const currentPrice = Number(quote?.currentPrice > 0 ? quote.currentPrice : purchasePrice);

    const investedAmount = Number((shares * purchasePrice).toFixed(2));
    const currentValue = Number((shares * currentPrice).toFixed(2));
    const unrealizedPnL = Number((currentValue - investedAmount).toFixed(2));
    const pnlPercentage =
      investedAmount > 0
        ? Number(((unrealizedPnL / investedAmount) * 100).toFixed(2))
        : 0;

    return {
      holdingId: holding._id,
      _id: holding._id,
      stockSymbol: holding.stockSymbol,
      companyName: holding.companyName || quote?.companyName || holding.stockSymbol,
      exchange: holding.exchange || 'NSE',
      shares,
      quantity: shares,
      purchasePrice,
      purchaseDate: holding.purchaseDate,
      currentPrice,
      investedAmount,
      totalCost: investedAmount,
      currentValue,
      marketValue: currentValue,
      unrealizedPnL,
      pnlPercentage,
      unrealizedPnLPercent: pnlPercentage,
      dataClassification: quote?.dataClassification || 'UNAVAILABLE',
      dataSource: quote?.dataSource || 'Official Reference Quote',
      priceLastUpdated: quote?.retrievedAt || new Date(),
      notes: holding.notes || '',
    };
  }

  /**
   * Evaluate dividend entitlement using exchange trading calendar, cum-dividend date,
   * and T+1 record-date settlement rules.
   *
   * Supports:
   * - Single holding lot (`holding`)
   * - Full transaction history (`symbolTransactions`) for multiple BUYs and partial SELLs
   *
   * STRICT RULES:
   * 1. A purchase ON or AFTER the ex-dividend date is INELIGIBLE (must buy on or before cum-dividend date).
   * 2. Shares sold BEFORE the ex-dividend date (on or before cum-dividend date) are excluded.
   * 3. If exDividendDate, recordDate, or purchase/transaction dates are missing or inconsistent,
   *    status is marked 'Pending Verification'.
   */
  evaluateEntitlement(holdingOrPosition, dividend, symbolTransactions = null) {
    const dps = Number(dividend.dividendPerShare || 0);
    const dateInfo = determineCumDividendDate(dividend);

    const basePayload = {
      dividendId: dividend._id,
      stockSymbol: dividend.stockSymbol || dividend.symbol,
      companyName: dividend.companyName,
      dividendType: dividend.dividendType,
      dividendPerShare: dps,
      announcementDate: dividend.announcementDate,
      exDividendDate: dividend.exDividendDate,
      recordDate: dividend.recordDate,
      paymentDate: dividend.paymentDate,
      cumDividendDate: dateInfo.cumDividendDate,
      settlementCycle: dateInfo.settlementCycle || 'T+1',
      financialYear: dividend.financialYear,
      disclaimer: ENTITLEMENT_DISCLAIMER,
    };

    // If corporate-action dates are missing or inconsistent -> Pending Verification
    if (!dateInfo.valid) {
      const held = symbolTransactions
        ? symbolTransactions.reduce(
            (acc, tx) => acc + (tx.type === 'BUY' ? tx.quantity : -tx.quantity),
            0
          )
        : Number(holdingOrPosition?.shares || holdingOrPosition?.quantity || 0);

      return {
        ...basePayload,
        holdingShares: Math.max(0, held),
        quantityHeld: Math.max(0, held),
        isEligible: false,
        isPendingVerification: true,
        eligibilityState: 'PENDING_VERIFICATION',
        eligibleShares: 0,
        estimatedPayout: 0,
        eligibilityStatus: 'Pending Verification',
        eligibilityReason: dateInfo.reason,
      };
    }

    const cumTime = dateInfo.cumDividendDate.getTime();
    const exTime = dateInfo.exDividendDate.getTime();
    const cumISO = toISODateString(dateInfo.cumDividendDate);
    const exISO = toISODateString(dateInfo.exDividendDate);
    const recISO = toISODateString(dateInfo.recordDate);

    // Transaction ledger mode (multiple BUYs / partial SELLs)
    if (Array.isArray(symbolTransactions) && symbolTransactions.length > 0) {
      let eligibleShares = 0;
      let totalCurrentShares = 0;
      let ineligibleAcquiredShares = 0;

      for (const tx of symbolTransactions) {
        const txDate = parseDateOnly(tx.transactionDate);
        if (!txDate) {
          return {
            ...basePayload,
            holdingShares: Math.max(0, totalCurrentShares),
            quantityHeld: Math.max(0, totalCurrentShares),
            isEligible: false,
            isPendingVerification: true,
            eligibilityState: 'PENDING_VERIFICATION',
            eligibleShares: 0,
            estimatedPayout: 0,
            eligibilityStatus: 'Pending Verification',
            eligibilityReason:
              'Transaction date is missing or invalid; dividend eligibility cannot be verified.',
          };
        }

        const delta = tx.type === 'BUY' ? tx.quantity : -tx.quantity;
        totalCurrentShares += delta;

        if (txDate.getTime() <= cumTime) {
          eligibleShares += delta;
        } else if (tx.type === 'BUY' && txDate.getTime() >= exTime) {
          ineligibleAcquiredShares += tx.quantity;
        }
      }

      eligibleShares = Math.max(0, eligibleShares);
      totalCurrentShares = Math.max(0, totalCurrentShares);

      if (eligibleShares > 0) {
        const estimatedPayout = Number((eligibleShares * dps).toFixed(2));
        const extraNote =
          ineligibleAcquiredShares > 0
            ? ` (${ineligibleAcquiredShares} shares acquired on/after ex-date ${exISO} excluded)`
            : '';

        return {
          ...basePayload,
          holdingShares: totalCurrentShares,
          quantityHeld: totalCurrentShares,
          isEligible: true,
          isPendingVerification: false,
          eligibilityState: 'ELIGIBLE',
          eligibleShares,
          estimatedPayout,
          eligibilityStatus: 'Eligible',
          eligibilityReason: `${eligibleShares} shares held prior to Ex-Dividend Date ${exISO} (on/before cum-dividend date ${cumISO}) for T+1 settlement by record date (${recISO})${extraNote}.`,
        };
      }

      return {
        ...basePayload,
        holdingShares: totalCurrentShares,
        quantityHeld: totalCurrentShares,
        isEligible: false,
        isPendingVerification: false,
        eligibilityState: 'INELIGIBLE',
        eligibleShares: 0,
        estimatedPayout: 0,
        eligibilityStatus: 'Ineligible',
        eligibilityReason: `Ineligible: Shares were acquired on or after Ex-Dividend Date (${exISO}); no entitlement on Record Date (${recISO}).`,
      };
    }

    // Single holding lot mode
    const shares = Number(holdingOrPosition?.shares || holdingOrPosition?.quantity || 0);
    const purchaseDate = parseDateOnly(holdingOrPosition?.purchaseDate);

    if (!purchaseDate) {
      return {
        ...basePayload,
        holdingShares: shares,
        quantityHeld: shares,
        isEligible: false,
        isPendingVerification: true,
        eligibilityState: 'PENDING_VERIFICATION',
        eligibleShares: 0,
        estimatedPayout: 0,
        eligibilityStatus: 'Pending Verification',
        eligibilityReason:
          'Purchase date is missing or invalid; dividend eligibility cannot be verified.',
      };
    }

    const pTime = purchaseDate.getTime();
    const isEligible = pTime <= cumTime; // Strictly before exDividendDate

    if (isEligible) {
      const estimatedPayout = Number((shares * dps).toFixed(2));
      return {
        ...basePayload,
        holdingShares: shares,
        quantityHeld: shares,
        isEligible: true,
        isPendingVerification: false,
        eligibilityState: 'ELIGIBLE',
        eligibleShares: shares,
        estimatedPayout,
        eligibilityStatus: 'Eligible',
        eligibilityReason: `Eligible: Purchased prior to Ex-Dividend Date (on/before cum-dividend date ${cumISO}) for T+1 record-date (${recISO}) ownership.`,
      };
    }

    const onExDate = pTime === exTime;
    return {
      ...basePayload,
      holdingShares: shares,
      quantityHeld: shares,
      isEligible: false,
      isPendingVerification: false,
      eligibilityState: 'INELIGIBLE',
      eligibleShares: 0,
      estimatedPayout: 0,
      eligibilityStatus: 'Ineligible',
      eligibilityReason: onExDate
        ? `Ineligible: Purchased ON Ex-Dividend Date (${exISO}); shares trade ex-dividend from this date.`
        : `Ineligible: Shares acquired after Ex-Dividend Date (${exISO}).`,
    };
  }

  /**
   * Generate comprehensive portfolio valuation, ledger accounting,
   * allocations, and dividend projections.
   */
  async getDetailedPortfolio(userId) {
    const portfolio = await Portfolio.findOneAndUpdate(
      { userId },
      {
        $setOnInsert: {
          userId,
          name: 'My Dividend Portfolio',
          holdings: [],
          transactions: [],
        },
      },
      { upsert: true, returnDocument: 'after' }
    );

    const holdings = portfolio.holdings || [];
    const effectiveTransactions = this.getEffectiveTransactions(portfolio);

    // Group transactions by symbol
    const txBySymbol = new Map();
    for (const tx of effectiveTransactions) {
      if (!txBySymbol.has(tx.stockSymbol)) {
        txBySymbol.set(tx.stockSymbol, []);
      }
      txBySymbol.get(tx.stockSymbol).push(tx);
    }

    const allSymbols = [...new Set([
      ...holdings.map((h) => h.stockSymbol),
      ...effectiveTransactions.map((t) => t.stockSymbol),
    ])];

    // 1. Fetch latest market quotes for all unique symbols from backend service
    const quotesMap = new Map();
    for (const sym of allSymbols) {
      const q = await marketDataService.getQuote(sym);
      quotesMap.set(sym, q);
    }

    // 2. Fetch published dividends for symbols using centralized publicQuery
    const publishedDividends =
      allSymbols.length > 0
        ? await Dividend.find(
            dividendService.publicQuery({ stockSymbol: { $in: allSymbols } })
          )
            .sort({ exDividendDate: 1 })
            .lean()
        : [];

    // 3. Compute per-symbol ledger positions (supports multiple BUYs & partial SELLs)
    const positions = [];
    const allEnrichedTransactions = [];

    for (const sym of allSymbols) {
      const symTxs = txBySymbol.get(sym) || [];
      const quote = quotesMap.get(sym);
      const ledger = this.computeSymbolLedger(sym, symTxs, quote);
      positions.push(ledger);
      allEnrichedTransactions.push(...ledger.transactions);
    }

    // Sort all enriched transactions newest first for display
    allEnrichedTransactions.sort((a, b) => {
      const db = parseDateOnly(b.transactionDate)?.getTime() ?? 0;
      const da = parseDateOnly(a.transactionDate)?.getTime() ?? 0;
      if (db !== da) return db - da;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });

    // 4. Evaluate individual holdings (backward compatible view)
    const evaluatedHoldings = holdings.map((h) => {
      const q = quotesMap.get(h.stockSymbol);
      return this.evaluateHolding(h, q);
    });

    // 5. Calculate portfolio totals from open positions
    let totalInvested = 0;
    let totalCurrentValue = 0;
    let totalRealizedPnL = 0;

    for (const pos of positions) {
      totalInvested += pos.totalCostBasis;
      totalCurrentValue += pos.currentValue;
      totalRealizedPnL += pos.realizedPnL;
    }

    totalInvested = Number(totalInvested.toFixed(2));
    totalCurrentValue = Number(totalCurrentValue.toFixed(2));
    totalRealizedPnL = Number(totalRealizedPnL.toFixed(2));

    const totalPnL = Number((totalCurrentValue - totalInvested).toFixed(2));
    const totalPnLPercentage =
      totalInvested > 0 ? Number(((totalPnL / totalInvested) * 100).toFixed(2)) : 0;

    // 6. Calculate stock allocations (%)
    const activePositions = positions.filter((p) => p.remainingQuantity > 0);
    const allocations = activePositions.map((pos) => {
      const pct =
        totalCurrentValue > 0
          ? Number(((pos.currentValue / totalCurrentValue) * 100).toFixed(2))
          : 0;
      pos.allocationPercent = pct;
      pos.allocationPercentage = pct;
      return {
        stockSymbol: pos.stockSymbol,
        companyName: pos.companyName,
        currentValue: pos.currentValue,
        allocationPercentage: pct,
        allocationPercent: pct,
      };
    });

    // Attach allocation % onto evaluatedHoldings as well
    for (const eh of evaluatedHoldings) {
      const pct =
        totalCurrentValue > 0
          ? Number(((eh.currentValue / totalCurrentValue) * 100).toFixed(2))
          : 0;
      eh.allocationPercent = pct;
      eh.allocationPercentage = pct;
    }

    // 7. Calculate upcoming dividend entitlements using transaction ledger
    const dividendEntitlements = [];
    let estimatedUpcomingPayout = 0;

    for (const div of publishedDividends) {
      const divSymbol = (div.stockSymbol || div.symbol || '').toUpperCase().trim();
      const symTxs = txBySymbol.get(divSymbol);
      if (symTxs && symTxs.length > 0) {
        const pos = positions.find((p) => p.stockSymbol === divSymbol);
        // Only evaluate if user has or had shares in this symbol
        if (pos && (pos.remainingQuantity > 0 || symTxs.length > 0)) {
          const ent = this.evaluateEntitlement(pos, div, symTxs);
          // Skip completely closed positions that have 0 remaining AND 0 eligible shares
          if (pos.remainingQuantity > 0 || ent.eligibleShares > 0) {
            dividendEntitlements.push(ent);
            if (ent.isEligible) {
              estimatedUpcomingPayout += ent.estimatedPayout;
            }
          }
        }
      }
    }

    estimatedUpcomingPayout = Number(estimatedUpcomingPayout.toFixed(2));
    const dividendYieldOnCost =
      totalInvested > 0
        ? Number(((estimatedUpcomingPayout / totalInvested) * 100).toFixed(2))
        : 0;

    // Persist calculated totals back to Portfolio doc atomically
    await Portfolio.updateOne(
      { _id: portfolio._id },
      {
        $set: {
          totalInvestment: totalInvested,
          estimatedAnnualIncome: estimatedUpcomingPayout,
        },
      }
    );

    return {
      portfolioId: portfolio._id,
      name: portfolio.name,
      userId: portfolio.userId,
      summary: {
        totalInvested,
        currentValue: totalCurrentValue,
        currentMarketValue: totalCurrentValue,
        totalPnL,
        totalUnrealizedPnL: totalPnL,
        totalPnLPercentage,
        totalUnrealizedPnLPercent: totalPnLPercentage,
        totalRealizedPnL,
        estimatedUpcomingDividends: estimatedUpcomingPayout,
        dividendYieldOnCost,
        yieldOnCost: dividendYieldOnCost,
        totalHoldings: evaluatedHoldings.length,
        totalHoldingsCount: evaluatedHoldings.length,
        activePositionsCount: activePositions.length,
        totalTransactions: allEnrichedTransactions.length,
        pnlDisclosure: 'Gross P&L — excludes brokerage, STT, stamp duty, and taxes.',
      },
      holdings: evaluatedHoldings,
      positions: activePositions,
      allPositions: positions,
      transactions: allEnrichedTransactions,
      allocations,
      dividendEntitlements,
      entitlements: dividendEntitlements,
    };
  }
}

export const portfolioService = new PortfolioService();
export default portfolioService;
