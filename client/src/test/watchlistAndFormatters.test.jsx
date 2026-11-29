import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { formatStockPrice, formatOptionalDate } from '../utils/formatters';
import WatchlistPanel from '../components/portfolio/WatchlistPanel';
import StockDetailsPage from '../pages/public/StockDetailsPage';
import watchlistService from '../services/watchlistService';
import stockService from '../services/stockService';
import { AuthProvider } from '../context/AuthContext';

vi.mock('../services/watchlistService', () => ({
  default: {
    getWatchlist: vi.fn(),
    addToWatchlist: vi.fn(),
    removeFromWatchlist: vi.fn(),
  },
}));

vi.mock('../services/stockService', () => ({
  default: {
    getStocks: vi.fn(),
    getStockBySymbol: vi.fn(),
  },
}));

vi.mock('../services/priceStreamService', () => ({
  subscribeToPriceStream: vi.fn(() => () => {}),
}));

describe('WatchlistPanel & Financial Formatters', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('never formats unavailable stock price as ₹0 and shows Not announced for null dates', () => {
    expect(formatStockPrice(0)).toBe('Unavailable');
    expect(formatStockPrice(null)).toBe('Unavailable');
    expect(formatStockPrice(2572.5)).toContain('2,572.50');
    expect(formatOptionalDate(null)).toBe('Not announced');
  });

  it('renders watchlisted stocks and removes items cleanly', async () => {
    watchlistService.getWatchlist.mockResolvedValue({
      data: [
        {
          watchlistId: 'wl1',
          symbol: 'TCS',
          exchange: 'NSE',
          isin: 'INE467B01029',
          instrumentKey: 'NSE_EQ|INE467B01029',
          name: 'Tata Consultancy Services Ltd.',
          currentPrice: 2572.5,
          change: -67.8,
          changePercent: -2.57,
          dataClassification: 'REAL_TIME',
          priceSourceType: 'REST_SNAPSHOT',
          priceDataSource: 'Upstox Market Quotes V3',
        },
      ],
    });
    watchlistService.removeFromWatchlist.mockResolvedValue({ success: true });

    render(
      <MemoryRouter>
        <WatchlistPanel isAuthenticated />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/TCS • NSE/)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTitle('Remove from watchlist'));
    await waitFor(() => {
      expect(watchlistService.removeFromWatchlist).toHaveBeenCalledWith('wl1');
    });
  });

  it('renders StockDetailsPage for BSE exchange cleanly without missing icon crashes', async () => {
    stockService.getStockBySymbol.mockResolvedValue({
      success: true,
      data: {
        _id: 's_bse',
        symbol: 'TCS',
        exchange: 'BSE',
        name: 'TATA CONSULTANCY SERVICES LTD.',
        isin: 'INE467B01029',
        instrumentKey: 'BSE_EQ|INE467B01029',
        currentPrice: 2575,
        change: -65,
        changePercent: -2.46,
        dataClassification: 'REAL_TIME',
        priceSourceType: 'REST_SNAPSHOT',
        publishedDividends: [],
        historicalPrices: [],
      },
    });
    watchlistService.getWatchlist.mockResolvedValue({ data: [] });

    render(
      <MemoryRouter initialEntries={['/stocks/TCS?exchange=BSE']}>
        <AuthProvider>
          <StockDetailsPage />
        </AuthProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('TATA CONSULTANCY SERVICES LTD.')).toBeInTheDocument();
    });
    expect(screen.getByText(/TCS • BSE/)).toBeInTheDocument();
  });
});
