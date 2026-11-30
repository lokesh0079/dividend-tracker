/**
 * Distinguishes individual equity shares from Exchange-Traded Funds (ETFs)
 * and other fund-like exchange-traded products in the NSE/BSE instrument master.
 * Never classifies ETFs as open-ended Mutual Funds.
 */

export const ETF_SYMBOL_REGEX = /(?:ETF|IETF|BEES|GILT|GOLD|SILVER|LIQUID)$/i;
export const ETF_NAME_REGEX =
  /(?:\bETF\b|\bBEES\b|\bINDEX\s+FUND\b|\bGOLD\s+ETF\b|\bLIQUID\s+ETF\b|\bGILT\b|(?:HDFCAMC|ICICIPRAMC|SBIAMC|TATAAML|NIPPONAMC|MIRAEAMC|KOTAKMAMC|BIRLASLAMC|BFAM|UTIAMC|AXISAMC|DSPAMC)\s*-\s*)/i;

// Known listed AMC / financial companies whose names/symbols must remain SHARE
const LISTED_EQUITY_EXCEPTIONS = new Set([
  'HDFCAMC',
  'SBIFUNDS',
  'NAM-INDIA',
  'UTIAMC',
  'ABSLAMC',
  '1STCUS',
  'FUNDVISER',
]);

/**
 * Classifies a Stock document as 'SHARE' or 'ETF'.
 * @param {object} stock
 * @returns {'SHARE' | 'ETF'}
 */
export function classifyStockAssetCategory(stock) {
  if (!stock) return 'SHARE';
  const symbol = String(stock.symbol || '').toUpperCase().trim();
  const name = String(stock.name || '').trim();
  const instType = String(stock.instrumentType || '').toUpperCase().trim();

  if (instType === 'ETF') return 'ETF';
  if (LISTED_EQUITY_EXCEPTIONS.has(symbol)) return 'SHARE';

  if (ETF_SYMBOL_REGEX.test(symbol) || ETF_NAME_REGEX.test(name)) {
    return 'ETF';
  }

  return 'SHARE';
}

/**
 * Builds a MongoDB filter clause to exclude ETFs when querying equity SHARES only.
 */
export function buildEquitySharesOnlyFilter() {
  return {
    $and: [
      { instrumentType: { $ne: 'ETF' } },
      {
        $or: [
          { symbol: { $in: [...LISTED_EQUITY_EXCEPTIONS] } },
          {
            $and: [
              { symbol: { $not: ETF_SYMBOL_REGEX } },
              { name: { $not: ETF_NAME_REGEX } },
            ],
          },
        ],
      },
    ],
  };
}

export default {
  classifyStockAssetCategory,
  buildEquitySharesOnlyFilter,
};
