/**
 * Ingestion Service
 * Handles corporate dividend ingestion, duplicate prevention, and conflict detection.
 * Enforces manual record precedence, draft defaults, and audit logging.
 */
import Dividend from '../models/Dividend.js';
import DividendConflict from '../models/DividendConflict.js';
import DividendAuditLog from '../models/DividendAuditLog.js';
import Stock from '../models/Stock.js';

function isSameDay(d1, d2) {
  if (!d1 && !d2) return true;
  if (!d1 || !d2) return false;
  const date1 = new Date(d1);
  const date2 = new Date(d2);
  return (
    date1.getUTCFullYear() === date2.getUTCFullYear() &&
    date1.getUTCMonth() === date2.getUTCMonth() &&
    date1.getUTCDate() === date2.getUTCDate()
  );
}

export class IngestionService {
  /**
   * Compare incoming normalized dividend with an existing record.
   * Returns list of conflicting fields.
   */
  detectFieldConflicts(existing, incoming) {
    const conflicts = [];

    // 1. Dividend Amount per share
    if (Math.abs(existing.dividendPerShare - incoming.dividendPerShare) > 0.001) {
      conflicts.push({
        field: 'dividendPerShare',
        existingValue: existing.dividendPerShare,
        incomingValue: incoming.dividendPerShare,
        description: `Dividend amount differs: existing is ₹${existing.dividendPerShare}, incoming is ₹${incoming.dividendPerShare}`,
      });
    }

    // 2. Dividend Type
    if (existing.dividendType !== incoming.dividendType) {
      conflicts.push({
        field: 'dividendType',
        existingValue: existing.dividendType,
        incomingValue: incoming.dividendType,
        description: `Dividend type differs: existing is ${existing.dividendType}, incoming is ${incoming.dividendType}`,
      });
    }

    // 3. Ex-Dividend Date
    if (!isSameDay(existing.exDividendDate, incoming.exDividendDate)) {
      conflicts.push({
        field: 'exDividendDate',
        existingValue: existing.exDividendDate,
        incomingValue: incoming.exDividendDate,
        description: `Ex-dividend date differs: existing is ${existing.exDividendDate?.toISOString()?.slice(0, 10)}, incoming is ${incoming.exDividendDate?.toISOString()?.slice(0, 10)}`,
      });
    }

    // 4. Record Date
    if (incoming.recordDate && !isSameDay(existing.recordDate, incoming.recordDate)) {
      conflicts.push({
        field: 'recordDate',
        existingValue: existing.recordDate,
        incomingValue: incoming.recordDate,
        description: `Record date differs: existing is ${existing.recordDate?.toISOString()?.slice(0, 10)}, incoming is ${incoming.recordDate?.toISOString()?.slice(0, 10)}`,
      });
    }

    // 5. Payment Date
    if (incoming.paymentDate && !isSameDay(existing.paymentDate, incoming.paymentDate)) {
      conflicts.push({
        field: 'paymentDate',
        existingValue: existing.paymentDate,
        incomingValue: incoming.paymentDate,
        description: `Payment date differs: existing is ${existing.paymentDate?.toISOString()?.slice(0, 10)}, incoming is ${incoming.paymentDate?.toISOString()?.slice(0, 10)}`,
      });
    }

    return conflicts;
  }

  /**
   * Determine primary conflict categorization.
   */
  classifyConflict(existing, conflicts) {
    if (existing.origin === 'Manual') {
      return 'MANUAL_RECORD_COLLISION';
    }
    if (conflicts.length === 1) {
      const field = conflicts[0].field;
      if (field === 'dividendPerShare') return 'AMOUNT_MISMATCH';
      if (field === 'dividendType') return 'TYPE_MISMATCH';
      if (['exDividendDate', 'recordDate', 'paymentDate'].includes(field)) return 'DATE_MISMATCH';
    }
    if (conflicts.every((c) => ['exDividendDate', 'recordDate', 'paymentDate'].includes(c.field))) {
      return 'DATE_MISMATCH';
    }
    return 'MULTIPLE_DIFFS';
  }

  /**
   * Ingest a single normalized dividend record.
   * - If exact duplicate exists: skip insertion.
   * - If conflict exists: preserve existing record, create DividendConflict for admin review.
   * - If new record: insert as Draft with origin='Automatic'.
   */
  async ingestRecord(normalizedData) {
    const {
      stockSymbol,
      companyName,
      exchange,
      dividendPerShare,
      dividendType,
      announcementDate,
      exDividendDate,
      recordDate,
      paymentDate,
      financialYear,
      sourceName,
      sourceUrl,
      rawRecord,
    } = normalizedData;

    // Search for potential existing record matching stock, financial year, and dividend type
    const query = {
      stockSymbol,
      financialYear,
      isArchived: { $ne: true },
    };

    const candidates = await Dividend.find(query);

    // Check if any candidate matches on ex-dividend date or dividend type
    let existingMatch = null;
    for (const candidate of candidates) {
      if (candidate.dividendType === dividendType || isSameDay(candidate.exDividendDate, exDividendDate)) {
        existingMatch = candidate;
        break;
      }
    }

    // 1. NEW ANNOUNCEMENT (No matching candidate found)
    if (!existingMatch) {
      // Find stock to link or get price
      const stock = await Stock.findOne({ symbol: stockSymbol });
      const currentPrice = stock ? stock.currentPrice : 0;
      let dividendYield = 0;
      if (currentPrice > 0 && dividendPerShare > 0) {
        dividendYield = Number(((dividendPerShare / currentPrice) * 100).toFixed(2));
      }

      const newDividend = new Dividend({
        stockId: stock ? stock._id : undefined,
        companyName,
        stockSymbol,
        exchange,
        currentPrice,
        dividendPerShare,
        dividendYield,
        dividendType,
        announcementDate: announcementDate || exDividendDate,
        exDividendDate,
        recordDate: recordDate || exDividendDate,
        paymentDate: paymentDate || null,
        financialYear,
        dataSource: sourceName,
        sourceUrl: sourceUrl || '',
        origin: 'Automatic',
        publicationStatus: 'Draft', // AUTOMATED RECORDS NEVER PUBLISH AUTOMATICALLY
        verificationStatus: 'Pending_Review',
        createdBy: `Automated Sync: ${sourceName}`,
        lastModifiedBy: `Automated Sync: ${sourceName}`,
        hasConflict: false,
      });

      await newDividend.save();

      // Audit Trail
      await DividendAuditLog.create({
        dividendId: newDividend._id,
        stockSymbol,
        companyName,
        action: 'CREATE',
        performedBy: 'Automated Sync',
        reason: `Automated Ingestion from ${sourceName}`,
        details: {
          origin: 'Automatic',
          sourceUrl,
          financialYear,
          dividendPerShare,
        },
      });

      return {
        action: 'INSERTED',
        record: newDividend,
        details: 'New corporate announcement ingested as Draft pending administrator review.',
      };
    }

    // 2. CANDIDATE FOUND -> Check for Conflicts vs Exact Duplicate
    const conflicts = this.detectFieldConflicts(existingMatch, normalizedData);

    // Exact Duplicate (No conflicting fields)
    if (conflicts.length === 0) {
      return {
        action: 'DUPLICATE_SKIPPED',
        existingId: existingMatch._id,
        details: `Exact matching corporate action already exists for ${stockSymbol} (${financialYear} ${dividendType}).`,
      };
    }

    // CONFLICT DETECTED!
    // Never silently overwrite. Preserve original record and create/update conflict record.
    const conflictType = this.classifyConflict(existingMatch, conflicts);

    // Check if an existing Pending conflict is already logged for this dividend and source
    let conflictRecord = await DividendConflict.findOne({
      existingDividendId: existingMatch._id,
      sourceName,
      status: 'Pending',
    });

    const incomingSnapshot = {
      dividendPerShare,
      dividendType,
      announcementDate: announcementDate || exDividendDate,
      exDividendDate,
      recordDate: recordDate || exDividendDate,
      paymentDate: paymentDate || null,
      financialYear,
      origin: 'Automatic',
      dataSource: sourceName,
      rawPayload: rawRecord,
    };

    const existingSnapshot = {
      dividendPerShare: existingMatch.dividendPerShare,
      dividendType: existingMatch.dividendType,
      announcementDate: existingMatch.announcementDate,
      exDividendDate: existingMatch.exDividendDate,
      recordDate: existingMatch.recordDate,
      paymentDate: existingMatch.paymentDate,
      financialYear: existingMatch.financialYear,
      origin: existingMatch.origin,
      publicationStatus: existingMatch.publicationStatus,
      verificationStatus: existingMatch.verificationStatus,
      dataSource: existingMatch.dataSource,
    };

    if (conflictRecord) {
      conflictRecord.incomingSnapshot = incomingSnapshot;
      conflictRecord.conflictingFields = conflicts;
      conflictRecord.conflictType = conflictType;
      conflictRecord.retrievedAt = new Date();
      await conflictRecord.save();
    } else {
      conflictRecord = await DividendConflict.create({
        existingDividendId: existingMatch._id,
        stockSymbol,
        companyName,
        exchange,
        sourceName,
        sourceUrl: sourceUrl || '',
        retrievedAt: new Date(),
        existingSnapshot,
        incomingSnapshot,
        conflictingFields: conflicts,
        conflictType,
        status: 'Pending',
      });
    }

    // Flag existing dividend as having an active conflict
    existingMatch.hasConflict = true;
    existingMatch.conflictId = conflictRecord._id;
    await existingMatch.save({ validateModifiedOnly: true });

    // Record in Audit Trail
    await DividendAuditLog.create({
      dividendId: existingMatch._id,
      stockSymbol,
      companyName,
      action: 'UPDATE',
      performedBy: 'Automated Sync',
      reason: `Data Conflict Detected from ${sourceName}`,
      details: {
        conflictId: conflictRecord._id,
        conflictType,
        conflictingFields: conflicts.map((c) => c.field),
      },
    });

    return {
      action: 'CONFLICT_DETECTED',
      conflictId: conflictRecord._id,
      existingId: existingMatch._id,
      conflictType,
      conflicts,
      details: `Incoming announcement differs from existing record (${conflicts.length} fields differ). Queued for administrator review.`,
    };
  }
}

export const ingestionService = new IngestionService();
export default ingestionService;
