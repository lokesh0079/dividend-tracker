import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import UpcomingDividendsPage from '../pages/public/UpcomingDividendsPage';
import { useAuth } from '../context/AuthContext';
import dividendService from '../services/dividendService';
import personalDividendService from '../services/personalDividendService';

vi.mock('../context/AuthContext', () => ({
  useAuth: vi.fn(),
}));

vi.mock('../services/dividendService', () => ({
  default: {
    getDividends: vi.fn(),
  },
}));

vi.mock('../services/personalDividendService', () => ({
  default: {
    getUnifiedDividends: vi.fn(),
    getScannerStatus: vi.fn(),
  },
}));

describe('UpcomingDividendsPage Unified Dashboard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows only public official dividends and privacy sign-in prompt without fake 0 total detected when signed out', async () => {
    useAuth.mockReturnValue({ isAuthenticated: false, loading: false });
    dividendService.getDividends.mockResolvedValue({
      success: true,
      data: [],
      pagination: { total: 0, page: 1, pages: 1 },
    });

    render(
      <MemoryRouter>
        <UpcomingDividendsPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/No upcoming dividend announcements have been discovered yet/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/Sign in required to view your private Upstox-reported corporate actions/i)).toBeInTheDocument();
    expect(screen.queryByText(/0 total detected/i)).not.toBeInTheDocument();
  });

  it('renders unified official + private rows and honest user coverage metrics when signed in', async () => {
    useAuth.mockReturnValue({ isAuthenticated: true, loading: false });
    personalDividendService.getUnifiedDividends.mockResolvedValue({
      success: true,
      data: [
        {
          _id: 'pub_1',
          originType: 'PUBLIC_OFFICIAL',
          companyName: 'Official Corp Ltd',
          stockSymbol: 'OFFICIALCO',
          exchange: 'NSE',
          exchanges: ['NSE'],
          isin: 'INE001A01001',
          dividendPerShare: 10,
          dividendType: 'FINAL',
          currentPrice: 500,
          priceClassification: 'END_OF_DAY',
          dividendYield: 2,
          exDate: '2026-12-20T00:00:00.000Z',
          source: 'OFFICIAL',
          verificationStatus: 'VERIFIED',
          eventStatus: 'ACTIVE',
        },
        {
          _id: 'per_1',
          personalEventId: 'per_1',
          originType: 'PERSONAL_UPSTOX',
          companyName: 'Upstox Discovered Ltd',
          stockSymbol: 'UPSTOXCO',
          exchange: 'BSE',
          exchanges: ['NSE', 'BSE'],
          isin: 'INE002A01002',
          dividendPerShare: 5,
          dividendType: 'INTERIM',
          currentPrice: null,
          dividendYield: null,
          exDate: '2026-12-22T00:00:00.000Z',
          paymentDate: null,
          source: 'UPSTOX_REPORTED',
          verificationStatus: 'PENDING_VERIFICATION',
          eventStatus: 'UPDATED',
        },
      ],
      pagination: { total: 2, page: 1, pages: 1 },
      tabCounts: { Upcoming: 2, Announced: 1, Paid: 0, Historical: 267, PendingVerification: 267, ALL: 269 },
      summary: {
        publicPublished: 1,
        personal: { total: 267, active: 267, future: 1, historical: 266, pendingVerification: 267 },
      },
    });
    personalDividendService.getScannerStatus.mockResolvedValue({
      success: true,
      data: {
        progress: {
          scannedIsins: 559,
          totalEligibleIsins: 5830,
          remainingIsins: 5271,
          failedCount: 0,
          progressPercent: 9.59,
          priorityIntervalMinutes: 30,
          universeIntervalMinutes: 10,
          universeBatchSize: 250,
          lastSuccessfulScanAt: '2026-11-27T15:47:44.822Z',
          nextScheduledScanAt: '2026-11-27T15:57:44.822Z',
          estimatedRemainingWallClockMinutes: 220,
        },
      },
    });

    render(
      <MemoryRouter>
        <UpcomingDividendsPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Official Corp Ltd')).toBeInTheDocument();
      expect(screen.getByText('Upstox Discovered Ltd')).toBeInTheDocument();
    });
    expect(screen.getByText(/Personal Calendar \(267 detected\)/i)).toBeInTheDocument();
    expect(screen.getByText('OFFICIAL')).toBeInTheDocument();
    expect(screen.getByText('UPSTOX REPORTED')).toBeInTheDocument();
    expect(screen.getByText('PENDING VERIFICATION')).toBeInTheDocument();
    expect(screen.getByText('UPDATED')).toBeInTheDocument();
    expect(screen.getByText('Unavailable')).toBeInTheDocument();
  });
});
