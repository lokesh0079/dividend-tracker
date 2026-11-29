import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import DividendTable from '../components/dividends/DividendTable';

describe('DividendTable Regression Tests', () => {
  it('renders backend Dividend records using stockSymbol and _id without crashing', () => {
    const backendDividends = [
      {
        _id: 'div_1',
        stockSymbol: 'TCS',
        companyName: 'Tata Consultancy Services Ltd.',
        exchange: 'NSE',
        currentPrice: 2583.1,
        dividendPerShare: 12,
        dividendYield: 0.46,
        exDividendDate: '2026-10-14T00:00:00.000Z',
        recordDate: '2026-10-14T00:00:00.000Z',
        financialYear: 'FY 2026-27',
        dividendType: 'Interim',
        status: 'Upcoming',
        dataSource: 'Official Exchange Filing',
      },
    ];

    render(<DividendTable dividends={backendDividends} onSort={() => {}} />);
    expect(screen.getByText('Tata Consultancy Services Ltd.')).toBeInTheDocument();
    expect(screen.getByText('TCS')).toBeInTheDocument();
    expect(screen.getByText('TC')).toBeInTheDocument();
    expect(screen.getByText('0.46%')).toBeInTheDocument();
  });
});
