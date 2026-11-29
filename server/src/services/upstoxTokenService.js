import axios from 'axios';

export const TOKEN_HEALTH_STATES = Object.freeze({
  NOT_CONFIGURED: 'NOT_CONFIGURED',
  HEALTHY: 'HEALTHY',
  EXPIRING_SOON: 'EXPIRING_SOON',
  EXPIRED: 'EXPIRED',
  UNAUTHORIZED: 'UNAUTHORIZED',
  FORBIDDEN: 'FORBIDDEN',
  IP_CONFIGURATION_ERROR: 'IP_CONFIGURATION_ERROR',
  UNKNOWN: 'UNKNOWN',
});

const DEFAULT_PROBE_URL =
  'https://api.upstox.com/v3/market-quote/quotes?instrument_key=NSE_INDEX%7CNifty%2050';

/**
 * Safely decodes the advisory `exp` timestamp from a JWT payload without verifying signature.
 * Never throws and never returns raw token material.
 */
export function decodeJwtExpiryAdvisory(token) {
  if (!token || typeof token !== 'string') return { advisoryExpiresAt: null, isAdvisoryExpired: false };
  const parts = token.trim().split('.');
  if (parts.length !== 3) return { advisoryExpiresAt: null, isAdvisoryExpired: false };

  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const payload = JSON.parse(Buffer.from(padded, 'base64').toString('utf8'));
    if (typeof payload.exp !== 'number' || !Number.isFinite(payload.exp)) {
      return { advisoryExpiresAt: null, isAdvisoryExpired: false };
    }
    const expiresAt = new Date(payload.exp * 1000);
    return {
      advisoryExpiresAt: expiresAt,
      isAdvisoryExpired: expiresAt.getTime() <= Date.now(),
    };
  } catch {
    return { advisoryExpiresAt: null, isAdvisoryExpired: false };
  }
}

function classifyProviderError(status, body) {
  const errors = Array.isArray(body?.errors) ? body.errors : [];
  const combinedText = [
    body?.message,
    body?.error,
    ...errors.map((e) => `${e?.errorCode || ''} ${e?.message || ''}`),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  if (status === 401) {
    if (combinedText.includes('expired')) {
      return {
        status: TOKEN_HEALTH_STATES.EXPIRED,
        message: 'Upstox token expired according to provider response.',
      };
    }
    return {
      status: TOKEN_HEALTH_STATES.UNAUTHORIZED,
      message: 'Upstox API returned HTTP 401 Unauthorized (token may be invalid, expired, or unaccepted).',
    };
  }

  if (status === 403) {
    if (
      combinedText.includes('ip') ||
      combinedText.includes('whitelist') ||
      combinedText.includes('static')
    ) {
      return {
        status: TOKEN_HEALTH_STATES.IP_CONFIGURATION_ERROR,
        message: 'Upstox API returned HTTP 403 due to static IP or endpoint access configuration.',
      };
    }
    return {
      status: TOKEN_HEALTH_STATES.FORBIDDEN,
      message: 'Upstox API returned HTTP 403 Forbidden for the probed endpoint.',
    };
  }

  return {
    status: TOKEN_HEALTH_STATES.UNKNOWN,
    message: `Upstox probe returned inconclusive HTTP ${status || 'error'}.`,
  };
}

/**
 * Evaluates Upstox Analytics Token health using an authenticated API probe
 * combined with advisory JWT `exp` metadata. Never logs or returns the token.
 */
export async function checkUpstoxTokenHealth(options = {}) {
  const token = (options.token ?? process.env.UPSTOX_ANALYTICS_TOKEN ?? '').trim();
  const warningDays = Number(options.warningDays ?? process.env.UPSTOX_TOKEN_EXPIRY_WARNING_DAYS ?? 14);
  const probeUrl = options.probeUrl || process.env.UPSTOX_HEALTH_PROBE_URL || DEFAULT_PROBE_URL;
  const httpClient = options.httpClient || axios;
  const timeoutMs = Number(options.timeoutMs ?? 6000);
  const checkedAt = new Date().toISOString();

  if (!token) {
    return {
      status: TOKEN_HEALTH_STATES.NOT_CONFIGURED,
      tokenConfigured: false,
      advisoryExpiresAt: null,
      daysRemaining: null,
      checkedAt,
      message: 'UPSTOX_ANALYTICS_TOKEN is not configured.',
    };
  }

  const { advisoryExpiresAt, isAdvisoryExpired } = decodeJwtExpiryAdvisory(token);
  const daysRemaining = advisoryExpiresAt
    ? Math.floor((advisoryExpiresAt.getTime() - Date.now()) / (1000 * 60 * 60 * 24))
    : null;

  try {
    const response = await httpClient.get(probeUrl, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      },
      timeout: timeoutMs,
      validateStatus: () => true,
    });

    if (response.status >= 200 && response.status < 300) {
      if (isAdvisoryExpired) {
        return {
          status: TOKEN_HEALTH_STATES.EXPIRED,
          tokenConfigured: true,
          advisoryExpiresAt: advisoryExpiresAt.toISOString(),
          daysRemaining,
          checkedAt,
          message: 'Advisory JWT exp claim is in the past; regenerate token soon.',
        };
      }

      if (daysRemaining !== null && daysRemaining <= warningDays) {
        return {
          status: TOKEN_HEALTH_STATES.EXPIRING_SOON,
          tokenConfigured: true,
          advisoryExpiresAt: advisoryExpiresAt.toISOString(),
          daysRemaining,
          checkedAt,
          message: `Upstox token is active but advisory expiry is in ${daysRemaining} day(s).`,
        };
      }

      return {
        status: TOKEN_HEALTH_STATES.HEALTHY,
        tokenConfigured: true,
        advisoryExpiresAt: advisoryExpiresAt ? advisoryExpiresAt.toISOString() : null,
        daysRemaining,
        checkedAt,
        message: 'Upstox authenticated probe succeeded.',
      };
    }

    const classified = classifyProviderError(response.status, response.data);
    return {
      status: classified.status,
      tokenConfigured: true,
      advisoryExpiresAt: advisoryExpiresAt ? advisoryExpiresAt.toISOString() : null,
      daysRemaining,
      httpStatus: response.status,
      checkedAt,
      message: classified.message,
    };
  } catch (err) {
    return {
      status: isAdvisoryExpired ? TOKEN_HEALTH_STATES.EXPIRED : TOKEN_HEALTH_STATES.UNKNOWN,
      tokenConfigured: true,
      advisoryExpiresAt: advisoryExpiresAt ? advisoryExpiresAt.toISOString() : null,
      daysRemaining,
      checkedAt,
      message: `Upstox probe failed: ${err?.code || err?.message || 'Unknown error'}`,
    };
  }
}

export default {
  TOKEN_HEALTH_STATES,
  decodeJwtExpiryAdvisory,
  checkUpstoxTokenHealth,
};
