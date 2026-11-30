import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import StockMarketPage from '../pages/public/StockMarketPage';
import stockService from '../services/stockService';

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ isAuthenticated: false, user: null }),
}));

vi.mock('../services/stockService', () => ({
  default: {
    searchInvestments: vi.fn(),
    getMarketStatus: vi.fn().mockResolvedValue({ success: true, data: { isOpen: false, status: 'MARKET CLOSED' } }),
    getHistoricalPrices: vi.fn().mockResolvedValue({ success: true, data: [] }),
  },
}));

vi.mock('../services/priceStreamService', () => ({
  subscribeToPriceStream: vi.fn(() => () => {}),
}));

describe('StockMarketPage — Bifurcated All / Shares / Mutual Funds Search', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    stockService.searchInvestments.mockResolvedValue({
      success: true,
      assetType: 'ALL',
      shares: {
        items: [
          {
            _id: 's1',
            assetCategory: 'SHARE',
            name: 'HDFC BANK LTD',
            symbol: 'HDFCBANK',
            exchange: 'NSE',
            isin: 'INE040A01034',
            instrumentKey: 'NSE_EQ|INE040A01034',
            currentPrice: 1750,
            change: 10,
            changePercent: 0.57,
            dataClassification: 'REAL_TIME',
          },
        ],
        pagination: { page: 1, limit: 18, total: 1, pages: 1 },
      },
      mutualFunds: {
        items: [
          {
            _id: 'm1',
            assetCategory: 'MUTUAL_FUND',
            amcName: 'HDFC Mutual Fund',
            schemeName: 'HDFC Top 100 Fund - Direct Plan',
            schemeCategory: 'Open Ended Schemes(Large Cap)',
            planType: 'Direct',
            optionType: 'Growth',
            schemeCode: '119062',
            isin: 'INF179K01YV8',
            nav: 1024.55,
            navDate: '2026-11-27T00:00:00.000Z',
            source: 'AMFI_INDIA',
          },
        ],
        pagination: { page: 1, limit: 18, total: 1, pages: 1 },
      },
    });
  });

  const renderPage = () =>
    render(
      <MemoryRouter initialEntries={['/stocks?search=HDFC']}>
        <StockMarketPage />
      </MemoryRouter>
    );

  it('displays separated Equity Shares and Mutual Fund Schemes under All and preserves search query when switching filters', async () => {
    renderPage();

    await waitFor(() => {
      expect(screen.getByText('Equity Shares (NSE / BSE)')).toBeInTheDocument();
      expect(screen.getByText('Mutual Fund Schemes (AMFI)')).toBeInTheDocument();
    });

    expect(screen.getAllByText('HDFC BANK LTD').length).toBeGreaterThan(0);
    expect(screen.getByText('HDFC Top 100 Fund - Direct Plan')).toBeInTheDocument();
    expect(screen.getByText('₹1024.5500')).toBeInTheDocument();

    // Switch to Mutual Funds tab — search query "HDFC" must be preserved
    fireEvent.click(screen.getByRole('tab', { name: 'Mutual Funds' }));
    await waitFor(() => {
      expect(stockService.searchInvestments).toHaveBeenLastCalledWith(
        expect.objectContaining({ assetType: 'MUTUAL_FUNDS', search: 'HDFC' })
      );
    });
    expect(screen.queryByText('Equity Shares (NSE / BSE)')).not.toBeInTheDocument();
    expect(screen.getByText('Mutual Fund Schemes (AMFI)')).toBeInTheDocument();

    // Switch to Shares tab — search query "HDFC" still preserved
    fireEvent.click(screen.getByRole('tab', { name: 'Shares' }));
    await waitFor(() => {
      expect(stockService.searchInvestments).toHaveBeenLastCalledWith(
        expect.objectContaining({ assetType: 'SHARES', search: 'HDFC' })
      );
    });
    expect(screen.getByText('Equity Shares (NSE / BSE)')).toBeInTheDocument();
    expect(screen.queryByText('Mutual Fund Schemes (AMFI)')).not.toBeInTheDocument();
  });
});
