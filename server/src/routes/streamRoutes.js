import express from 'express';
import { protect } from '../middleware/authMiddleware.js';
import priceStreamBroker from '../services/priceStreamBroker.js';
import upstoxWsFeedService from '../services/upstoxWsFeedService.js';

const router = express.Router();

const MAX_SSE_KEYS = 200;

function isTrustedOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true; // Same-origin / non-browser clients with valid HttpOnly cookie
  const allowed = (process.env.CLIENT_URL || 'http://localhost:5173')
    .split(',')
    .map((u) => u.trim())
    .filter(Boolean);
  return allowed.includes(origin);
}

/**
 * GET /api/stream/prices
 * Authenticated via HttpOnly JWT cookie + Origin check (no query-string tokens).
 */
router.get('/prices', protect, (req, res) => {
  if (!isTrustedOrigin(req)) {
    return res.status(403).json({
      success: false,
      message: 'Untrusted Origin for price stream.',
      code: 'FORBIDDEN_ORIGIN',
    });
  }

  const rawKeys = typeof req.query.keys === 'string' ? req.query.keys : '';
  const keys = rawKeys
    .split(',')
    .map((k) => k.trim())
    .filter(Boolean)
    .slice(0, MAX_SSE_KEYS);

  // Dynamically add stock view keys (non-index) per user to WS viewed bucket without overwriting other users
  const nonIndexKeys = keys.filter((k) => !k.startsWith('NSE_INDEX|') && !k.startsWith('BSE_INDEX|'));
  if (nonIndexKeys.length > 0) {
    upstoxWsFeedService.setUserViewedKeys(req.user?._id, nonIndexKeys);
  }

  priceStreamBroker.addClient(res, keys.length > 0 ? keys : null);
});

router.post('/subscribe', protect, (req, res) => {
  const keys = Array.isArray(req.body?.keys)
    ? req.body.keys.map((k) => String(k).trim()).filter(Boolean).slice(0, MAX_SSE_KEYS)
    : [];
  const nonIndexKeys = keys.filter((k) => !k.startsWith('NSE_INDEX|') && !k.startsWith('BSE_INDEX|'));
  upstoxWsFeedService.setUserViewedKeys(req.user?._id, nonIndexKeys);
  return res.status(200).json({
    success: true,
    data: upstoxWsFeedService.getStatus(),
  });
});

router.get('/status', protect, (req, res) => {
  return res.status(200).json({
    success: true,
    data: {
      sseClients: priceStreamBroker.getClientCount(),
      wsFeed: upstoxWsFeedService.getStatus(),
    },
  });
});

export default router;
