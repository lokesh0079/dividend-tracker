import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import ApiStatusBanner from '../components/common/ApiStatusBanner';
import HomePage from '../pages/public/HomePage';

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ isAuthenticated: false }),
}));

const mockGetDashboardStats = vi.fn();
const mockGetUpcomingDividends = vi.fn();
const mockGetMarketIndices = vi.fn();

vi.mock('../services/dividendService', () => ({
  default: {
    getDashboardStats: (...args) => mockGetDashboardStats(...args),
    getUpcomingDividends: (...args) => mockGetUpcomingDividends(...args),
  },
}));

vi.mock('../services/stockService', () => ({
  default: {
    getMarketIndices: (...args) => mockGetMarketIndices(...args),
  },
}));

vi.mock('../services/priceStreamService', () => ({
  subscribeToPriceStream: vi.fn(() => () => {}),
}));

describe('Phase 3 — Offline Public Cache & Stale Data UX', () => {
  const originalOnLine = Object.getOwnPropertyDescriptor(Navigator.prototype, 'onLine');

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    if (originalOnLine) {
      Object.defineProperty(Navigator.prototype, 'onLine', originalOnLine);
    }
  });

  it('ApiStatusBanner displays stale warning and last updated timestamp when offline cached', () => {
    render(
      <ApiStatusBanner
        isLive={false}
        isOfflineCached={true}
        lastUpdatedAt="2026-12-01T10:30:00.000Z"
        onRetry={() => {}}
      />
    );

    expect(screen.getByText(/Offline Cached Snapshot:/i)).toBeInTheDocument();
    expect(screen.getByText(/may be outdated/i)).toBeInTheDocument();
    expect(screen.getByText(/Last updated:/i)).toBeInTheDocument();
  });

  it('HomePage renders cached public stats/dividends and marks live indices Unavailable when offline', async () => {
    Object.defineProperty(Navigator.prototype, 'onLine', {
      configurable: true,
      get: () => false,
    });

    mockGetDashboardStats.mockResolvedValue({
      success: true,
      data: {
        totalListedStocks: 8331,
        totalAnnouncements: 42,
        upcomingCount: 7,
        announcedThisMonth: 3,
        highestYield: 4.5,
      },
    });
    mockGetMarketIndices.mockRejectedValue(new Error('Network Error'));
    mockGetUpcomingDividends.mockResolvedValue({
      success: true,
      data: [
        {
          _id: 'cached_div_1',
          stockSymbol: 'TCS',
          companyName: 'Tata Consultancy Services Ltd.',
          exchange: 'NSE',
          currentPrice: 3900,
          dividendPerShare: 24,
          dividendYield: 0.62,
          exDividendDate: '2026-12-10T00:00:00.000Z',
          financialYear: 'FY 2026-27',
          dividendType: 'Interim',
          status: 'Upcoming',
          dataSource: 'Official Exchange Filing',
        },
      ],
    });

    render(
      <MemoryRouter>
        <HomePage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('CACHED OFFLINE SNAPSHOT')).toBeInTheDocument();
    });
    expect(screen.getByText('8,331')).toBeInTheDocument();
    expect(screen.getByText('Tata Consultancy Services Ltd.')).toBeInTheDocument();
    expect(screen.getAllByText('Unavailable').length).toBeGreaterThanOrEqual(2);
  });
});
