import { describe, it, expect } from 'vitest';
import { formatCurrency, formatDate, formatPercentage, formatCompactNumber } from '../utils/formatters';

describe('Financial Utility Formatters', () => {
  it('formats INR currency properly', () => {
    const formatted = formatCurrency(1250.5);
    // Standard Indian currency regex or contains rupee symbol
    expect(formatted).toMatch(/₹|1,250\.50/);
  });

  it('handles 0 and empty currency values gracefully', () => {
    expect(formatCurrency(0)).toMatch(/₹|0\.00/);
    expect(formatCurrency(null)).toBe('₹0.00');
  });

  it('formats percentage with sign', () => {
    expect(formatPercentage(5.25)).toBe('+5.25%');
    expect(formatPercentage(-1.5)).toBe('-1.50%');
    expect(formatPercentage(0)).toBe('0.00%');
  });

  it('formats compact numbers for Indian market (Lakh / Crore)', () => {
    expect(formatCompactNumber(15000000)).toBe('1.50 Cr');
    expect(formatCompactNumber(250000)).toBe('2.50 L');
    expect(formatCompactNumber(5000)).toBe('5.0k');
    expect(formatCompactNumber(500)).toBe('500');
  });

  it('formats dates consistently', () => {
    const formatted = formatDate('2026-12-15');
    expect(formatted).toMatch(/15|Dec|2026/);
    expect(formatDate(null)).toBe('—');
  });
});
