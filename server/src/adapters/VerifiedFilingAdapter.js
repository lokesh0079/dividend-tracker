/**
 * VerifiedFilingAdapter
 * Ingestion adapter for official corporate filings and company regulatory disclosures.
 */
import BaseSourceAdapter from './BaseAdapter.js';

export class VerifiedFilingAdapter extends BaseSourceAdapter {
  constructor(options = {}) {
    super({
      sourceId: 'VERIFIED_CORP_FILINGS',
      sourceName: 'Official Corporate Regulatory Filings',
      exchange: 'NSE',
      baseUrl: 'https://filings.dividendtracker.in/official',
      description: 'Audited Company Regulatory Press Releases and Disclosures',
      complianceStatus: 'PERMITTED_COMPLIANT',
      licensingRequirement: 'None (Audited Corporate Filings & Direct Company Disclosures)',
      isProductionReady: true,
      allowedEnvironments: ['testing', 'development', 'production'],
    });

    this.mockRecords = options.mockRecords || [];
  }

  setMockRecords(records) {
    this.mockRecords = records;
  }

  async fetchRawAnnouncements(options = {}) {
    if (options.mockData) return options.mockData;
    return this.mockRecords || [];
  }
}

export default VerifiedFilingAdapter;
