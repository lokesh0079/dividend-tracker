import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import PersonalDividendCalendarPage from '../pages/public/PersonalDividendCalendarPage';
import personalDividendService from '../services/personalDividendService';

const mockUseAuth = vi.fn();

vi.mock('../context/AuthContext', () => ({
  useAuth: () => mockUseAuth(),
}));

vi.mock('../services/personalDividendService', () => ({
  default: {
    getPersonalCalendar: vi.fn(),
    getPersonalEventById: vi.fn(),
    verifyPersonalEvent: vi.fn(),
    getScannerStatus: vi.fn(),
  },
}));

vi.mock('../services/priceStreamService', () => ({
  subscribeToPriceStream: vi.fn(() => () => {}),
}));

describe('Phase 9 Stage 4 — PersonalDividendCalendarPage UI', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('prompts unauthenticated users to sign in', () => {
    mockUseAuth.mockReturnValue({ isAuthenticated: false, loading: false });
    render(
      <MemoryRouter>
        <PersonalDividendCalendarPage />
      </MemoryRouter>
    );
    expect(screen.getByText(/Private Personal Dividend Calendar/i)).toBeInTheDocument();
    expect(screen.getByText(/Sign In via Portfolio/i)).toBeInTheDocument();
  });

  it('renders personal events with separate badges, inspects raw payload, and submits verification', async () => {
    mockUseAuth.mockReturnValue({ isAuthenticated: true, loading: false });

    const sampleEvent = {
      _id: 'ev1',
      isin: 'INE467B01029',
      companyName: 'Tata Consultancy Services Ltd.',
      symbols: [{ symbol: 'TCS', exchange: 'NSE', instrumentKey: 'NSE_EQ|INE467B01029' }],
      source: 'UPSTOX_REPORTED',
      verificationStatus: 'PENDING_VERIFICATION',
      eventStatus: 'UPDATED',
      dividendType: 'INTERIM',
      dividendAmount: 12,
      exDate: '2026-11-20T00:00:00.000Z',
      revisionNumber: 2,
      revisionHistory: [{ revisionNumber: 1, changedFields: ['dividendAmount'], changedAt: '2026-11-15T00:00:00.000Z' }],
      rawProviderPayload: { isin: 'INE467B01029', expiry_date: '2026-11-20', amount: 12 },
    };

    personalDividendService.getPersonalCalendar.mockResolvedValue({
      data: [sampleEvent],
      summary: { total: 1, pendingVerification: 1, verified: 0, updated: 1, cancelled: 0 },
    });
    personalDividendService.getScannerStatus.mockResolvedValue({
      data: { tokenHealth: { status: 'NOT_CONFIGURED' }, checkpoints: [] },
    });
    personalDividendService.getPersonalEventById.mockResolvedValue({ data: sampleEvent });
    personalDividendService.verifyPersonalEvent.mockResolvedValue({
      data: { ...sampleEvent, verificationStatus: 'VERIFIED', verificationReference: 'https://nseindia.com/filing' },
    });

    render(
      <MemoryRouter>
        <PersonalDividendCalendarPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Tata Consultancy Services Ltd.')).toBeInTheDocument();
    });
    expect(screen.getByText('UPSTOX_REPORTED')).toBeInTheDocument();
    expect(screen.getByText('PENDING_VERIFICATION')).toBeInTheDocument();
    expect(screen.getByText('UPDATED')).toBeInTheDocument();

    fireEvent.click(screen.getByText('Inspect / Verify'));

    await waitFor(() => {
      expect(screen.getByText(/Raw Upstox Provider Payload/i)).toBeInTheDocument();
    });

    const input = screen.getByPlaceholderText(/nseindia\.com/i);
    fireEvent.change(input, { target: { value: 'https://nseindia.com/filing' } });
    fireEvent.click(screen.getByText('Mark as VERIFIED'));

    await waitFor(() => {
      expect(personalDividendService.verifyPersonalEvent).toHaveBeenCalledWith(
        'ev1',
        'https://nseindia.com/filing'
      );
    });
  });
});
