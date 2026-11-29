/**
 * Indian Exchange Trading Calendar & Corporate Action Date Utility (NSE & BSE)
 *
 * Handles:
 * - Calendar date normalization (YYYY-MM-DD in UTC) to prevent timezone-offset bugs
 * - Weekend & NSE/BSE holiday awareness
 * - Cum-dividend date calculation (last trading day strictly before ex-dividend date)
 * - T+1 settlement & record-date ownership verification
 */

// Fixed & major Indian exchange holidays (NSE/BSE) for 2025-2027
const DEFAULT_EXCHANGE_HOLIDAYS = new Set([
  // 2025
  '2025-01-26', '2025-02-26', '2025-03-14', '2025-03-31', '2025-04-10',
  '2025-04-14', '2025-04-18', '2025-05-01', '2025-08-15', '2025-08-27',
  '2025-10-02', '2025-10-21', '2025-10-22', '2025-11-05', '2025-12-25',
  // 2026
  '2026-01-26', '2026-03-03', '2026-03-26', '2026-03-31', '2026-04-03',
  '2026-04-14', '2026-05-01', '2026-05-28', '2026-06-26', '2026-08-15',
  '2026-09-14', '2026-10-02', '2026-10-20', '2026-11-10', '2026-11-24',
  '2026-12-25',
  // 2027
  '2027-01-26', '2027-03-22', '2027-03-26', '2027-04-14', '2027-05-01',
  '2027-08-15', '2027-10-02', '2027-10-29', '2027-12-25',
]);

/**
 * Parse a Date or date string into a UTC-midnight Date object.
 * Returns null if input is missing or invalid.
 */
export function parseDateOnly(dateInput) {
  if (!dateInput) return null;
  if (typeof dateInput === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateInput.trim())) {
    const [y, m, d] = dateInput.trim().split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return isNaN(dt.getTime()) ? null : dt;
  }
  const d = new Date(dateInput);
  if (isNaN(d.getTime())) return null;
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

/**
 * Format a Date or date string to YYYY-MM-DD (UTC).
 */
export function toISODateString(dateInput) {
  const d = parseDateOnly(dateInput);
  if (!d) return null;
  return d.toISOString().slice(0, 10);
}

/**
 * Check if a given date is an NSE/BSE trading day (Mon-Fri, non-holiday).
 */
export function isTradingDay(dateInput, exchange = 'NSE', customHolidays = []) {
  const d = parseDateOnly(dateInput);
  if (!d) return false;
  const day = d.getUTCDay();
  if (day === 0 || day === 6) return false; // Sunday or Saturday

  const iso = d.toISOString().slice(0, 10);
  if (DEFAULT_EXCHANGE_HOLIDAYS.has(iso)) return false;
  if (Array.isArray(customHolidays) && customHolidays.includes(iso)) return false;

  return true;
}

/**
 * Find the most recent trading day strictly before the given date.
 */
export function getPreviousTradingDay(dateInput, exchange = 'NSE', customHolidays = []) {
  const d = parseDateOnly(dateInput);
  if (!d) return null;

  const cursor = new Date(d.getTime());
  for (let i = 0; i < 30; i++) {
    cursor.setUTCDate(cursor.getUTCDate() - 1);
    if (isTradingDay(cursor, exchange, customHolidays)) {
      return cursor;
    }
  }
  return null;
}

/**
 * Find the next trading day strictly after the given date.
 */
export function getNextTradingDay(dateInput, exchange = 'NSE', customHolidays = []) {
  const d = parseDateOnly(dateInput);
  if (!d) return null;

  const cursor = new Date(d.getTime());
  for (let i = 0; i < 30; i++) {
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    if (isTradingDay(cursor, exchange, customHolidays)) {
      return cursor;
    }
  }
  return null;
}

/**
 * Determine the applicable Cum-Dividend Date and validate corporate-action date integrity.
 *
 * Under Indian exchange rules (NSE/BSE, T+1 settlement):
 * - Ex-dividend date is the first trading day on which buyers do NOT receive the dividend.
 * - Cum-dividend date is the last trading day strictly before the ex-dividend date.
 * - Shares bought on or before cum-dividend date settle by T+1 (on or before record date,
 *   provided recordDate >= exDividendDate).
 */
export function determineCumDividendDate(dividend, customHolidays = []) {
  if (!dividend || !dividend.exDividendDate) {
    return {
      valid: false,
      cumDividendDate: null,
      exDividendDate: null,
      recordDate: null,
      reason: 'Ex-dividend date is missing; eligibility cannot be established.',
    };
  }

  const exDate = parseDateOnly(dividend.exDividendDate);
  if (!exDate) {
    return {
      valid: false,
      cumDividendDate: null,
      exDividendDate: null,
      recordDate: null,
      reason: 'Ex-dividend date is invalid; eligibility cannot be established.',
    };
  }

  if (!dividend.recordDate) {
    return {
      valid: false,
      cumDividendDate: null,
      exDividendDate: exDate,
      recordDate: null,
      reason: 'Record date is missing; beneficial ownership on record date cannot be verified.',
    };
  }

  const recDate = parseDateOnly(dividend.recordDate);
  if (!recDate) {
    return {
      valid: false,
      cumDividendDate: null,
      exDividendDate: exDate,
      recordDate: null,
      reason: 'Record date is invalid; beneficial ownership on record date cannot be verified.',
    };
  }

  // Record date must be on or after ex-dividend date (T+1: recordDate == exDate; T+2: recordDate > exDate)
  if (recDate.getTime() < exDate.getTime()) {
    return {
      valid: false,
      cumDividendDate: null,
      exDividendDate: exDate,
      recordDate: recDate,
      reason: 'Corporate action dates are inconsistent (record date precedes ex-dividend date).',
    };
  }

  // Use official exchange-published cum-dividend date whenever available
  if (dividend.cumDividendDate) {
    const officialCum = parseDateOnly(dividend.cumDividendDate);
    if (!officialCum || officialCum.getTime() >= exDate.getTime()) {
      return {
        valid: false,
        cumDividendDate: null,
        exDividendDate: exDate,
        recordDate: recDate,
        reason: 'Published cum-dividend date is invalid or not strictly before ex-dividend date.',
      };
    }
    return {
      valid: true,
      cumDividendDate: officialCum,
      exDividendDate: exDate,
      recordDate: recDate,
      settlementCycle: dividend.settlementType || 'Official Exchange Date',
      isOfficialCumDate: true,
      reason: null,
    };
  }

  // Exceptional settlement cases (e.g. T+0, T+2, or flagged exceptional) without official cum-dividend date
  const settlementType = String(dividend.settlementType || 'T+1').toUpperCase().trim();
  if (
    dividend.isExceptionalSettlement === true ||
    (settlementType !== 'T+1' && settlementType !== 'STANDARD')
  ) {
    return {
      valid: false,
      cumDividendDate: null,
      exDividendDate: exDate,
      recordDate: recDate,
      reason: `Exceptional settlement (${settlementType}) requires official exchange cum-dividend date; eligibility pending verification.`,
    };
  }

  const exchange = dividend.exchange || 'NSE';
  const cumDate = getPreviousTradingDay(exDate, exchange, customHolidays);
  if (!cumDate) {
    return {
      valid: false,
      cumDividendDate: null,
      exDividendDate: exDate,
      recordDate: recDate,
      reason: 'Could not determine cum-dividend trading date from exchange calendar.',
    };
  }

  return {
    valid: true,
    cumDividendDate: cumDate,
    exDividendDate: exDate,
    recordDate: recDate,
    settlementCycle: 'T+1',
    reason: null,
  };
}

/**
 * Returns true only during Indian regular equity trading hours
 * (09:15 AM to 03:30 PM IST on Mon-Fri non-holiday trading days).
 */
export function isIndianMarketOpenNow(currentDate = new Date()) {
  const istOffsetMinutes = 330;
  const utcMs = currentDate.getTime() + currentDate.getTimezoneOffset() * 60000;
  const istDate = new Date(utcMs + istOffsetMinutes * 60000);

  const iso = `${istDate.getFullYear()}-${String(istDate.getMonth() + 1).padStart(2, '0')}-${String(istDate.getDate()).padStart(2, '0')}`;
  if (!isTradingDay(iso)) return false;

  const minuteOfDay = istDate.getHours() * 60 + istDate.getMinutes();
  return minuteOfDay >= 9 * 60 + 15 && minuteOfDay < 15 * 60 + 30;
}

export default {
  parseDateOnly,
  toISODateString,
  isTradingDay,
  isIndianMarketOpenNow,
  getPreviousTradingDay,
  getNextTradingDay,
  determineCumDividendDate,
};
