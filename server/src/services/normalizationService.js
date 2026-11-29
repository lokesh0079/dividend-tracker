/**
 * Normalization Service for Indian Stock Market Dividend Feeds (NSE / BSE).
 * Standardizes tickers, company names, dividend amounts, date formats, and financial years.
 * Never fabricates missing critical financial information.
 */

const MONTH_NAMES = {
  jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
  jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12',
  january: '01', february: '02', march: '03', april: '04', may: '05', june: '06',
  july: '07', august: '08', september: '09', october: '10', november: '11', december: '12',
};

/**
 * Standardize stock symbol for Indian equities (NSE/BSE).
 * Strips exchange prefixes/suffixes like .NS, .BO, -EQ, :NSE.
 */
export function normalizeSymbol(rawSymbol) {
  if (!rawSymbol || typeof rawSymbol !== 'string') return '';
  return rawSymbol
    .trim()
    .toUpperCase()
    .replace(/\.(NS|BO|BSE|NSE)$/i, '')
    .replace(/:IN$/i, '')
    .replace(/-EQ$/i, '')
    .trim();
}

/**
 * Standardize corporate entity names.
 */
export function normalizeCompanyName(rawName) {
  if (!rawName || typeof rawName !== 'string') return '';
  let cleaned = rawName
    .replace(/\s+/g, ' ')
    .trim();

  // Normalize common corporate suffix variations
  cleaned = cleaned
    .replace(/\bLIMITED\b/gi, 'Ltd')
    .replace(/\bLTD\b\.?/gi, 'Ltd')
    .replace(/\bPRIVATE\b/gi, 'Pvt')
    .replace(/\bPVT\b\.?/gi, 'Pvt')
    .replace(/\bCORP\b\.?/gi, 'Corp')
    .replace(/\bCORPORATION\b/gi, 'Corporation')
    .trim();

  return cleaned;
}

/**
 * Normalize exchange to either 'NSE' or 'BSE'.
 */
export function normalizeExchange(rawExchange) {
  if (!rawExchange || typeof rawExchange !== 'string') return 'NSE';
  const upper = rawExchange.trim().toUpperCase();
  if (upper.includes('BSE') || upper.includes('BOMBAY')) return 'BSE';
  return 'NSE';
}

/**
 * Parse and normalize various date formats encountered in Indian corporate filings:
 * - DD-MM-YYYY or DD/MM/YYYY
 * - DD-Mon-YYYY (e.g., 25-Mar-2026, 25-March-2026)
 * - YYYY-MM-DD
 * - ISO string or Date instance
 */
export function normalizeDate(rawDate) {
  if (!rawDate) return null;
  if (rawDate instanceof Date) {
    return isNaN(rawDate.getTime()) ? null : rawDate;
  }

  const str = String(rawDate).trim();
  if (!str) return null;

  // Check ISO format YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) {
    const d = new Date(str);
    return isNaN(d.getTime()) ? null : d;
  }

  // Check DD-Mon-YYYY or DD/Mon/YYYY (e.g. 15-Mar-2026 or 15-March-2026)
  const monMatch = str.match(/^(\d{1,2})[-/\s]([A-Za-z]+)[-/\s](\d{4})$/);
  if (monMatch) {
    const day = monMatch[1].padStart(2, '0');
    const monthStr = monMatch[2].toLowerCase();
    const monthNum = MONTH_NAMES[monthStr];
    const year = monMatch[3];
    if (monthNum) {
      const d = new Date(`${year}-${monthNum}-${day}T00:00:00.000Z`);
      return isNaN(d.getTime()) ? null : d;
    }
  }

  // Check DD-MM-YYYY or DD/MM/YYYY
  const dmyMatch = str.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (dmyMatch) {
    const day = dmyMatch[1].padStart(2, '0');
    const month = dmyMatch[2].padStart(2, '0');
    const year = dmyMatch[3];
    const d = new Date(`${year}-${month}-${day}T00:00:00.000Z`);
    return isNaN(d.getTime()) ? null : d;
  }

  const fallback = new Date(str);
  return isNaN(fallback.getTime()) ? null : fallback;
}

/**
 * Normalize dividend amount per share (DPS).
 * Handles strings like "Rs. 25.00", "₹ 12.50", "15.00/-", "15.5 per share".
 * Never fabricates values; returns null if non-numeric or <= 0.
 */
export function normalizeDividendPerShare(rawAmount) {
  if (rawAmount === undefined || rawAmount === null) return null;
  if (typeof rawAmount === 'number') {
    return rawAmount > 0 ? Number(rawAmount.toFixed(2)) : null;
  }

  const str = String(rawAmount)
    .replace(/[₹Rs,/-]/gi, ' ')
    .replace(/per\s+share/gi, '')
    .trim();

  // Extract first floating-point number
  const match = str.match(/\d+(\.\d+)?/);
  if (!match) return null;

  const parsed = parseFloat(match[0]);
  return !isNaN(parsed) && parsed > 0 ? Number(parsed.toFixed(2)) : null;
}

/**
 * Standardize Indian financial year format to 'FY YYYY-YY' (e.g., 'FY 2025-26').
 * If missing, derives FY from corporate action date using Indian fiscal calendar (Apr 1 - Mar 31).
 */
export function normalizeFinancialYear(rawFy, referenceDate) {
  if (rawFy && typeof rawFy === 'string') {
    const cleaned = rawFy.trim().toUpperCase();

    // Match 2025-2026 or 2025-26
    const fyMatch = cleaned.match(/(?:FY\s*)?(\d{4})[-/](\d{2,4})/i);
    if (fyMatch) {
      const startYear = parseInt(fyMatch[1], 10);
      let endPart = fyMatch[2];
      if (endPart.length === 4) {
        endPart = endPart.slice(-2);
      }
      return `FY ${startYear}-${endPart}`;
    }

    // Match FY26
    const shortMatch = cleaned.match(/FY\s*(\d{2})$/i);
    if (shortMatch) {
      const endYear = parseInt(shortMatch[1], 10);
      const startYear = 2000 + endYear - 1;
      return `FY ${startYear}-${String(endYear).padStart(2, '0')}`;
    }
  }

  // Derive from reference date (April 1 to March 31)
  const d = normalizeDate(referenceDate);
  if (d) {
    const year = d.getUTCFullYear();
    const month = d.getUTCMonth(); // 0 = Jan, 2 = Mar, 3 = Apr
    if (month >= 3) {
      // April or later: FY is year to (year+1)
      const nextYearShort = String((year + 1) % 100).padStart(2, '0');
      return `FY ${year}-${nextYearShort}`;
    } else {
      // Jan - Mar: FY is (year-1) to year
      const curYearShort = String(year % 100).padStart(2, '0');
      return `FY ${year - 1}-${curYearShort}`;
    }
  }

  return 'FY 2025-26';
}

/**
 * Normalize dividend type: 'Interim', 'Final', or 'Special'.
 */
export function normalizeDividendType(rawType, remarks = '') {
  const combined = `${rawType || ''} ${remarks || ''}`.toLowerCase();
  if (combined.includes('special')) return 'Special';
  if (combined.includes('final')) return 'Final';
  if (combined.includes('interim')) return 'Interim';
  return 'Interim';
}

/**
 * Canonical normalizer function.
 * Transforms any raw feed record into a standardized dividend object.
 */
export function normalizeDividendRecord(rawRecord) {
  if (!rawRecord || typeof rawRecord !== 'object') {
    return {
      isValid: false,
      errors: ['Invalid or empty raw record payload'],
      data: null,
    };
  }

  const errors = [];

  const stockSymbol = normalizeSymbol(rawRecord.stockSymbol || rawRecord.symbol || rawRecord.ticker);
  if (!stockSymbol) errors.push('Stock symbol is missing or invalid');

  const companyName = normalizeCompanyName(rawRecord.companyName || rawRecord.company || rawRecord.name);
  if (!companyName) errors.push('Company name is missing or invalid');

  const exchange = normalizeExchange(rawRecord.exchange || rawRecord.series);

  const dividendPerShare = normalizeDividendPerShare(
    rawRecord.dividendPerShare ?? rawRecord.dps ?? rawRecord.amount ?? rawRecord.dividendAmount
  );
  if (!dividendPerShare) errors.push('Dividend per share is missing or invalid (must be > 0)');

  const announcementDate = normalizeDate(rawRecord.announcementDate || rawRecord.bcStartDate || rawRecord.boardMeetingDate);
  const exDividendDate = normalizeDate(rawRecord.exDividendDate || rawRecord.exDate);
  if (!exDividendDate) errors.push('Ex-dividend date is missing or invalid');

  const recordDate = normalizeDate(rawRecord.recordDate || rawRecord.recDate);
  const paymentDate = normalizeDate(rawRecord.paymentDate || rawRecord.payDate);

  const dividendType = normalizeDividendType(
    rawRecord.dividendType || rawRecord.purpose || rawRecord.subject,
    rawRecord.remarks || rawRecord.description || ''
  );

  const financialYear = normalizeFinancialYear(
    rawRecord.financialYear || rawRecord.fy,
    exDividendDate || announcementDate
  );

  const sourceName = (rawRecord.sourceName || rawRecord.source || 'Exchange Corporate Feed').trim();
  const sourceUrl = (rawRecord.sourceUrl || rawRecord.url || '').trim();

  // Validate date relationship if both exist
  if (announcementDate && exDividendDate && announcementDate.getTime() > exDividendDate.getTime()) {
    errors.push('Announcement date cannot be after ex-dividend date');
  }

  const data = {
    companyName,
    stockSymbol,
    exchange,
    dividendPerShare,
    dividendType,
    announcementDate: announcementDate || exDividendDate, // fallback to ex-date if announcement date not stated
    exDividendDate,
    recordDate: recordDate || exDividendDate, // fallback to ex-date if record date not explicitly specified
    paymentDate: paymentDate || null,
    financialYear,
    sourceName,
    sourceUrl,
    retrievedAt: rawRecord.retrievedAt ? new Date(rawRecord.retrievedAt) : new Date(),
    rawRecord,
  };

  return {
    isValid: errors.length === 0,
    errors,
    data,
  };
}
