/**
 * NseCorporateActionAdapter
 * Ingestion adapter for National Stock Exchange of India (NSE) corporate announcements.
 */
import axios from 'axios';
import BaseSourceAdapter from './BaseAdapter.js';

export class NseCorporateActionAdapter extends BaseSourceAdapter {
  constructor(options = {}) {
    const isLicensed = Boolean(
      process.env.NSE_DATA_LICENSE_KEY || process.env.NSE_ENTERPRISE_FEED_URL
    );

    super({
      sourceId: 'NSE_CORP_ACTIONS',
      sourceName: 'NSE Corporate Announcements Feed',
      exchange: 'NSE',
      baseUrl:
        process.env.NSE_ENTERPRISE_FEED_URL ||
        'https://www.nseindia.com/api/corporates-corporateActions',
      description:
        'National Stock Exchange of India Corporate Actions Feed (Web Portal Endpoint / Licensed Feed)',
      complianceStatus: isLicensed
        ? 'LICENSED_PERMITTED'
        : 'UNAUTHORIZED_TERMS_RESTRICTED',
      licensingRequirement:
        'Requires commercial data redistribution agreement with NSE Data & Analytics Ltd (DotEx). Automated querying of public nseindia.com web portal endpoints is prohibited by website Terms of Use.',
      isProductionReady: isLicensed,
      allowedEnvironments: isLicensed
        ? ['testing', 'development', 'production']
        : ['testing', 'development'],
    });

    this.mockRecords = options.mockRecords || null;
    this.timeout = options.timeout || 8000;
    this.isLicensed = isLicensed;

    // Production compliance enforcement:
    // When no commercial license is provided, disable live production network fetching
    if (!this.isLicensed && process.env.NODE_ENV === 'production') {
      this.isAvailable = false;
      this.lastError =
        'Disabled for production synchronization: NSE Data & Analytics license required.';
    }
  }

  /**
   * Set or override mock records for testing or offline development
   */
  setMockRecords(records) {
    this.mockRecords = records;
  }

  /**
   * Extract dividend details from NSE purpose/subject text.
   * Example purpose: "INTERIM DIVIDEND - RS 28 PER SHARE" or "DIVIDEND - RS 15.50/- PER SHARE"
   */
  parseNsePurpose(purpose = '') {
    const text = String(purpose).trim();

    let dividendType = 'Interim';
    if (/special/i.test(text)) dividendType = 'Special';
    else if (/final/i.test(text)) dividendType = 'Final';
    else if (/interim/i.test(text)) dividendType = 'Interim';

    // Extract amount
    const amountMatch = text.match(/(?:RS|INR|₹)?\s*(\d+(?:\.\d+)?)/i);
    const dividendPerShare = amountMatch ? parseFloat(amountMatch[1]) : null;

    return {
      dividendType,
      dividendPerShare,
    };
  }

  /**
   * Fetch announcements from NSE API or configured test mock.
   * Strictly enforces compliance gate in production.
   */
  async fetchRawAnnouncements(options = {}) {
    // 1. Mock data takes precedence for automated testing & offline development
    if (options.mockData) {
      return options.mockData;
    }
    if (this.mockRecords) {
      return this.mockRecords;
    }

    // 2. Production Compliance Gate:
    // Prevent unauthenticated / unlicensed automated querying of nseindia.com web portal
    if (!this.isLicensed && (process.env.NODE_ENV === 'production' || !process.env.ALLOW_UNLICENSED_EXCHANGE_FEEDS)) {
      const complianceError = new Error(
        'Compliance Gate: Live automated synchronization for NSE Corporate Announcements is disabled. Accessing nseindia.com web endpoints without a commercial agreement violates NSE Terms of Use. To enable, configure NSE_DATA_LICENSE_KEY or use official verified filings.'
      );
      complianceError.code = 'COMPLIANCE_RESTRICTION';
      throw complianceError;
    }

    // 3. Authorized channel or explicit exploratory sandbox
    try {
      const response = await axios.get(this.baseUrl, {
        timeout: this.timeout,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
          Accept: 'application/json, text/plain, */*',
          'Accept-Language': 'en-US,en;q=0.9',
          Referer: 'https://www.nseindia.com/companies-listing/corporate-filings-actions',
          ...(process.env.NSE_DATA_LICENSE_KEY
            ? { 'X-NSE-API-KEY': process.env.NSE_DATA_LICENSE_KEY }
            : {}),
        },
      });

      if (!Array.isArray(response.data)) {
        throw new Error('Unexpected response format from NSE corporate actions API');
      }

      // Filter only dividend corporate actions
      const dividendActions = response.data.filter((item) =>
        /dividend/i.test(item.purpose || item.subject || '')
      );

      return dividendActions.map((item) => {
        const parsed = this.parseNsePurpose(item.purpose || item.subject);
        return {
          stockSymbol: item.symbol || item.securityName,
          companyName: item.companyName || item.sm_name || item.symbol,
          exchange: 'NSE',
          dividendPerShare: parsed.dividendPerShare,
          dividendType: parsed.dividendType,
          announcementDate: item.an_dt || item.bcStartDate || item.exDate,
          exDividendDate: item.exDate,
          recordDate: item.recDate || item.recordDate,
          paymentDate: item.payDate || null,
          financialYear: item.financialYear || null,
          sourceName: this.sourceName,
          sourceUrl: 'https://www.nseindia.com/companies-listing/corporate-filings-actions',
          remarks: item.purpose || '',
        };
      });
    } catch (error) {
      if (options.allowFallback && this.fallbackData) {
        return this.fallbackData;
      }
      throw new Error(`NSE corporate actions retrieval failed: ${error.message}`);
    }
  }
}

export default NseCorporateActionAdapter;
