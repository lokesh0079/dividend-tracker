import mongoose from 'mongoose';
import Dividend from '../models/Dividend.js';
import Stock from '../models/Stock.js';
import DividendAuditLog from '../models/DividendAuditLog.js';
import notificationService from '../services/notificationService.js';
import { NOTIFICATION_TYPES } from '../models/Notification.js';
import { isDatabaseConnected } from '../config/db.js';

/**
 * Validate ISO date string or Date object
 */
function isValidDate(dateVal) {
  if (!dateVal) return false;
  const d = new Date(dateVal);
  return d instanceof Date && !isNaN(d.getTime());
}

/**
 * Helper to validate date sequence relationships
 */
function validateDateRelationships({ announcementDate, exDividendDate, recordDate, paymentDate }) {
  const aDate = announcementDate ? new Date(announcementDate) : null;
  const eDate = exDividendDate ? new Date(exDividendDate) : null;
  const rDate = recordDate ? new Date(recordDate) : null;
  const pDate = paymentDate ? new Date(paymentDate) : null;

  if (aDate && eDate && aDate.getTime() > eDate.getTime()) {
    return 'Announcement date cannot be after ex-dividend date.';
  }
  if (eDate && rDate && eDate.getTime() > rDate.getTime()) {
    return 'Ex-dividend date cannot be after record date.';
  }
  if (rDate && pDate && rDate.getTime() > pDate.getTime()) {
    return 'Record date cannot be after payment date.';
  }
  return null;
}

/**
 * GET /api/admin/dividends
 * Paginated list of active dividends (Draft & Published) with search, filter, and sort
 * Excludes soft-deleted/archived records by default.
 */
export const getAdminDividends = async (req, res, next) => {
  try {
    if (!isDatabaseConnected()) {
      return res.status(503).json({
        success: false,
        message: 'Database service is offline.',
      });
    }

    const {
      page = 1,
      limit = 10,
      search = '',
      publicationStatus = '',
      exchange = '',
      dividendType = '',
      includeArchived = 'false',
      sortBy = 'createdAt',
      sortOrder = 'desc',
    } = req.query;

    const filter = {};

    // Exclude archived/soft-deleted records unless explicitly requested
    if (includeArchived !== 'true') {
      filter.isArchived = { $ne: true };
    }

    // Search across company name and stock symbol
    if (search && search.trim()) {
      const searchRegex = new RegExp(search.trim(), 'i');
      filter.$or = [{ companyName: searchRegex }, { stockSymbol: searchRegex }];
    }

    // Publication status filter (Draft / Published)
    if (publicationStatus && ['Draft', 'Published'].includes(publicationStatus)) {
      filter.publicationStatus = publicationStatus;
    }

    // Exchange filter (NSE / BSE)
    if (exchange && ['NSE', 'BSE'].includes(exchange.toUpperCase())) {
      filter.exchange = exchange.toUpperCase();
    }

    // Dividend type filter
    if (dividendType && ['Interim', 'Final', 'Special'].includes(dividendType)) {
      filter.dividendType = dividendType;
    }

    // Sort setup
    const allowedSortFields = [
      'announcementDate',
      'exDividendDate',
      'recordDate',
      'paymentDate',
      'dividendPerShare',
      'dividendYield',
      'companyName',
      'stockSymbol',
      'createdAt',
      'updatedAt',
    ];

    const sortField = allowedSortFields.includes(sortBy) ? sortBy : 'createdAt';
    const sortDirection = sortOrder.toLowerCase() === 'asc' ? 1 : -1;
    const sortObj = { [sortField]: sortDirection };

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 10));
    const skip = (pageNum - 1) * limitNum;

    const [data, total] = await Promise.all([
      Dividend.find(filter).sort(sortObj).skip(skip).limit(limitNum).lean(),
      Dividend.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      count: data.length,
      pagination: {
        page: pageNum,
        limit: limitNum,
        total,
        totalPages: Math.ceil(total / limitNum) || 1,
      },
      data,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/admin/dividends/:id
 * Retrieve single dividend record by ID (admin preview for Draft or Published)
 */
export const getAdminDividendById = async (req, res, next) => {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid dividend ID format.',
        code: 'INVALID_ID',
      });
    }

    const dividend = await Dividend.findById(id).lean();
    if (!dividend) {
      return res.status(404).json({
        success: false,
        message: 'Dividend record not found.',
        code: 'NOT_FOUND',
      });
    }

    return res.status(200).json({
      success: true,
      data: dividend,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/admin/dividends
 * Create a new dividend announcement.
 * CRITICAL RULE: Backend ALWAYS forces new records to 'Draft'.
 * Direct publication bypass via creation is strictly prohibited.
 */
export const createAdminDividend = async (req, res, next) => {
  try {
    if (!isDatabaseConnected()) {
      return res.status(503).json({
        success: false,
        message: 'Database service is offline.',
      });
    }

    const {
      companyName,
      stockSymbol,
      exchange,
      dividendPerShare,
      dividendType,
      announcementDate,
      exDividendDate,
      recordDate,
      paymentDate,
      financialYear,
      sourceName,
      dataSource,
      sourceUrl = '',
      remarks = '',
      notes = '',
      currentPrice = 0,
    } = req.body;

    // 1. Validate required fields
    if (!companyName || !companyName.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Company name is required.',
        code: 'VALIDATION_ERROR',
      });
    }

    if (!stockSymbol || !stockSymbol.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Stock symbol is required.',
        code: 'VALIDATION_ERROR',
      });
    }

    const normalizedSymbol = stockSymbol.trim().toUpperCase();
    const normalizedExchange = exchange ? exchange.trim().toUpperCase() : '';

    if (!['NSE', 'BSE'].includes(normalizedExchange)) {
      return res.status(400).json({
        success: false,
        message: 'Exchange must be either NSE or BSE.',
        code: 'VALIDATION_ERROR',
      });
    }

    const dps = Number(dividendPerShare);
    if (isNaN(dps) || dps <= 0) {
      return res.status(400).json({
        success: false,
        message: 'Dividend per share must be a positive number greater than 0.',
        code: 'VALIDATION_ERROR',
      });
    }

    if (!['Interim', 'Final', 'Special'].includes(dividendType)) {
      return res.status(400).json({
        success: false,
        message: 'Dividend type must be Interim, Final, or Special.',
        code: 'VALIDATION_ERROR',
      });
    }

    if (!isValidDate(announcementDate)) {
      return res.status(400).json({
        success: false,
        message: 'Valid announcement date is required.',
        code: 'VALIDATION_ERROR',
      });
    }

    if (!isValidDate(exDividendDate)) {
      return res.status(400).json({
        success: false,
        message: 'Valid ex-dividend date is required.',
        code: 'VALIDATION_ERROR',
      });
    }

    if (!isValidDate(recordDate)) {
      return res.status(400).json({
        success: false,
        message: 'Valid record date is required.',
        code: 'VALIDATION_ERROR',
      });
    }

    if (paymentDate && !isValidDate(paymentDate)) {
      return res.status(400).json({
        success: false,
        message: 'Payment date must be a valid date if provided.',
        code: 'VALIDATION_ERROR',
      });
    }

    if (!financialYear || !financialYear.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Financial year is required (e.g., FY 2024-25).',
        code: 'VALIDATION_ERROR',
      });
    }

    // 2. Validate date relationships
    const dateError = validateDateRelationships({
      announcementDate,
      exDividendDate,
      recordDate,
      paymentDate,
    });
    if (dateError) {
      return res.status(400).json({
        success: false,
        message: dateError,
        code: 'INVALID_DATE_RELATIONSHIP',
      });
    }

    // 3. Duplicate Prevention Check (excluding archived records)
    const parsedAnnouncementDate = new Date(announcementDate);
    const existingDuplicate = await Dividend.findOne({
      stockSymbol: normalizedSymbol,
      financialYear: financialYear.trim(),
      dividendType,
      announcementDate: parsedAnnouncementDate,
      isArchived: { $ne: true },
    });

    if (existingDuplicate) {
      return res.status(409).json({
        success: false,
        message:
          'A dividend record for this stock symbol, financial year, dividend type, and announcement date already exists.',
        code: 'DUPLICATE_DIVIDEND',
      });
    }

    // 4. Stock association & price/yield calculation
    const stock = await Stock.findOne({ symbol: normalizedSymbol });
    let resolvedPrice = Number(currentPrice) || (stock ? stock.currentPrice : 0) || 0;
    let resolvedYield = 0;
    if (resolvedPrice > 0) {
      resolvedYield = Number(((dps / resolvedPrice) * 100).toFixed(2));
    }

    const adminIdentity = req.user?.email || req.user?.name || 'Administrator';

    // CRITICAL SECURITY ENFORCEMENT:
    // Newly created records are strictly forced to 'Draft' and 'Pending_Review'.
    // Only the dedicated PATCH /api/admin/dividends/:id/publish endpoint may publish.
    const finalPublicationStatus = 'Draft';
    const finalVerificationStatus = 'Pending_Review';

    const sourceVal = sourceName || dataSource || 'NSE/BSE Corporate Filings';
    const combinedRemarks = remarks || notes || '';

    // 5. Create new dividend record
    const newDividend = new Dividend({
      stockId: stock ? stock._id : undefined,
      companyName: companyName.trim(),
      stockSymbol: normalizedSymbol,
      exchange: normalizedExchange,
      currentPrice: resolvedPrice,
      dividendPerShare: dps,
      dividendYield: resolvedYield,
      dividendType,
      announcementDate: parsedAnnouncementDate,
      exDividendDate: new Date(exDividendDate),
      recordDate: new Date(recordDate),
      paymentDate: paymentDate ? new Date(paymentDate) : undefined,
      financialYear: financialYear.trim(),
      dataSource: sourceVal.trim(),
      sourceUrl: sourceUrl ? String(sourceUrl).trim() : '',
      remarks: combinedRemarks.trim(),
      notes: combinedRemarks.trim(),
      createdBy: adminIdentity,
      lastModifiedBy: adminIdentity,
      origin: 'Manual',
      publicationStatus: finalPublicationStatus,
      verificationStatus: finalVerificationStatus,
      isArchived: false,
      lastUpdated: new Date(),
    });

    await newDividend.save();

    // 6. Record Audit Trail
    await DividendAuditLog.create({
      dividendId: newDividend._id,
      stockSymbol: newDividend.stockSymbol,
      companyName: newDividend.companyName,
      action: 'CREATE',
      performedBy: adminIdentity,
      details: {
        dividendPerShare: newDividend.dividendPerShare,
        dividendType: newDividend.dividendType,
        financialYear: newDividend.financialYear,
        publicationStatus: 'Draft',
      },
    });

    return res.status(201).json({
      success: true,
      message: 'Dividend record created and saved as Draft. Publication requires explicit review via the publish action.',
      data: newDividend,
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: 'Duplicate corporate filing detected. A matching announcement already exists.',
        code: 'DUPLICATE_DIVIDEND',
      });
    }
    next(error);
  }
};

/**
 * PUT /api/admin/dividends/:id
 * Update an existing dividend record.
 * CRITICAL RULE: Publication bypass is rejected. Direct status change to 'Published'
 * must use the dedicated PATCH /publish endpoint.
 */
export const updateAdminDividend = async (req, res, next) => {
  try {
    if (!isDatabaseConnected()) {
      return res.status(503).json({
        success: false,
        message: 'Database service is offline.',
      });
    }

    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid dividend ID format.',
        code: 'INVALID_ID',
      });
    }

    const dividend = await Dividend.findById(id);
    if (!dividend) {
      return res.status(404).json({
        success: false,
        message: 'Dividend record not found.',
        code: 'NOT_FOUND',
      });
    }

    if (dividend.isArchived) {
      return res.status(400).json({
        success: false,
        message: 'Cannot update an archived dividend record.',
        code: 'RECORD_ARCHIVED',
      });
    }

    const {
      companyName,
      stockSymbol,
      exchange,
      dividendPerShare,
      dividendType,
      announcementDate,
      exDividendDate,
      recordDate,
      paymentDate,
      financialYear,
      sourceName,
      dataSource,
      sourceUrl,
      remarks,
      notes,
      publicationStatus,
      currentPrice,
    } = req.body;

    // PUBLICATION BYPASS PREVENTION:
    // If record is currently Draft, updating it directly to 'Published' via PUT is rejected.
    if (publicationStatus === 'Published' && dividend.publicationStatus === 'Draft') {
      return res.status(400).json({
        success: false,
        message: 'Publication bypass rejected. Changing status from Draft to Published must use the dedicated /publish endpoint.',
        code: 'PUBLICATION_BYPASS_PROHIBITED',
      });
    }

    // 1. Validation if fields are provided
    if (companyName !== undefined && (!companyName || !companyName.trim())) {
      return res.status(400).json({
        success: false,
        message: 'Company name cannot be empty.',
        code: 'VALIDATION_ERROR',
      });
    }

    const normalizedSymbol =
      stockSymbol !== undefined ? stockSymbol.trim().toUpperCase() : dividend.stockSymbol;
    if (!normalizedSymbol) {
      return res.status(400).json({
        success: false,
        message: 'Stock symbol cannot be empty.',
        code: 'VALIDATION_ERROR',
      });
    }

    const normalizedExchange =
      exchange !== undefined ? exchange.trim().toUpperCase() : dividend.exchange;
    if (normalizedExchange && !['NSE', 'BSE'].includes(normalizedExchange)) {
      return res.status(400).json({
        success: false,
        message: 'Exchange must be either NSE or BSE.',
        code: 'VALIDATION_ERROR',
      });
    }

    let dps = dividend.dividendPerShare;
    if (dividendPerShare !== undefined) {
      dps = Number(dividendPerShare);
      if (isNaN(dps) || dps <= 0) {
        return res.status(400).json({
          success: false,
          message: 'Dividend per share must be a positive number greater than 0.',
          code: 'VALIDATION_ERROR',
        });
      }
    }

    const targetType = dividendType !== undefined ? dividendType : dividend.dividendType;
    if (targetType && !['Interim', 'Final', 'Special'].includes(targetType)) {
      return res.status(400).json({
        success: false,
        message: 'Dividend type must be Interim, Final, or Special.',
        code: 'VALIDATION_ERROR',
      });
    }

    const targetAnnouncementDate = announcementDate
      ? new Date(announcementDate)
      : dividend.announcementDate;
    const targetExDividendDate = exDividendDate
      ? new Date(exDividendDate)
      : dividend.exDividendDate;
    const targetRecordDate = recordDate ? new Date(recordDate) : dividend.recordDate;
    const targetPaymentDate =
      paymentDate !== undefined
        ? paymentDate
          ? new Date(paymentDate)
          : null
        : dividend.paymentDate;

    if (announcementDate && !isValidDate(announcementDate)) {
      return res.status(400).json({
        success: false,
        message: 'Valid announcement date is required.',
        code: 'VALIDATION_ERROR',
      });
    }
    if (exDividendDate && !isValidDate(exDividendDate)) {
      return res.status(400).json({
        success: false,
        message: 'Valid ex-dividend date is required.',
        code: 'VALIDATION_ERROR',
      });
    }
    if (recordDate && !isValidDate(recordDate)) {
      return res.status(400).json({
        success: false,
        message: 'Valid record date is required.',
        code: 'VALIDATION_ERROR',
      });
    }
    if (paymentDate && !isValidDate(paymentDate)) {
      return res.status(400).json({
        success: false,
        message: 'Payment date must be a valid date.',
        code: 'VALIDATION_ERROR',
      });
    }

    // 2. Validate date sequence
    const dateError = validateDateRelationships({
      announcementDate: targetAnnouncementDate,
      exDividendDate: targetExDividendDate,
      recordDate: targetRecordDate,
      paymentDate: targetPaymentDate,
    });
    if (dateError) {
      return res.status(400).json({
        success: false,
        message: dateError,
        code: 'INVALID_DATE_RELATIONSHIP',
      });
    }

    const targetFY =
      financialYear !== undefined ? financialYear.trim() : dividend.financialYear;
    if (!targetFY) {
      return res.status(400).json({
        success: false,
        message: 'Financial year cannot be empty.',
        code: 'VALIDATION_ERROR',
      });
    }

    // 3. Duplicate check against other active records
    const duplicate = await Dividend.findOne({
      _id: { $ne: id },
      stockSymbol: normalizedSymbol,
      financialYear: targetFY,
      dividendType: targetType,
      announcementDate: targetAnnouncementDate,
      isArchived: { $ne: true },
    });

    if (duplicate) {
      return res.status(409).json({
        success: false,
        message:
          'Another dividend record with this symbol, financial year, type, and announcement date already exists.',
        code: 'DUPLICATE_DIVIDEND',
      });
    }

    // 4. Update fields
    if (companyName !== undefined) dividend.companyName = companyName.trim();
    dividend.stockSymbol = normalizedSymbol;
    dividend.exchange = normalizedExchange;
    dividend.dividendPerShare = dps;
    dividend.dividendType = targetType;
    dividend.announcementDate = targetAnnouncementDate;
    dividend.exDividendDate = targetExDividendDate;
    dividend.recordDate = targetRecordDate;
    dividend.paymentDate = targetPaymentDate;
    dividend.financialYear = targetFY;

    if (sourceName !== undefined || dataSource !== undefined) {
      dividend.dataSource = (sourceName || dataSource || dividend.dataSource).trim();
    }
    if (sourceUrl !== undefined) dividend.sourceUrl = String(sourceUrl).trim();

    if (remarks !== undefined || notes !== undefined) {
      const combined = (remarks !== undefined ? remarks : notes) || '';
      dividend.remarks = combined.trim();
      dividend.notes = combined.trim();
    }

    // If client explicitly sets Draft, allow reverting
    if (publicationStatus === 'Draft') {
      dividend.publicationStatus = 'Draft';
      dividend.verificationStatus = 'Pending_Review';
    }

    // Price and yield recalculation
    if (currentPrice !== undefined) {
      dividend.currentPrice = Number(currentPrice) || 0;
    }
    if (dividend.currentPrice > 0) {
      dividend.dividendYield = Number(((dividend.dividendPerShare / dividend.currentPrice) * 100).toFixed(2));
    }

    // Audit trail
    const adminIdentity = req.user?.email || req.user?.name || 'Administrator';
    dividend.lastModifiedBy = adminIdentity;
    dividend.lastUpdated = new Date();

    await dividend.save();

    // Record Audit Trail
    await DividendAuditLog.create({
      dividendId: dividend._id,
      stockSymbol: dividend.stockSymbol,
      companyName: dividend.companyName,
      action: 'UPDATE',
      performedBy: adminIdentity,
      details: {
        updatedFields: Object.keys(req.body).filter((k) => k !== 'password'),
      },
    });

    if (dividend.publicationStatus === 'Published') {
      await notificationService.notifyHoldersOfDividendEvent({
        dividend,
        eventType: NOTIFICATION_TYPES.DIVIDEND_DATE_CHANGED,
      });
    }

    return res.status(200).json({
      success: true,
      message: 'Dividend record updated successfully.',
      data: dividend,
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: 'Duplicate corporate filing detected.',
        code: 'DUPLICATE_DIVIDEND',
      });
    }
    next(error);
  }
};

/**
 * DELETE /api/admin/dividends/:id
 * SOFT DELETION & ARCHIVAL:
 * Financial records must preserve complete regulatory auditability.
 * Marks the record as isArchived = true, purges it from live public endpoints,
 * and records an immutable audit log with administrator identity and deletion reason.
 */
export const deleteAdminDividend = async (req, res, next) => {
  try {
    if (!isDatabaseConnected()) {
      return res.status(503).json({
        success: false,
        message: 'Database service is offline.',
      });
    }

    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid dividend ID format.',
        code: 'INVALID_ID',
      });
    }

    const dividend = await Dividend.findById(id);
    if (!dividend) {
      return res.status(404).json({
        success: false,
        message: 'Dividend record not found.',
        code: 'NOT_FOUND',
      });
    }

    const adminIdentity = req.user?.email || req.user?.name || 'Administrator';
    const deletionReason = req.body?.reason || req.query?.reason || 'Administrative archival';

    // Perform Soft Deletion
    dividend.isArchived = true;
    dividend.archivedAt = new Date();
    dividend.archivedBy = adminIdentity;
    dividend.archiveReason = String(deletionReason).trim();
    dividend.publicationStatus = 'Draft'; // Immediately guarantee exclusion from public views
    dividend.verificationStatus = 'Pending_Review';
    dividend.lastModifiedBy = adminIdentity;
    dividend.lastUpdated = new Date();

    await dividend.save({ validateModifiedOnly: true });

    // Record Immutable Audit Log
    await DividendAuditLog.create({
      dividendId: dividend._id,
      stockSymbol: dividend.stockSymbol,
      companyName: dividend.companyName,
      action: 'ARCHIVE',
      performedBy: adminIdentity,
      reason: dividend.archiveReason,
      details: {
        previousPublicationStatus: 'Draft (Archived)',
        archivedAt: dividend.archivedAt,
      },
    });

    return res.status(200).json({
      success: true,
      message: `Dividend record for ${dividend.companyName} (${dividend.stockSymbol}) archived successfully. Audit trail preserved.`,
      data: {
        id: dividend._id,
        isArchived: true,
        archivedAt: dividend.archivedAt,
        archivedBy: adminIdentity,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PATCH /api/admin/dividends/:id/publish
 * Explicitly publish a dividend record (makes it visible on public tracker).
 * Strictly requires complete and validated corporate filing details.
 */
export const publishAdminDividend = async (req, res, next) => {
  try {
    if (!isDatabaseConnected()) {
      return res.status(503).json({
        success: false,
        message: 'Database service is offline.',
      });
    }

    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid dividend ID format.',
        code: 'INVALID_ID',
      });
    }

    const dividend = await Dividend.findById(id);
    if (!dividend) {
      return res.status(404).json({
        success: false,
        message: 'Dividend record not found.',
        code: 'NOT_FOUND',
      });
    }

    if (dividend.isArchived) {
      return res.status(400).json({
        success: false,
        message: 'Cannot publish an archived dividend record.',
        code: 'RECORD_ARCHIVED',
      });
    }

    // Critical validation: publishing requires complete and valid data
    if (
      !dividend.companyName ||
      !dividend.companyName.trim() ||
      !dividend.stockSymbol ||
      !dividend.stockSymbol.trim() ||
      !dividend.exchange ||
      !['NSE', 'BSE'].includes(dividend.exchange) ||
      !dividend.dividendPerShare ||
      dividend.dividendPerShare <= 0 ||
      !dividend.dividendType ||
      !['Interim', 'Final', 'Special'].includes(dividend.dividendType) ||
      !dividend.announcementDate ||
      !isValidDate(dividend.announcementDate) ||
      !dividend.exDividendDate ||
      !isValidDate(dividend.exDividendDate) ||
      !dividend.recordDate ||
      !isValidDate(dividend.recordDate) ||
      !dividend.financialYear ||
      !dividend.financialYear.trim() ||
      !dividend.dataSource ||
      !dividend.dataSource.trim()
    ) {
      return res.status(400).json({
        success: false,
        message: 'Cannot publish incomplete dividend record. Please fill all required fields.',
        code: 'INCOMPLETE_DATA',
      });
    }

    const adminIdentity = req.user?.email || req.user?.name || 'Administrator';
    dividend.publicationStatus = 'Published';
    dividend.verificationStatus = 'Verified';
    dividend.lastModifiedBy = adminIdentity;
    dividend.lastUpdated = new Date();

    await dividend.save();

    // Record Audit Trail
    await DividendAuditLog.create({
      dividendId: dividend._id,
      stockSymbol: dividend.stockSymbol,
      companyName: dividend.companyName,
      action: 'PUBLISH',
      performedBy: adminIdentity,
      details: {
        dividendPerShare: dividend.dividendPerShare,
        dividendType: dividend.dividendType,
        exDividendDate: dividend.exDividendDate,
      },
    });

    await notificationService.notifyHoldersOfDividendEvent({
      dividend,
      eventType: NOTIFICATION_TYPES.DIVIDEND_PUBLISHED,
    });

    return res.status(200).json({
      success: true,
      message: 'Dividend announcement successfully published and is now live on the public tracker.',
      data: dividend,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PATCH /api/admin/dividends/:id/unpublish
 * Revert a published dividend back to Draft (immediately removes from all public endpoints)
 */
export const unpublishAdminDividend = async (req, res, next) => {
  try {
    if (!isDatabaseConnected()) {
      return res.status(503).json({
        success: false,
        message: 'Database service is offline.',
      });
    }

    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid dividend ID format.',
        code: 'INVALID_ID',
      });
    }

    const dividend = await Dividend.findById(id);
    if (!dividend) {
      return res.status(404).json({
        success: false,
        message: 'Dividend record not found.',
        code: 'NOT_FOUND',
      });
    }

    const adminIdentity = req.user?.email || req.user?.name || 'Administrator';
    dividend.publicationStatus = 'Draft';
    dividend.verificationStatus = 'Pending_Review';
    dividend.lastModifiedBy = adminIdentity;
    dividend.lastUpdated = new Date();

    await dividend.save();

    // Record Audit Trail
    await DividendAuditLog.create({
      dividendId: dividend._id,
      stockSymbol: dividend.stockSymbol,
      companyName: dividend.companyName,
      action: 'UNPUBLISH',
      performedBy: adminIdentity,
    });

    return res.status(200).json({
      success: true,
      message: 'Dividend announcement unpublished and reverted to Draft. It has been immediately removed from all public endpoints.',
      data: dividend,
    });
  } catch (error) {
    next(error);
  }
};
