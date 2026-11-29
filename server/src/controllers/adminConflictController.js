/**
 * Admin Conflict Controller
 * Endpoints for administrators to inspect, compare, and resolve corporate dividend data conflicts.
 */
import mongoose from 'mongoose';
import DividendConflict from '../models/DividendConflict.js';
import Dividend from '../models/Dividend.js';
import DividendAuditLog from '../models/DividendAuditLog.js';
import notificationService from '../services/notificationService.js';
import { NOTIFICATION_TYPES } from '../models/Notification.js';
import { isDatabaseConnected } from '../config/db.js';

/**
 * GET /api/admin/conflicts
 * Retrieve paginated list of corporate action conflicts.
 */
export const getAdminConflicts = async (req, res, next) => {
  try {
    if (!isDatabaseConnected()) {
      return res.status(503).json({
        success: false,
        message: 'Database service is offline.',
      });
    }

    const {
      page = 1,
      limit = 20,
      status = 'Pending',
      search = '',
      sortBy = 'createdAt',
      sortOrder = 'desc',
    } = req.query;

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
    const skip = (pageNum - 1) * limitNum;

    const filter = {};
    if (status && status !== 'All') {
      filter.status = status;
    }

    if (search && search.trim()) {
      const term = search.trim();
      filter.$or = [
        { stockSymbol: { $regex: term, $options: 'i' } },
        { companyName: { $regex: term, $options: 'i' } },
      ];
    }

    const sortOptions = {};
    sortOptions[sortBy] = sortOrder === 'asc' ? 1 : -1;

    const [total, conflicts] = await Promise.all([
      DividendConflict.countDocuments(filter),
      DividendConflict.find(filter)
        .sort(sortOptions)
        .skip(skip)
        .limit(limitNum)
        .populate('existingDividendId')
        .lean(),
    ]);

    return res.status(200).json({
      success: true,
      count: conflicts.length,
      pagination: {
        page: pageNum,
        limit: limitNum,
        total,
        totalPages: Math.ceil(total / limitNum) || 1,
      },
      data: conflicts,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/admin/conflicts/:id
 * Retrieve details of a single conflict record.
 */
export const getAdminConflictById = async (req, res, next) => {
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
        message: 'Invalid conflict ID format.',
        code: 'INVALID_ID',
      });
    }

    const conflict = await DividendConflict.findById(id).populate('existingDividendId').lean();
    if (!conflict) {
      return res.status(404).json({
        success: false,
        message: 'Conflict record not found.',
        code: 'NOT_FOUND',
      });
    }

    return res.status(200).json({
      success: true,
      data: conflict,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PATCH /api/admin/conflicts/:id/resolve
 * Resolve a data conflict: Keep_Existing | Apply_Incoming | Custom_Merge.
 */
export const resolveAdminConflict = async (req, res, next) => {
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
        message: 'Invalid conflict ID format.',
        code: 'INVALID_ID',
      });
    }

    const conflict = await DividendConflict.findById(id);
    if (!conflict) {
      return res.status(404).json({
        success: false,
        message: 'Conflict record not found.',
        code: 'NOT_FOUND',
      });
    }

    if (conflict.status !== 'Pending') {
      return res.status(400).json({
        success: false,
        message: `Conflict is already marked as ${conflict.status}.`,
        code: 'ALREADY_RESOLVED',
      });
    }

    const { action, customData = {}, notes = '' } = req.body;
    if (!['Keep_Existing', 'Apply_Incoming', 'Custom_Merge'].includes(action)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid resolution action. Must be Keep_Existing, Apply_Incoming, or Custom_Merge.',
        code: 'INVALID_ACTION',
      });
    }

    const adminIdentity = req.user?.email || req.user?.name || 'Administrator';

    const existingDividend = await Dividend.findById(conflict.existingDividendId);
    if (!existingDividend) {
      return res.status(404).json({
        success: false,
        message: 'Underlying dividend record no longer exists.',
        code: 'DIVIDEND_NOT_FOUND',
      });
    }

    // Apply Resolution Action
    if (action === 'Keep_Existing') {
      // Retain existing record as is
      conflict.status = 'Resolved';
      conflict.resolutionAction = 'Keep_Existing';
      conflict.resolvedBy = adminIdentity;
      conflict.resolvedAt = new Date();
      conflict.resolutionNotes = notes;
      await conflict.save();

      // Check if there are other pending conflicts for this dividend
      const otherPending = await DividendConflict.countDocuments({
        existingDividendId: existingDividend._id,
        _id: { $ne: conflict._id },
        status: 'Pending',
      });

      if (otherPending === 0) {
        existingDividend.hasConflict = false;
        existingDividend.conflictId = undefined;
        await existingDividend.save({ validateModifiedOnly: true });
      }

      await DividendAuditLog.create({
        dividendId: existingDividend._id,
        stockSymbol: existingDividend.stockSymbol,
        companyName: existingDividend.companyName,
        action: 'UPDATE',
        performedBy: adminIdentity,
        reason: `Conflict Resolved: Retained Existing Record. ${notes}`.trim(),
        details: {
          conflictId: conflict._id,
          resolutionAction: 'Keep_Existing',
        },
      });

      await notificationService.notifyAdmins({
        type: NOTIFICATION_TYPES.CONFLICT_RESOLVED,
        severity: 'success',
        title: `Conflict Resolved (${conflict.stockSymbol})`,
        message: `${adminIdentity} resolved conflict for ${conflict.stockSymbol} using Keep_Existing.`,
        link: '/admin/sync',
        metadata: { conflictId: conflict._id, stockSymbol: conflict.stockSymbol, action: 'Keep_Existing' },
      });

      return res.status(200).json({
        success: true,
        message: `Conflict resolved: Retained existing record for ${conflict.stockSymbol}.`,
        data: conflict,
      });
    }

    if (action === 'Apply_Incoming') {
      // Apply incoming snapshot values to existing dividend record
      const inc = conflict.incomingSnapshot;
      existingDividend.dividendPerShare = inc.dividendPerShare;
      existingDividend.dividendType = inc.dividendType;
      if (inc.announcementDate) existingDividend.announcementDate = inc.announcementDate;
      existingDividend.exDividendDate = inc.exDividendDate;
      if (inc.recordDate) existingDividend.recordDate = inc.recordDate;
      if (inc.paymentDate) existingDividend.paymentDate = inc.paymentDate;
      if (inc.dataSource) existingDividend.dataSource = inc.dataSource;

      // Recalculate yield if price exists
      if (existingDividend.currentPrice > 0) {
        existingDividend.dividendYield = Number(
          ((existingDividend.dividendPerShare / existingDividend.currentPrice) * 100).toFixed(2)
        );
      }

      existingDividend.lastModifiedBy = adminIdentity;
      existingDividend.lastUpdated = new Date();

      conflict.status = 'Resolved';
      conflict.resolutionAction = 'Apply_Incoming';
      conflict.resolvedBy = adminIdentity;
      conflict.resolvedAt = new Date();
      conflict.resolutionNotes = notes;
      await conflict.save();

      const otherPending = await DividendConflict.countDocuments({
        existingDividendId: existingDividend._id,
        _id: { $ne: conflict._id },
        status: 'Pending',
      });

      if (otherPending === 0) {
        existingDividend.hasConflict = false;
        existingDividend.conflictId = undefined;
      }

      await existingDividend.save({ validateModifiedOnly: true });

      await DividendAuditLog.create({
        dividendId: existingDividend._id,
        stockSymbol: existingDividend.stockSymbol,
        companyName: existingDividend.companyName,
        action: 'UPDATE',
        performedBy: adminIdentity,
        reason: `Conflict Resolved: Applied Incoming Feed Values (${conflict.sourceName}). ${notes}`.trim(),
        details: {
          conflictId: conflict._id,
          resolutionAction: 'Apply_Incoming',
          updatedFields: conflict.conflictingFields.map((c) => c.field),
        },
      });

      await notificationService.notifyAdmins({
        type: NOTIFICATION_TYPES.CONFLICT_RESOLVED,
        severity: 'success',
        title: `Conflict Resolved (${conflict.stockSymbol})`,
        message: `${adminIdentity} resolved conflict for ${conflict.stockSymbol} using Apply_Incoming.`,
        link: '/admin/sync',
        metadata: { conflictId: conflict._id, stockSymbol: conflict.stockSymbol, action: 'Apply_Incoming' },
      });

      if (existingDividend.publicationStatus === 'Published') {
        await notificationService.notifyHoldersOfDividendEvent({
          dividend: existingDividend,
          eventType: NOTIFICATION_TYPES.DIVIDEND_DATE_CHANGED,
        });
      }

      return res.status(200).json({
        success: true,
        message: `Conflict resolved: Applied incoming values for ${conflict.stockSymbol}.`,
        data: conflict,
      });
    }

    if (action === 'Custom_Merge') {
      // Validate and apply custom merged fields supplied by admin
      if (customData.dividendPerShare !== undefined) {
        const dps = Number(customData.dividendPerShare);
        if (isNaN(dps) || dps <= 0) {
          return res.status(400).json({
            success: false,
            message: 'Custom dividendPerShare must be a positive number greater than 0.',
            code: 'VALIDATION_ERROR',
          });
        }
        existingDividend.dividendPerShare = dps;
      }

      if (customData.dividendType) {
        if (!['Interim', 'Final', 'Special'].includes(customData.dividendType)) {
          return res.status(400).json({
            success: false,
            message: 'Custom dividendType must be Interim, Final, or Special.',
            code: 'VALIDATION_ERROR',
          });
        }
        existingDividend.dividendType = customData.dividendType;
      }

      if (customData.exDividendDate) {
        existingDividend.exDividendDate = new Date(customData.exDividendDate);
      }
      if (customData.recordDate) {
        existingDividend.recordDate = new Date(customData.recordDate);
      }
      if (customData.paymentDate) {
        existingDividend.paymentDate = new Date(customData.paymentDate);
      }

      if (existingDividend.currentPrice > 0) {
        existingDividend.dividendYield = Number(
          ((existingDividend.dividendPerShare / existingDividend.currentPrice) * 100).toFixed(2)
        );
      }

      existingDividend.lastModifiedBy = adminIdentity;
      existingDividend.lastUpdated = new Date();

      conflict.status = 'Resolved';
      conflict.resolutionAction = 'Custom_Merge';
      conflict.resolvedBy = adminIdentity;
      conflict.resolvedAt = new Date();
      conflict.resolutionNotes = notes;
      await conflict.save();

      const otherPending = await DividendConflict.countDocuments({
        existingDividendId: existingDividend._id,
        _id: { $ne: conflict._id },
        status: 'Pending',
      });

      if (otherPending === 0) {
        existingDividend.hasConflict = false;
        existingDividend.conflictId = undefined;
      }

      await existingDividend.save({ validateModifiedOnly: true });

      await DividendAuditLog.create({
        dividendId: existingDividend._id,
        stockSymbol: existingDividend.stockSymbol,
        companyName: existingDividend.companyName,
        action: 'UPDATE',
        performedBy: adminIdentity,
        reason: `Conflict Resolved: Applied Custom Merge by Admin. ${notes}`.trim(),
        details: {
          conflictId: conflict._id,
          resolutionAction: 'Custom_Merge',
          customData,
        },
      });

      await notificationService.notifyAdmins({
        type: NOTIFICATION_TYPES.CONFLICT_RESOLVED,
        severity: 'success',
        title: `Conflict Resolved (${conflict.stockSymbol})`,
        message: `${adminIdentity} resolved conflict for ${conflict.stockSymbol} using Custom_Merge.`,
        link: '/admin/sync',
        metadata: { conflictId: conflict._id, stockSymbol: conflict.stockSymbol, action: 'Custom_Merge' },
      });

      if (existingDividend.publicationStatus === 'Published') {
        await notificationService.notifyHoldersOfDividendEvent({
          dividend: existingDividend,
          eventType: NOTIFICATION_TYPES.DIVIDEND_DATE_CHANGED,
        });
      }

      return res.status(200).json({
        success: true,
        message: `Conflict resolved: Custom merged values saved for ${conflict.stockSymbol}.`,
        data: conflict,
      });
    }
  } catch (error) {
    next(error);
  }
};
