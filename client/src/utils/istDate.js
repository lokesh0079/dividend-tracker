const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

export function getIstTodayParts(referenceDate = new Date()) {
  const shifted = new Date(referenceDate.getTime() + IST_OFFSET_MS);
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth() + 1; // 1-12
  const day = shifted.getUTCDate();
  const isoDate = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return { year, month, day, isoDate };
}

export function toCalendarIsoDate(value) {
  if (!value) return null;
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value)) {
    return value.slice(0, 10);
  }
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}

export function classifyDividendDatePhase(exDate, eventStatus = 'ACTIVE', referenceDate = new Date()) {
  if (eventStatus === 'CANCELLED') return 'CANCELLED';
  const exIso = toCalendarIsoDate(exDate);
  if (!exIso) return 'HISTORICAL';
  const { isoDate: istTodayIso } = getIstTodayParts(referenceDate);
  if (exIso > istTodayIso) return 'UPCOMING';
  if (exIso === istTodayIso) return 'EX_DATE_TODAY';
  return 'HISTORICAL';
}
