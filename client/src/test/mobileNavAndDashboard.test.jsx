import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Header from '../components/common/Header';
import DividendTable from '../components/dividends/DividendTable';

const mockLogout = vi.fn();
let mockAuthValue = {
  user: null,
  isAuthenticated: false,
  isAdmin: false,
  isUser: false,
  logout: mockLogout,
};

vi.mock('../context/AuthContext', () => ({
  useAuth: () => mockAuthValue,
}));

vi.mock('../context/ThemeContext', () => ({
  useTheme: () => ({ theme: 'dark', toggleTheme: vi.fn() }),
}));

vi.mock('../services/stockService', () => ({
  default: {
    getMarketIndices: vi.fn().mockResolvedValue({ success: false }),
  },
}));

vi.mock('../services/priceStreamService', () => ({
  subscribeToPriceStream: vi.fn(() => () => {}),
}));

describe('Phase 2 — Mobile Navigation & Responsive Dividend Cards', () => {
  const originalMatchMedia = window.matchMedia;

  beforeEach(() => {
    mockAuthValue = {
      user: null,
      isAuthenticated: false,
      isAdmin: false,
      isUser: false,
      logout: mockLogout,
    };
  });

  afterEach(() => {
    window.matchMedia = originalMatchMedia;
  });

  it('toggles accessible mobile drawer with aria-expanded and closes on Escape', () => {
    render(
      <MemoryRouter>
        <Header />
      </MemoryRouter>
    );

    const menuBtn = screen.getByRole('button', { name: /open navigation menu/i });
    expect(menuBtn).toHaveAttribute('aria-expanded', 'false');
    expect(menuBtn).toHaveAttribute('aria-controls', 'mobile-nav-drawer');

    fireEvent.click(menuBtn);
    expect(menuBtn).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('navigation', { name: /mobile navigation/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/mobile stock search/i)).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(menuBtn).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('navigation', { name: /mobile navigation/i })).not.toBeInTheDocument();
  });

  it('shows Personal Calendar and Sign Out inside mobile drawer for authenticated users', () => {
    mockAuthValue = {
      user: { name: 'Asha Investor', email: 'asha@example.com', role: 'user' },
      isAuthenticated: true,
      isAdmin: false,
      isUser: true,
      logout: mockLogout,
    };

    render(
      <MemoryRouter>
        <Header />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole('button', { name: /open navigation menu/i }));
    const drawer = screen.getByRole('navigation', { name: /mobile navigation/i });
    expect(drawer).toHaveTextContent('Personal Calendar');
    expect(drawer).toHaveTextContent('Asha Investor');

    const signOutBtn = within(drawer).getByRole('button', { name: /sign out/i });
    fireEvent.click(signOutBtn);
    expect(mockLogout).toHaveBeenCalledTimes(1);
  });

  it('renders mobile dividend cards instead of table on <768px viewports', () => {
    window.matchMedia = vi.fn().mockImplementation((query) => ({
      matches: query === '(max-width: 767px)',
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));

    const rows = [
      {
        _id: 'div_mobile_1',
        stockSymbol: 'INFY',
        companyName: 'Infosys Ltd.',
        exchange: 'NSE',
        currentPrice: 1620.5,
        dividendPerShare: 21,
        dividendYield: 1.3,
        exDividendDate: '2026-10-20T00:00:00.000Z',
        recordDate: '2026-10-20T00:00:00.000Z',
        financialYear: 'FY 2026-27',
        dividendType: 'Interim',
        status: 'Upcoming',
      },
    ];

    render(<DividendTable dividends={rows} onSort={() => {}} />);
    expect(screen.getByTestId('dividend-mobile-cards')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.getByText('Infosys Ltd.')).toBeInTheDocument();
    expect(screen.getByText('1.30%')).toBeInTheDocument();
  });
});
