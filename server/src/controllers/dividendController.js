import dividendService from '../services/dividendService.js';
import { isDatabaseConnected } from '../config/db.js';

export const getDividends = async (req, res, next) => {
  try {
    if (!isDatabaseConnected()) {
      return res.status(503).json({
        success: false,
        message: 'Database service is currently unavailable. Operating in offline mode.',
        databaseStatus: 'disconnected',
        data: [],
      });
    }

    const result = await dividendService.getPublicDividends(req.query);
    res.status(200).json({
      success: true,
      count: result.data.length,
      pagination: result.pagination,
      data: result.data,
    });
  } catch (error) {
    next(error);
  }
};

export const getUpcomingDividends = async (req, res, next) => {
  try {
    if (!isDatabaseConnected()) {
      return res.status(503).json({
        success: false,
        message: 'Database service is currently unavailable.',
        data: [],
      });
    }

    const limit = req.query.limit || 10;
    const data = await dividendService.getPublicUpcomingDividends({ limit });

    res.status(200).json({
      success: true,
      count: data.length,
      data,
    });
  } catch (error) {
    next(error);
  }
};

export const getHistoryDividends = async (req, res, next) => {
  try {
    if (!isDatabaseConnected()) {
      return res.status(503).json({
        success: false,
        message: 'Database service is currently unavailable.',
        data: [],
      });
    }

    const { page = 1, limit = 10 } = req.query;
    const result = await dividendService.getPublicHistoryDividends({ page, limit });

    res.status(200).json({
      success: true,
      count: result.data.length,
      pagination: result.pagination,
      data: result.data,
    });
  } catch (error) {
    next(error);
  }
};

export const getCalendarDividends = async (req, res, next) => {
  try {
    if (!isDatabaseConnected()) {
      return res.status(503).json({
        success: false,
        message: 'Database service is currently unavailable.',
        data: [],
      });
    }

    const { month, year } = req.query;
    const data = await dividendService.getPublicCalendarDividends({ month, year });

    res.status(200).json({
      success: true,
      count: data.length,
      data,
    });
  } catch (error) {
    next(error);
  }
};

export const getDividendById = async (req, res, next) => {
  try {
    if (!isDatabaseConnected()) {
      return res.status(503).json({
        success: false,
        message: 'Database service is currently unavailable.',
        data: null,
      });
    }

    const { id } = req.params;
    const record = await dividendService.getPublicDividendById(id);

    if (!record) {
      return res.status(404).json({
        success: false,
        message: 'Published dividend record not found or unavailable.',
      });
    }

    res.status(200).json({
      success: true,
      data: record,
    });
  } catch (error) {
    next(error);
  }
};

export const getDashboardStats = async (req, res, next) => {
  try {
    if (!isDatabaseConnected()) {
      return res.status(503).json({
        success: false,
        message: 'Database service is currently unavailable.',
        data: null,
      });
    }

    const stats = await dividendService.getDashboardStats();
    res.status(200).json({
      success: true,
      data: stats,
    });
  } catch (error) {
    next(error);
  }
};
