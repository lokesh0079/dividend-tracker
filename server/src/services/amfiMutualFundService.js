import axios from 'axios';
import MutualFund from '../models/MutualFund.js';
import distributedLockService, { generateOwnerId } from './distributedLockService.js';
import { parseStrictDate } from './corporateActionParser.js';
import { isDatabaseConnected } from '../config/db.js';

export const AMFI_NAV_URL = 'https://www.amfiindia.com/spages/NAVAll.txt';
export const AMFI_MF_LOCK_NAME = 'amfi_mutual_fund_nav_sync';

function normalizePlanType(rawPlan = '') {
  const p = String(rawPlan).toLowerCase();
  if (p.includes('direct')) return 'Direct';
  if (p.includes('regular')) return 'Regular';
  return 'Other';
}

function normalizeOptionType(rawOption = '', schemeName = '') {
  const text = `${rawOption} ${schemeName}`.toLowerCase();
  if (text.includes('growth')) return 'Growth';
  if (text.includes('idcw') || text.includes('dividend')) return 'IDCW';
  if (text.includes('bonus')) return 'Bonus';
  return 'Other';
}

function cleanIsin(val) {
  const s = String(val || '').trim().toUpperCase();
  if (!s || s === '-' || s === 'N.A.' || s === 'NA' || s.length < 10) return null;
  return s;
}

/**
 * Parses official AMFI India NAVAll.txt content into structured MutualFund records.
 * Header format:
 *   Scheme Code;ISIN Div Payout/ ISIN Growth;ISIN Div Reinvestment;Scheme Name;Plan;Option;Net Asset Value;Date
 * Category lines: Open Ended Schemes(...), Close Ended Schemes(...), Interval Fund Schemes(...)
 * AMC lines: e.g. "HDFC Mutual Fund", "Axis Mutual Fund"
 */
export function parseAmfiNavText(rawText = '') {
  if (!rawText || typeof rawText !== 'string') return [];

  const lines = rawText.split(/\r?\n/);
  let currentCategory = '';
  let currentAmc = '';
  const records = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (!line.includes(';')) {
      if (/^(Open Ended|Close Ended|Interval Fund)/i.test(line)) {
        currentCategory = line;
      } else if (!/^Scheme Code/i.test(line)) {
        currentAmc = line;
      }
      continue;
    }

    const cols = line.split(';').map((c) => c.trim());
    if (cols.length < 8) continue;
    if (/^Scheme Code$/i.test(cols[0])) continue;

    const [schemeCode, isinPrimaryRaw, isinReinvRaw, schemeName, planRaw, optionRaw, navRaw, dateRaw] = cols;
    if (!schemeCode || !schemeName) continue;
    // Do not classify exchange-traded funds (ETFs) as mutual fund schemes
    if (/\bETF\b/i.test(schemeName) && !/fund\s*of\s*fund|\bfof\b/i.test(schemeName)) continue;

    const isinPrimary = cleanIsin(isinPrimaryRaw);
    const isinReinv = cleanIsin(isinReinvRaw);
    const isin = isinPrimary || isinReinv || null;

    const navNum = Number(navRaw);
    const nav = Number.isFinite(navNum) && navNum > 0 ? navNum : null;
    const { date: navDate } = parseStrictDate(dateRaw, 'NAV_DATE');

    records.push({
      schemeCode: String(schemeCode).trim(),
      isin,
      isinReinvestment: isinReinv,
      amcName: currentAmc || 'Unknown AMC',
      schemeName,
      schemeCategory: currentCategory || '',
      planType: normalizePlanType(planRaw || schemeName),
      optionType: normalizeOptionType(optionRaw, schemeName),
      nav,
      navDate,
      source: 'AMFI_INDIA',
      isActive: true,
    });
  }

  return records;
}

export class AmfiMutualFundService {
  constructor(options = {}) {
    this.httpClient = options.httpClient || axios;
    this.navUrl = options.navUrl || AMFI_NAV_URL;
    this.intervalMinutes = Number(options.intervalMinutes ?? process.env.AMFI_MF_SYNC_INTERVAL_MINUTES ?? 720);
    this.leaseDurationMs = Number(options.leaseDurationMs ?? 5 * 60 * 1000);
    this.isSyncing = false;
  }

  async syncFromAmfi({ ownerId = generateOwnerId('amfi_mf') } = {}) {
    if (!isDatabaseConnected()) {
      return { skipped: true, reason: 'DB_OFFLINE' };
    }
    if (this.isSyncing) {
      return { skipped: true, reason: 'SYNC_IN_PROGRESS' };
    }

    const lock = await distributedLockService.acquireLock(AMFI_MF_LOCK_NAME, ownerId, this.leaseDurationMs);
    if (!lock.acquired) {
      return { skipped: true, reason: 'LOCK_HELD' };
    }

    this.isSyncing = true;
    try {
      const response = await this.httpClient.get(this.navUrl, {
        timeout: 25000,
        responseType: 'text',
        validateStatus: () => true,
      });

      if (response.status < 200 || response.status >= 300 || typeof response.data !== 'string') {
        throw new Error(`AMFI NAV feed failed with HTTP ${response.status}`);
      }

      const parsed = parseAmfiNavText(response.data);
      if (parsed.length === 0) {
        return { skipped: false, parsedCount: 0, upsertedCount: 0, modifiedCount: 0 };
      }

      const now = new Date();
      let upsertedCount = 0;
      let modifiedCount = 0;
      const chunkSize = 1000;

      for (let i = 0; i < parsed.length; i += chunkSize) {
        const chunk = parsed.slice(i, i + chunkSize);
        const ops = chunk.map((rec) => ({
          updateOne: {
            filter: { schemeCode: rec.schemeCode },
            update: { $set: { ...rec, lastSyncedAt: now } },
            upsert: true,
          },
        }));
        const res = await MutualFund.bulkWrite(ops, { ordered: false });
        upsertedCount += res.upsertedCount || 0;
        modifiedCount += res.modifiedCount || 0;
      }

      return {
        skipped: false,
        parsedCount: parsed.length,
        upsertedCount,
        modifiedCount,
      };
    } finally {
      this.isSyncing = false;
      await distributedLockService.releaseLock(AMFI_MF_LOCK_NAME, ownerId).catch(() => {});
    }
  }
}

export const amfiMutualFundService = new AmfiMutualFundService();
export default amfiMutualFundService;
