import { describe, it, expect } from 'vitest';
import { getIndianMarketStatus } from '../utils/marketHours';

describe('Indian Stock Market Operational Status Helper', () => {
  it('correctly reports market closed on Sunday', () => {
    // 2026-11-29 is a Sunday
    const sundayDate = new Date('2026-11-29T11:00:00Z');
    const status = getIndianMarketStatus(sundayDate);
    expect(status.isOpen).toBe(false);
    expect(status.statusText).toBe('Market Closed');
    expect(status.sessionMessage).toContain('Weekend');
  });

  it('correctly reports market open during trading hours on weekday with countdown', () => {
    // 2026-11-27 05:00:00 UTC = 10:30:00 AM IST (Friday)
    const tradingHoursDate = new Date('2026-11-27T05:00:00Z');
    const status = getIndianMarketStatus(tradingHoursDate);
    expect(status.isOpen).toBe(true);
    expect(status.statusText).toBe('Market Open');
    expect(status.closingCountdown).toBe('05h 00m 00s');
    expect(status.sessionMessage).toContain('Closes in 05h 00m 00s');
  });

  it('correctly reports market closed on official exchange holiday', () => {
    // 2026-01-26 05:00:00 UTC = 10:30:00 AM IST (Monday - Republic Day holiday)
    const holidayDate = new Date('2026-01-26T05:00:00Z');
    const status = getIndianMarketStatus(holidayDate);
    expect(status.isOpen).toBe(false);
    expect(status.isHoliday).toBe(true);
    expect(status.sessionMessage).toContain('Exchange Holiday');
  });

  it('correctly reports market closed outside trading hours on weekday', () => {
    // 2026-11-24 13:00:00 UTC = 06:30:00 PM IST (Tuesday, post market close)
    const afterHoursDate = new Date('2026-11-24T13:00:00Z');
    const status = getIndianMarketStatus(afterHoursDate);
    expect(status.isOpen).toBe(false);
    expect(status.statusText).toBe('Market Closed');
  });
});
