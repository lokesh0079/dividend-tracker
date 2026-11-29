/**
 * BseCorporateActionAdapter
 * Ingestion adapter for Bombay Stock Exchange (BSE) corporate announcements.
 */
import axios from 'axios';
import BaseSourceAdapter from './BaseAdapter.js';

export class BseCorporateActionAdapter extends BaseSourceAdapter {
  constructor(options = {}) {
    const isLicensed = Boolean(
      process.env.BSE_DATA_LICENSE_KEY || process.env.BSE_ENTERPRISE_FEED_URL
    );

    super({
      sourceId: 'BSE_CORP_ACTIONS',
      sourceName: 'BSE Corporate Announcements Feed',
      exchange: 'BSE',
      baseUrl:
        process.env.BSE_ENTERPRISE_FEED_URL ||
        'https://api.bseindia.com/BseIndiaAPI/api/CorporateAction/w',
      description:
        'Bombay Stock Exchange Corporate Actions Feed (Web Portal Endpoint / Licensed Feed)',
      complianceStatus: isLicensed
        ? 'LICENSED_PERMITTED'
        : 'UNAUTHORIZED_TERMS_RESTRICTED',
      licensingRequirement:
        'Requires commercial market data licensing agreement with BSE Ltd (BSE Data Licensing). Automated querying or downstream redistribution of public bseindia.com web endpoints without contract is restricted by BSE Terms of Use.',
      isProductionReady: isLicensed,
      allowedEnvironments: isLicensed
        ? ['testing', 'development', 'production']
        : ['testing', 'development'],
    });

    this.mockRecords = options.mockRecords || null;
    this.timeout = options.timeout || 8000;
    this.isLicensed = isLicensed;

    if (!this.isLicensed && process.env.NODE_ENV === 'production') {
      this.isAvailable = false;
      this.lastError =
        'Disabled for production synchronization: BSE Data Licensing contract required.';
    }
  }

  setMockRecords(records) {
    this.mockRecords = records;
  }

  parseBsePurpose(purpose = '') {
    const text = String(purpose).trim();

    let dividendType = 'Final';
    if (/special/i.test(text)) dividendType = 'Special';
    else if (/interim/i.test(text)) dividendType = 'Interim';
    else if (/final/i.test(text)) dividendType = 'Final';

    const amountMatch = text.match(/(?:RS\.?|INR|₹)?\s*(\d+(?:\.\d+)?)/i);
    const dividendPerShare = amountMatch ? parseFloat(amountMatch[1]) : null;

    return {
      dividendType,
      dividendPerShare,
    };
  }

  async fetchRawAnnouncements(options = {}) {
    if (options.mockData) return options.mockData;
    if (this.mockRecords) return this.mockRecords;

    // Production Compliance Gate
    if (!this.isLicensed && (process.env.NODE_ENV === 'production' || !process.env.ALLOW_UNLICENSED_EXCHANGE_FEEDS)) {
      const complianceError = new Error(
        'Compliance Gate: Live automated synchronization for BSE Corporate Announcements is disabled. Accessing bseindia.com endpoints without a commercial agreement violates BSE Terms of Use. To enable, configure BSE_DATA_LICENSE_KEY or use official verified filings.'
      );
      complianceError.code = 'COMPLIANCE_RESTRICTION';
      throw complianceError;
    }

    try {
      const response = await axios.get(this.baseUrl, {
        timeout: this.timeout,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
          Accept: 'application/json, text/plain, */*',
          Referer: 'https://www.bseindia.com/corporates/corporate_act.aspx',
          ...(process.env.BSE_DATA_LICENSE_KEY
            ? { 'X-BSE-API-KEY': process.env.BSE_DATA_LICENSE_KEY }
            : {}),
        },
      });

      const rawList = Array.isArray(response.data) ? response.data : response.data?.Table || [];

      const dividendList = rawList.filter((item) =>
        /dividend/i.test(item.Purpose || item.purpose || '')
      );

      return dividendList.map((item) => {
        const parsed = this.parseBsePurpose(item.Purpose || item.purpose);
        return {
          stockSymbol: item.Scrip_Code || item.Security_Name || item.scrip_cd,
          companyName: item.Scrip_Name || item.company_name || item.Security_Name,
          exchange: 'BSE',
          dividendPerShare: parsed.dividendPerShare,
          dividendType: parsed.dividendType,
          announcementDate: item.Bc_Start_Dt || item.bc_start_date || item.Ex_Date,
          exDividendDate: item.Ex_Date || item.ex_date,
          recordDate: item.Record_Date || item.record_date,
          paymentDate: item.Payment_Date || null,
          financialYear: null,
          sourceName: this.sourceName,
          sourceUrl: 'https://www.bseindia.com/corporates/corporate_act.aspx',
          remarks: item.Purpose || '',
        };
      });
    } catch (error) {
      if (options.allowFallback && this.fallbackData) {
        return this.fallbackData;
      }
      throw new Error(`BSE corporate actions retrieval failed: ${error.message}`);
    }
  }
}

export default BseCorporateActionAdapter;
