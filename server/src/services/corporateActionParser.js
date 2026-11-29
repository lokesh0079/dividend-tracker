import crypto from 'node:crypto';

const MONTH_MAP = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
  jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
};

/**
 * Parses ISO (YYYY-MM-DD), DD-MMM-YYYY, or DD/MM/YYYY date strings strictly without guessing.
 * Returns { date: Date | null, warning: string | null }.
 */
export function parseStrictDate(rawValue, fieldName) {
  if (rawValue === undefined || rawValue === null || String(rawValue).trim() === '') {
    return { date: null, warning: `MISSING_${fieldName}` };
  }

  const str = String(rawValue).trim();

  // ISO YYYY-MM-DD or full ISO timestamp
  const isoMatch = str.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T\s].*)?$/);
  if (isoMatch) {
    const [, y, m, d] = isoMatch;
    const dt = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
    if (
      dt.getUTCFullYear() === Number(y) &&
      dt.getUTCMonth() === Number(m) - 1 &&
      dt.getUTCDate() === Number(d)
    ) {
      return { date: dt, warning: null };
    }
    return { date: null, warning: `UNPARSEABLE_${fieldName}` };
  }

  // DD-MMM-YYYY (e.g. 15-Nov-2026)
  const dmyText = str.match(/^(\d{1,2})[-\s]([A-Za-z]{3})[-\s](\d{4})$/);
  if (dmyText) {
    const [, d, monStr, y] = dmyText;
    const month = MONTH_MAP[monStr.toLowerCase()];
    if (month !== undefined) {
      const dt = new Date(Date.UTC(Number(y), month, Number(d)));
      if (dt.getUTCDate() === Number(d) && dt.getUTCMonth() === month) {
        return { date: dt, warning: null };
      }
    }
    return { date: null, warning: `UNPARSEABLE_${fieldName}` };
  }

  // DD/MM/YYYY or DD-MM-YYYY
  const dmyNum = str.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmyNum) {
    const [, d, m, y] = dmyNum;
    const dt = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
    if (
      dt.getUTCFullYear() === Number(y) &&
      dt.getUTCMonth() === Number(m) - 1 &&
      dt.getUTCDate() === Number(d)
    ) {
      return { date: dt, warning: null };
    }
    return { date: null, warning: `UNPARSEABLE_${fieldName}` };
  }

  return { date: null, warning: `UNPARSEABLE_${fieldName}` };
}

/**
 * Normalizes Upstox `event_details` (which live API returns as an array of { name, value }
 * objects, or may be an object in fixtures) into a lowercase-keyed dictionary.
 */
export function normalizeEventDetailsMap(eventDetails) {
  if (!eventDetails) return {};
  if (Array.isArray(eventDetails)) {
    const map = {};
    for (const entry of eventDetails) {
      if (entry?.name) {
        map[String(entry.name).trim().toLowerCase()] = entry.value;
      }
    }
    return map;
  }
  if (typeof eventDetails === 'object') {
    const map = {};
    for (const [k, v] of Object.entries(eventDetails)) {
      map[String(k).trim().toLowerCase()] = v;
    }
    return map;
  }
  return {};
}

export function isDividendCorporateAction(raw) {
  if (!raw || typeof raw !== 'object') return false;
  const details = normalizeEventDetailsMap(raw.event_details);
  const text = [
    raw.name,
    raw.type,
    raw.purpose,
    details.type,
    details.purpose,
    details.description,
    details.details,
    details['dividend type'],
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  return text.includes('dividend');
}

export function parseDividendType(raw) {
  const details = normalizeEventDetailsMap(raw?.event_details);
  const text = [
    details['dividend type'],
    details.dividend_type,
    details.details,
    raw?.type,
    raw?.purpose,
    raw?.name,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  if (text.includes('special')) return 'SPECIAL';
  if (text.includes('interim')) return 'INTERIM';
  if (text.includes('final')) return 'FINAL';
  return 'UNKNOWN';
}

export function parseDividendAmount(raw) {
  const details = normalizeEventDetailsMap(raw?.event_details);
  const candidates = [
    raw?.amount,
    details.amount,
    details.dividend_amount,
  ];
  for (const val of candidates) {
    if (val !== undefined && val !== null && val !== '') {
      const num = Number(val);
      if (Number.isFinite(num) && num > 0) {
        return { amount: num, warning: null };
      }
    }
  }

  const purpose = String(raw?.purpose || details.purpose || details.details || '');
  const match = purpose.match(/(?:rs\.?|re\.?|inr|₹)\s*[-–:/]?\s*([0-9]+(?:\.[0-9]+)?)/i);
  if (match) {
    const num = Number(match[1]);
    if (Number.isFinite(num) && num > 0) {
      return { amount: num, warning: null };
    }
  }

  return { amount: null, warning: 'MISSING_DIVIDEND_AMOUNT' };
}

export function isCancelledAction(raw) {
  const details = normalizeEventDetailsMap(raw?.event_details);
  const statusText = [
    raw?.status,
    details.status,
    details.details,
    raw?.purpose,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  return (
    statusText.includes('cancel') ||
    statusText.includes('withdraw') ||
    statusText.includes('revoked')
  );
}

/**
 * Builds a stable providerEventKey for Upstox corporate actions so updates to
 * amount or slightly shifted dates update the existing event instead of duplicating it.
 */
export function buildProviderEventKey(isin, raw, exDate, dividendType) {
  const cleanIsin = String(isin || raw?.isin || '').toUpperCase().trim();
  const explicitId = raw?.event_id || raw?.id;
  if (explicitId) {
    return `${cleanIsin}|${String(explicitId).trim()}`;
  }

  const periodBucket = exDate
    ? `${exDate.getUTCFullYear()}-Q${Math.floor(exDate.getUTCMonth() / 3) + 1}`
    : crypto
        .createHash('sha1')
        .update(String(raw?.purpose || raw?.expiry_date || 'unknown').trim().toLowerCase())
        .digest('hex')
        .slice(0, 12);

  return `${cleanIsin}|DIVIDEND|${dividendType}|${periodBucket}`;
}

/**
 * Parses a single Upstox corporate-action item into normalized fields while preserving rawProviderPayload.
 */
export function parseUpstoxCorporateAction(raw, isinOverride = null) {
  if (!isDividendCorporateAction(raw)) return null;

  const isin = String(isinOverride || raw.isin || '').toUpperCase().trim();
  if (!isin) return null;

  const parseWarnings = [];
  const details = normalizeEventDetailsMap(raw.event_details);

  // Explicitly map Upstox expiry_date -> exDate
  const exParsed = parseStrictDate(
    raw.expiry_date ?? details['ex dividend date'] ?? details.ex_date ?? details.expiry_date,
    'EXPIRY_DATE'
  );
  if (exParsed.warning) parseWarnings.push(exParsed.warning);

  // Record date (from top-level or live event_details array)
  const recParsed = parseStrictDate(
    raw.record_date ?? details['record date'] ?? details.record_date,
    'RECORD_DATE'
  );
  if (recParsed.warning) parseWarnings.push(recParsed.warning);

  // Announcement date (from top-level or live event_details array)
  const annParsed = parseStrictDate(
    raw.announcement_date ?? details['announcement date'] ?? details.announcement_date ?? details.board_meeting_date,
    'ANNOUNCEMENT_DATE'
  );
  if (annParsed.warning) parseWarnings.push(annParsed.warning);

  const dividendType = parseDividendType(raw);
  const { amount: dividendAmount, warning: amtWarning } = parseDividendAmount(raw);
  if (amtWarning) parseWarnings.push(amtWarning);

  const cancelled = isCancelledAction(raw);
  const purpose = String(raw.purpose || details.details || details.purpose || raw.type || raw.name || '').trim();
  const providerEventKey = buildProviderEventKey(isin, raw, exParsed.date, dividendType);

  return {
    providerEventKey,
    isin,
    companyName: String(raw.company_name || details.company_name || '').trim(),
    source: 'UPSTOX_REPORTED',
    verificationStatus: 'PENDING_VERIFICATION',
    eventStatus: cancelled ? 'CANCELLED' : 'ACTIVE',
    dividendType,
    dividendAmount,
    exDate: exParsed.date,
    recordDate: recParsed.date,
    announcementDate: annParsed.date,
    purpose,
    parseWarnings,
    rawProviderPayload: raw,
  };
}

function sameDate(a, b) {
  const isoA = a ? new Date(a).toISOString().slice(0, 10) : null;
  const isoB = b ? new Date(b).toISOString().slice(0, 10) : null;
  return isoA === isoB;
}

/**
 * Compares an existing PersonalDividendEvent with a newly parsed payload.
 */
export function diffCorporateAction(existing, parsed) {
  const changedFields = [];

  if (!sameDate(existing.exDate, parsed.exDate)) changedFields.push('exDate');
  if (!sameDate(existing.recordDate, parsed.recordDate)) changedFields.push('recordDate');
  if (!sameDate(existing.announcementDate, parsed.announcementDate)) changedFields.push('announcementDate');
  if ((existing.dividendAmount ?? null) !== (parsed.dividendAmount ?? null)) changedFields.push('dividendAmount');
  if (existing.dividendType !== parsed.dividendType) changedFields.push('dividendType');
  if ((existing.purpose || '') !== (parsed.purpose || '')) changedFields.push('purpose');

  const becameCancelled = parsed.eventStatus === 'CANCELLED' && existing.eventStatus !== 'CANCELLED';
  if (becameCancelled) changedFields.push('eventStatus');

  const hasMeaningfulChange = changedFields.length > 0;
  let nextEventStatus = existing.eventStatus;
  if (becameCancelled) {
    nextEventStatus = 'CANCELLED';
  } else if (hasMeaningfulChange && existing.eventStatus !== 'CANCELLED') {
    nextEventStatus = 'UPDATED';
  }

  return {
    hasMeaningfulChange,
    changedFields,
    nextEventStatus,
    previousValues: {
      exDate: existing.exDate,
      recordDate: existing.recordDate,
      announcementDate: existing.announcementDate,
      dividendAmount: existing.dividendAmount,
      dividendType: existing.dividendType,
      purpose: existing.purpose,
      eventStatus: existing.eventStatus,
    },
  };
}

export default {
  parseStrictDate,
  isDividendCorporateAction,
  parseUpstoxCorporateAction,
  diffCorporateAction,
};
