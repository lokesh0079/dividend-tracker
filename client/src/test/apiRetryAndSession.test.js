import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import api from '../services/api';
import tokenStorage from '../services/tokenStorage';

describe('API Transient Retry, Non-Retry on Mutations & Session Preservation', () => {
  let origAdapter;

  beforeEach(() => {
    origAdapter = api.defaults.adapter;
    tokenStorage.clearAuth();
  });

  afterEach(() => {
    api.defaults.adapter = origAdapter;
    vi.restoreAllMocks();
  });

  it('retries transient 503 on safe GET requests with backoff and recovers data', async () => {
    let calls = 0;
    api.defaults.adapter = vi.fn(async (config) => {
      calls += 1;
      if (calls === 1) {
        const err = new Error('Service Unavailable');
        err.response = { status: 503, data: { message: 'Database unavailable' } };
        err.config = config;
        throw err;
      }
      return {
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
        data: { success: true, data: [{ symbol: 'TCS' }] },
      };
    });

    const res = await api.get('/stocks', { forceRetry: true, retryBaseDelayMs: 5 });
    expect(calls).toBe(2);
    expect(res.data.data[0].symbol).toBe('TCS');
  });

  it('does NOT retry state-changing POST requests on 503 and preserves authenticated user session', async () => {
    tokenStorage.setUser({ id: 'u1', name: 'Beta User', email: 'beta@example.com', role: 'user' });
    tokenStorage.setCSRFToken('csrf.123.u1.sig');

    let postCalls = 0;
    api.defaults.adapter = vi.fn(async (config) => {
      postCalls += 1;
      const err = new Error('Service Unavailable');
      err.response = { status: 503, data: { message: 'Database temporarily offline' } };
      err.config = config;
      throw err;
    });

    await expect(
      api.post('/portfolio/holdings', { stockSymbol: 'TCS' }, { forceRetry: true, retryBaseDelayMs: 5 })
    ).rejects.toMatchObject({ status: 503 });

    expect(postCalls).toBe(1); // Never retried!
    expect(tokenStorage.getUser()?.email).toBe('beta@example.com'); // Session preserved!
  });
});
