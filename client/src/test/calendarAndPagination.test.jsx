import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Pagination from '../components/common/Pagination';
import DividendCalendarPage from '../pages/public/DividendCalendarPage';
import { useAuth } from '../context/AuthContext';
import dividendService from '../services/dividendService';
import personalDividendService from '../services/personalDividendService';
import { getIstTodayParts } from '../utils/istDate';

vi.mock('../context/AuthContext', () => ({
  useAuth: vi.fn(),
}));

vi.mock('../services/dividendService', () => ({
  default: {
    getCalendarDividends: vi.fn(),
  },
}));

vi.mock('../services/personalDividendService', () => ({
  default: {
    getPersonalCalendar: vi.fn(),
  },
}));

describe('Pagination & DividendCalendarPage Tests', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('Pagination renders bounded sliding page window for 8,331 instruments instead of 463 buttons', () => {
    render(
      <Pagination
        currentPage={50}
        totalItems={8331}
        pageSize={18}
        onPageChange={() => {}}
      />
    );
    const buttons = screen.getAllByRole('button');
    // Prev + 1 + 49,50,51 + 463 + Next = at most 7 buttons
    expect(buttons.length).toBeLessThanOrEqual(8);
    expect(screen.getByText('463')).toBeInTheDocument();
    expect(screen.getByText('50')).toBeInTheDocument();
  });

  it('DividendCalendarPage merges authenticated personal events on the current IST month grid and opens modal on click', async () => {
    useAuth.mockReturnValue({ isAuthenticated: true, loading: false });
    const istToday = getIstTodayParts();

    dividendService.getCalendarDividends.mockResolvedValue({ success: true, data: [] });
    personalDividendService.getPersonalCalendar.mockResolvedValue({
      success: true,
      data: [
        {
          _id: 'cal_ev_1',
          isin: 'INE0N2201019',
          companyName: 'FUSION CX LIMITED',
          symbols: [{ symbol: 'FUSION', exchange: 'NSE', instrumentKey: 'NSE_EQ|INE0N2201019' }],
          dividendAmount: 0.75,
          dividendType: 'FINAL',
          exDate: `${istToday.isoDate}T00:00:00.000Z`,
          recordDate: `${istToday.isoDate}T00:00:00.000Z`,
          announcementDate: '2026-11-16T00:00:00.000Z',
          paymentDate: null,
          source: 'UPSTOX_REPORTED',
          verificationStatus: 'PENDING_VERIFICATION',
          eventStatus: 'ACTIVE',
          datePhase: 'EX_DATE_TODAY',
        },
      ],
    });

    render(
      <MemoryRouter>
        <DividendCalendarPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('FUSION CX LIMITED')).toBeInTheDocument();
    });
    expect(screen.getAllByText(/FUSION/).length).toBeGreaterThan(0);

    fireEvent.click(screen.getByText('FUSION CX LIMITED'));
    await waitFor(() => {
      expect(screen.getByText('Dividend Ex-Date Details')).toBeInTheDocument();
      expect(screen.getAllByText('Not announced').length).toBeGreaterThan(1);
      expect(screen.getAllByText('EX-DATE TODAY').length).toBeGreaterThan(0);
    });
  });
});
