import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import axios from 'axios';
import tokenStorage from '../services/tokenStorage';
import api, { resolveApiBaseUrl } from '../services/api';

describe('CSRF Token Storage & Bootstrap Regression Tests', () => {
  beforeEach(() => {
    tokenStorage.clearAuth();
    // Reset document.cookie for dt_csrf
    document.cookie = 'dt_csrf=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
    document.cookie = '__Host-dt_csrf=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('parses dt_csrf and __Host-dt_csrf cookies via match[1] when in-memory token is empty', () => {
    document.cookie = 'other=abc; path=/';
    document.cookie = 'dt_csrf=rand123.1700000000.anonymous.sig456; path=/';
    expect(tokenStorage.getCSRFToken()).toBe('rand123.1700000000.anonymous.sig456');

    const cookieSpy = vi
      .spyOn(document, 'cookie', 'get')
      .mockReturnValue('other=abc; __Host-dt_csrf=host123.1700000000.anonymous.sig789');
    expect(tokenStorage.getCSRFToken()).toBe('host123.1700000000.anonymous.sig789');
    cookieSpy.mockRestore();
  });

  it('bootstraps CSRF via GET /api/auth/csrf-token with withCredentials and attaches X-CSRF-Token before POST', async () => {
    const getSpy = vi.spyOn(axios, 'get').mockResolvedValueOnce({
      status: 200,
      data: { success: true, csrfToken: 'boot.1700.anonymous.hmac' },
    });

    const adapterSpy = vi.fn(async (config) => ({
      data: { success: true },
      status: 201,
      statusText: 'Created',
      headers: {},
      config,
    }));

    const origAdapter = api.defaults.adapter;
    api.defaults.adapter = adapterSpy;

    try {
      const res = await api.post('/user/auth/register', {
        name: 'Beta Friend',
        email: 'friend@example.com',
        password: 'Password123!',
      });

      expect(res.status).toBe(201);
      expect(getSpy).toHaveBeenCalledWith(
        expect.stringMatching(/\/auth\/csrf-token$/),
        expect.objectContaining({ withCredentials: true })
      );
      expect(adapterSpy).toHaveBeenCalledTimes(1);
      const sentConfig = adapterSpy.mock.calls[0][0];
      expect(sentConfig.withCredentials).toBe(true);
      expect(sentConfig.headers['X-CSRF-Token']).toBe('boot.1700.anonymous.hmac');
    } finally {
      api.defaults.adapter = origAdapter;
    }
  });

  it('fails loudly with CSRF_BOOTSTRAP_FAILED and does not send POST when bootstrap fails or omits csrfToken', async () => {
    vi.spyOn(axios, 'get').mockResolvedValueOnce({
      status: 200,
      data: { success: true }, // missing csrfToken
    });

    const adapterSpy = vi.fn();
    const origAdapter = api.defaults.adapter;
    api.defaults.adapter = adapterSpy;

    try {
      await expect(
        api.post('/user/auth/register', {
          name: 'Beta Friend',
          email: 'friend@example.com',
          password: 'Password123!',
        })
      ).rejects.toMatchObject({
        code: 'CSRF_BOOTSTRAP_FAILED',
      });
      expect(adapterSpy).not.toHaveBeenCalled();

      // Network failure case
      vi.spyOn(axios, 'get').mockRejectedValueOnce(new Error('Network timeout'));
      await expect(
        api.post('/user/auth/login', {
          email: 'friend@example.com',
          password: 'Password123!',
        })
      ).rejects.toMatchObject({
        code: 'CSRF_BOOTSTRAP_FAILED',
      });
      expect(adapterSpy).not.toHaveBeenCalled();
    } finally {
      api.defaults.adapter = origAdapter;
    }
  });

  it('resolves same-origin /api base URL on *.vercel.app hosts for Safari ITP first-party cookies', () => {
    const originalLocation = window.location;
    delete window.location;
    window.location = { hostname: 'dividend-tracker-iota.vercel.app' };
    try {
      expect(resolveApiBaseUrl()).toBe('/api');
    } finally {
      window.location = originalLocation;
    }
  });
});
