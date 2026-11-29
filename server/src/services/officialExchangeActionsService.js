import axios from 'axios';
import Stock from '../models/Stock.js';
import PersonalDividendEvent from '../models/PersonalDividendEvent.js';
import distributedLockService, { generateOwnerId } from './distributedLockService.js';
import corporateActionsScanner from './corporateActionsScanner.js';
import {
  parseStrictDate,
  parseDividendType,
  parseDividendAmount,
  isCancelledAction,
  buildProviderEventKey,
  diffCorporateAction,
} from './corporateActionParser.js';
import { isDatabaseConnected } from '../config/db.js';
import { getIstTodayParts } from '../utils/istDate.js';

export const OFFICIAL_CA_LOCK_NAME = 'official_exchange_corporate_actions_sync';
const BSE_CA_URL = 'https://api.bseindia.com/BseIndiaAPI/api/DefaultData/w';
const BSE_SOURCE_URL = 'https://www.bseindia.com/corporates/corporate_act.aspx';
const NSE_CA_URL = 'https://www.nseindia.com/api/corporates-corporateActions';
const NSE_SOURCE_URL = 'https://www.nseindia.com/companies-listing/corporate-filings-actions';

function cleanDash(val) {
  if (val === undefined || val === null) return null;
  const s = String(val).trim();
  if (!s || s === '-' || s.toLowerCase() === 'na' || s.toLowerCase() === 'n/a') return null;
  return s;
}

function formatYyyymmdd(date) {
  const d = new Date(date);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}${m}${day}`;
}

function formatDdMmYyyy(date) {
  const d = new Date(date);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${day}-${m}-${y}`;
}

export class OfficialExchangeActionsService {
  constructor(options = {}) {
    this.httpClient = options.httpClient || axios;
    this.intervalMinutes = Number(options.intervalMinutes ?? process.env.OFFICIAL_CA_INTERVAL_MINUTES ?? 30);
    this.lookaheadDays = Number(options.lookaheadDays ?? process.env.OFFICIAL_CA_LOOKAHEAD_DAYS ?? 90);
    this.leaseDurationMs = Number(options.leaseDurationMs ?? 5 * 60 * 1000);
    this.isSyncing = false;
  }

  async fetchBseUpcomingDividends(fromDate, toDate) {
    const response = await this.httpClient.get(BSE_CA_URL, {
      params: {
        Fdate: formatYyyymmdd(fromDate),
        Purposecode: 'P9',
        Tdate: formatYyyymmdd(toDate),
        ddlcategorys: 'E',
        ddlindustrys: '',
        scripcode: '',
        segment: 0,
        strSearch: 'S',
      },
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        Referer: BSE_SOURCE_URL,
        Origin: 'https://www.bseindia.com',
        Accept: 'application/json, text/plain, */*',
      },
      timeout: 12000,
      validateStatus: () => true,
    });

    if (response.status < 200 || response.status >= 300) {
      throw new Error(`BSE Corporate Actions API returned HTTP ${response.status}`);
    }

    const rows = Array.isArray(response.data) ? response.data : [];
    return rows.filter((item) => /dividend/i.test(String(item?.Purpose || '')));
  }

  async fetchNseUpcomingDividends(fromDate, toDate) {
    const response = await this.httpClient.get(NSE_CA_URL, {
      params: {
        index: 'equities',
        from_date: formatDdMmYyyy(fromDate),
        to_date: formatDdMmYyyy(toDate),
        subject: 'Dividend',
      },
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        Referer: NSE_SOURCE_URL,
        Accept: 'application/json, text/plain, */*',
      },
      timeout: 12000,
      validateStatus: () => true,
    });

    if (response.status < 200 || response.status >= 300) {
      throw new Error(`NSE Corporate Actions API returned HTTP ${response.status}`);
    }

    const rows = Array.isArray(response.data) ? response.data : [];
    return rows.filter((item) => /dividend/i.test(String(item?.subject || '')));
  }

  async resolveIsin({ exchange, symbol, isin }) {
    const cleanIsin = cleanDash(isin)?.toUpperCase();
    if (cleanIsin) {
      const byIsin = await Stock.findOne({ isin: cleanIsin, isActive: { $ne: false } }, { isin: 1 }).lean();
      if (byIsin?.isin) return byIsin.isin.toUpperCase();
      return cleanIsin;
    }

    const cleanSym = cleanDash(symbol)?.toUpperCase();
    if (!cleanSym) return null;

    const exact = await Stock.findOne(
      { symbol: cleanSym, exchange, isActive: { $ne: false }, isin: { $nin: [null, ''] } },
      { isin: 1 }
    ).lean();
    if (exact?.isin) return exact.isin.toUpperCase();

    const anyExchange = await Stock.findOne(
      { symbol: cleanSym, isActive: { $ne: false }, isin: { $nin: [null, ''] } },
      { isin: 1 }
    ).lean();
    return anyExchange?.isin ? anyExchange.isin.toUpperCase() : null;
  }

  normalizeBseRecord(raw, isin) {
    const purpose = String(raw?.Purpose || '').trim();
    const parseWarnings = [];

    const exParsed = parseStrictDate(cleanDash(raw?.Ex_date), 'EXPIRY_DATE');
    if (exParsed.warning) parseWarnings.push(exParsed.warning);

    const recParsed = parseStrictDate(cleanDash(raw?.RD_Date), 'RECORD_DATE');
    if (recParsed.warning) parseWarnings.push(recParsed.warning);

    const payParsed = parseStrictDate(cleanDash(raw?.payment_date), 'PAYMENT_DATE');
    const annParsed = parseStrictDate(cleanDash(raw?.BCRD_FROM), 'ANNOUNCEMENT_DATE');

    const dividendType = parseDividendType({ purpose });
    const { amount: dividendAmount, warning: amtWarning } = parseDividendAmount({ purpose });
    if (amtWarning) parseWarnings.push(amtWarning);

    const cancelled = isCancelledAction({ purpose });
    const scrip = cleanDash(raw?.scrip_code);

    return {
      providerEventKey: buildProviderEventKey(isin, { purpose }, exParsed.date, dividendType),
      isin,
      companyName: String(raw?.long_name || raw?.short_name || '').trim(),
      source: 'BSE_OFFICIAL',
      sourceReference: scrip ? `BSE Corporate Actions Feed (Scrip ${scrip})` : 'BSE Corporate Actions Feed',
      sourceUrl: BSE_SOURCE_URL,
      verificationStatus: 'PENDING_VERIFICATION',
      eventStatus: cancelled ? 'CANCELLED' : 'ACTIVE',
      dividendType,
      dividendAmount,
      exDate: exParsed.date,
      recordDate: recParsed.date,
      announcementDate: annParsed.date,
      paymentDate: payParsed.date,
      purpose,
      parseWarnings,
      rawProviderPayload: raw,
    };
  }

  normalizeNseRecord(raw, isin) {
    const purpose = String(raw?.subject || '').trim();
    const parseWarnings = [];

    const exParsed = parseStrictDate(cleanDash(raw?.exDate), 'EXPIRY_DATE');
    if (exParsed.warning) parseWarnings.push(exParsed.warning);

    const recParsed = parseStrictDate(cleanDash(raw?.recDate), 'RECORD_DATE');
    if (recParsed.warning) parseWarnings.push(recParsed.warning);

    const annParsed = parseStrictDate(cleanDash(raw?.caBroadcastDate), 'ANNOUNCEMENT_DATE');
    if (annParsed.warning) parseWarnings.push(annParsed.warning);

    const dividendType = parseDividendType({ purpose });
    const { amount: dividendAmount, warning: amtWarning } = parseDividendAmount({ purpose });
    if (amtWarning) parseWarnings.push(amtWarning);

    const cancelled = isCancelledAction({ purpose });
    const sym = cleanDash(raw?.symbol);

    return {
      providerEventKey: buildProviderEventKey(isin, { purpose }, exParsed.date, dividendType),
      isin,
      companyName: String(raw?.comp || sym || '').trim(),
      source: 'NSE_OFFICIAL',
      sourceReference: sym ? `NSE Corporate Actions Feed (${sym})` : 'NSE Corporate Actions Feed',
      sourceUrl: NSE_SOURCE_URL,
      verificationStatus: 'PENDING_VERIFICATION',
      eventStatus: cancelled ? 'CANCELLED' : 'ACTIVE',
      dividendType,
      dividendAmount,
      exDate: exParsed.date,
      recordDate: recParsed.date,
      announcementDate: annParsed.date,
      paymentDate: null,
      purpose,
      parseWarnings,
      rawProviderPayload: raw,
    };
  }

  async upsertNormalizedEvent(parsed) {
    if (!parsed?.isin || !parsed?.exDate) {
      return { action: 'skipped_incomplete' };
    }

    const { companyName, symbols } = await corporateActionsScanner._getSymbolsForIsin(parsed.isin);

    let existing = await PersonalDividendEvent.findOne({ providerEventKey: parsed.providerEventKey });
    if (!existing) {
      const minDate = new Date(parsed.exDate.getTime() - 45 * 86400000);
      const maxDate = new Date(parsed.exDate.getTime() + 45 * 86400000);
      existing = await PersonalDividendEvent.findOne({
        isin: parsed.isin,
        dividendType: parsed.dividendType,
        exDate: { $gte: minDate, $lte: maxDate },
      });
    }

    if (!existing) {
      const doc = await PersonalDividendEvent.create({
        ...parsed,
        companyName: parsed.companyName || companyName,
        symbols,
        verificationStatus: 'PENDING_VERIFICATION',
        revisionNumber: 1,
        revisionHistory: [],
      });
      await corporateActionsScanner._notifyUsersForIsin(parsed.isin, doc, false, []);
      return { action: 'created', doc };
    }

    const diff = diffCorporateAction(existing, parsed);
    if (!diff.hasMeaningfulChange) {
      existing.lastSeenAt = new Date();
      if (!existing.sourceReference && parsed.sourceReference) existing.sourceReference = parsed.sourceReference;
      if (!existing.sourceUrl && parsed.sourceUrl) existing.sourceUrl = parsed.sourceUrl;
      await existing.save();
      return { action: 'unchanged', doc: existing };
    }

    existing.revisionHistory.push({
      revisionNumber: existing.revisionNumber,
      changedAt: new Date(),
      changedFields: diff.changedFields,
      previousValues: diff.previousValues,
      previousRawPayload: existing.rawProviderPayload,
    });
    existing.revisionNumber += 1;
    existing.eventStatus = diff.nextEventStatus;
    existing.exDate = parsed.exDate;
    existing.recordDate = parsed.recordDate;
    existing.announcementDate = parsed.announcementDate ?? existing.announcementDate;
    existing.paymentDate = parsed.paymentDate ?? existing.paymentDate;
    existing.dividendAmount = parsed.dividendAmount;
    existing.dividendType = parsed.dividendType;
    existing.purpose = parsed.purpose;
    existing.parseWarnings = parsed.parseWarnings;
    existing.rawProviderPayload = parsed.rawProviderPayload;
    if (parsed.sourceReference) existing.sourceReference = parsed.sourceReference;
    if (parsed.sourceUrl) existing.sourceUrl = parsed.sourceUrl;
    existing.lastSeenAt = new Date();
    // Never auto-promote verificationStatus to VERIFIED
    await existing.save();

    await corporateActionsScanner._notifyUsersForIsin(parsed.isin, existing, true, diff.changedFields);
    return { action: 'updated', doc: existing };
  }

  async syncUpcomingDividends({ ownerId = generateOwnerId('official_ca') } = {}) {
    if (!isDatabaseConnected()) {
      return { skipped: true, reason: 'DB_OFFLINE' };
    }
    if (this.isSyncing) {
      return { skipped: true, reason: 'SYNC_IN_PROGRESS' };
    }

    const lock = await distributedLockService.acquireLock(OFFICIAL_CA_LOCK_NAME, ownerId, this.leaseDurationMs);
    if (!lock.acquired) {
      return { skipped: true, reason: 'LOCK_HELD' };
    }

    this.isSyncing = true;
    const { dayStartUtcOfCalendarDay } = getIstTodayParts();
    const fromDate = dayStartUtcOfCalendarDay;
    const toDate = new Date(fromDate.getTime() + this.lookaheadDays * 86400000);

    const summary = {
      skipped: false,
      bseFetched: 0,
      nseFetched: 0,
      created: 0,
      updated: 0,
      unchanged: 0,
      unresolvedIsin: 0,
      errors: [],
    };

    try {
      let bseRows = [];
      try {
        bseRows = await this.fetchBseUpcomingDividends(fromDate, toDate);
        summary.bseFetched = bseRows.length;
      } catch (err) {
        summary.errors.push(`BSE: ${err.message}`);
      }

      let nseRows = [];
      try {
        nseRows = await this.fetchNseUpcomingDividends(fromDate, toDate);
        summary.nseFetched = nseRows.length;
      } catch (err) {
        summary.errors.push(`NSE: ${err.message}`);
      }

      for (const raw of bseRows) {
        const isin = await this.resolveIsin({ exchange: 'BSE', symbol: raw?.short_name });
        if (!isin) {
          summary.unresolvedIsin += 1;
          continue;
        }
        const parsed = this.normalizeBseRecord(raw, isin);
        const res = await this.upsertNormalizedEvent(parsed);
        if (res.action === 'created') summary.created += 1;
        else if (res.action === 'updated') summary.updated += 1;
        else if (res.action === 'unchanged') summary.unchanged += 1;
      }

      for (const raw of nseRows) {
        const isin = await this.resolveIsin({ exchange: 'NSE', symbol: raw?.symbol, isin: raw?.isin });
        if (!isin) {
          summary.unresolvedIsin += 1;
          continue;
        }
        const parsed = this.normalizeNseRecord(raw, isin);
        const res = await this.upsertNormalizedEvent(parsed);
        if (res.action === 'created') summary.created += 1;
        else if (res.action === 'updated') summary.updated += 1;
        else if (res.action === 'unchanged') summary.unchanged += 1;
      }

      return summary;
    } finally {
      this.isSyncing = false;
      await distributedLockService.releaseLock(OFFICIAL_CA_LOCK_NAME, ownerId).catch(() => {});
    }
  }
}

export const officialExchangeActionsService = new OfficialExchangeActionsService();
export default officialExchangeActionsService;
