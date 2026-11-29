/**
 * BaseSourceAdapter
 * Modular contract for all exchange and financial data source adapters.
 */
import { normalizeDividendRecord } from '../services/normalizationService.js';

export class BaseSourceAdapter {
  constructor({
    sourceId,
    sourceName,
    exchange,
    baseUrl = '',
    description = '',
    complianceStatus = 'PERMITTED_COMPLIANT',
    licensingRequirement = 'None (Public / Verified Regulatory Disclosures)',
    isProductionReady = true,
    allowedEnvironments = ['testing', 'development', 'production'],
  }) {
    if (!sourceId || !sourceName) {
      throw new Error('Adapter must provide sourceId and sourceName');
    }
    this.sourceId = sourceId;
    this.sourceName = sourceName;
    this.exchange = exchange || 'NSE';
    this.baseUrl = baseUrl;
    this.description = description;
    this.complianceStatus = complianceStatus;
    this.licensingRequirement = licensingRequirement;
    this.isProductionReady = isProductionReady;
    this.allowedEnvironments = allowedEnvironments;
    this.isAvailable = true;
    this.lastHealthCheck = null;
    this.lastError = null;
  }

  /**
   * Health check to test source availability and compliance status.
   */
  async healthCheck() {
    this.lastHealthCheck = new Date();
    return {
      sourceId: this.sourceId,
      sourceName: this.sourceName,
      isAvailable: this.isAvailable,
      complianceStatus: this.complianceStatus,
      licensingRequirement: this.licensingRequirement,
      isProductionReady: this.isProductionReady,
      allowedEnvironments: this.allowedEnvironments,
      lastError: this.lastError,
      timestamp: this.lastHealthCheck,
    };
  }

  /**
   * Abstract method: Retrieve raw feed records from source.
   * @param {Object} options Options like limit, dateRange, mockPayload
   * @returns {Promise<Array<Object>>} Raw records
   */
  async fetchRawAnnouncements(options = {}) {
    throw new Error('fetchRawAnnouncements must be implemented by adapter subclass');
  }

  /**
   * Fetches raw records and applies normalization.
   * Separates valid records from malformed records.
   */
  async fetchAndNormalize(options = {}) {
    try {
      const rawRecords = await this.fetchRawAnnouncements(options);
      const retrievedAt = new Date();

      const normalizedRecords = [];
      const rejectedRecords = [];

      for (const raw of rawRecords) {
        const enriched = {
          ...raw,
          sourceName: this.sourceName,
          sourceUrl: raw.sourceUrl || this.baseUrl,
          exchange: raw.exchange || this.exchange,
          retrievedAt,
        };

        const result = normalizeDividendRecord(enriched);
        if (result.isValid) {
          normalizedRecords.push(result.data);
        } else {
          rejectedRecords.push({
            raw,
            errors: result.errors,
          });
        }
      }

      this.isAvailable = true;
      this.lastError = null;

      return {
        sourceId: this.sourceId,
        sourceName: this.sourceName,
        totalFetched: rawRecords.length,
        validCount: normalizedRecords.length,
        rejectedCount: rejectedRecords.length,
        normalizedRecords,
        rejectedRecords,
      };
    } catch (error) {
      this.isAvailable = false;
      this.lastError = error.message;
      throw error;
    }
  }
}

export default BaseSourceAdapter;
