const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/**
 * Returns the current India Standard Time (UTC+05:30) calendar date parts
 * plus UTC-midnight Date objects representing that calendar day for date-only DB comparisons.
 */
export function getIstTodayParts(referenceDate = new Date()) {
  const shifted = new Date(referenceDate.getTime() + IST_OFFSET_MS);
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth() + 1;
  const day = shifted.getUTCDate();
  const isoDate = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const dayStartUtcOfCalendarDay = new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0));
  const dayEndUtcOfCalendarDay = new Date(Date.UTC(year, month - 1, day, 23, 59, 59, 999));
  return {
    year,
    month,
    day,
    isoDate,
    dayStartUtcOfCalendarDay,
    dayEndUtcOfCalendarDay,
  };
}

/**
 * Formats a stored date-only Date/ISO value to YYYY-MM-DD using UTC calendar date.
 */
export function toCalendarIsoDate(value) {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}

/**
 * Distinguishes UPCOMING, EX_DATE_TODAY, HISTORICAL, and CANCELLED relative to IST today.
 */
export function classifyDividendDatePhase(exDate, eventStatus = 'ACTIVE', referenceDate = new Date()) {
  if (eventStatus === 'CANCELLED') return 'CANCELLED';
  const exIso = toCalendarIsoDate(exDate);
  if (!exIso) return 'HISTORICAL';
  const { isoDate: istTodayIso } = getIstTodayParts(referenceDate);
  if (exIso > istTodayIso) return 'UPCOMING';
  if (exIso === istTodayIso) return 'EX_DATE_TODAY';
  return 'HISTORICAL';
}
