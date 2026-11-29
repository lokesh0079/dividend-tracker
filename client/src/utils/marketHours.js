// Fixed & major Indian exchange holidays (NSE/BSE) for 2025-2027
const EXCHANGE_HOLIDAYS = new Set([
  '2025-01-26', '2025-02-26', '2025-03-14', '2025-03-31', '2025-04-10',
  '2025-04-14', '2025-04-18', '2025-05-01', '2025-08-15', '2025-08-27',
  '2025-10-02', '2025-10-21', '2025-10-22', '2025-11-05', '2025-12-25',
  '2026-01-26', '2026-03-03', '2026-03-26', '2026-03-31', '2026-04-03',
  '2026-04-14', '2026-05-01', '2026-05-28', '2026-06-26', '2026-08-15',
  '2026-09-14', '2026-10-02', '2026-10-20', '2026-11-10', '2026-12-25',
  '2027-01-26', '2027-03-22', '2027-03-26', '2027-04-14', '2027-05-01',
  '2027-08-15', '2027-10-02', '2027-10-29', '2027-12-25',
]);

/**
 * Calculate Indian Stock Market (NSE / BSE) operational status
 * Regular Trading Hours: Monday - Friday, 09:15 AM to 03:30 PM IST (UTC+5:30), excluding exchange holidays
 */
export function getIndianMarketStatus(currentDate = new Date()) {
  const istOffsetMinutes = 330; // 5 hours 30 mins
  const utcTime = currentDate.getTime() + (currentDate.getTimezoneOffset() * 60000);
  const istDate = new Date(utcTime + (istOffsetMinutes * 60000));

  const dayOfWeek = istDate.getDay(); // 0 is Sunday, 6 is Saturday
  const hours = istDate.getHours();
  const minutes = istDate.getMinutes();
  const seconds = istDate.getSeconds();
  const currentSecondsOfDay = hours * 3600 + minutes * 60 + seconds;

  const marketOpenSeconds = (9 * 60 + 15) * 60; // 09:15:00 AM
  const marketCloseSeconds = (15 * 60 + 30) * 60; // 03:30:00 PM

  const isoDate = `${istDate.getFullYear()}-${String(istDate.getMonth() + 1).padStart(2, '0')}-${String(istDate.getDate()).padStart(2, '0')}`;
  const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
  const isHoliday = EXCHANGE_HOLIDAYS.has(isoDate);
  const isDuringTradingHours =
    currentSecondsOfDay >= marketOpenSeconds && currentSecondsOfDay < marketCloseSeconds;

  const isOpen = !isWeekend && !isHoliday && isDuringTradingHours;

  let sessionMessage = '';
  let closingCountdown = null;

  if (isOpen) {
    const secsLeft = marketCloseSeconds - currentSecondsOfDay;
    const hLeft = Math.floor(secsLeft / 3600);
    const mLeft = Math.floor((secsLeft % 3600) / 60);
    const sLeft = secsLeft % 60;
    closingCountdown = `${String(hLeft).padStart(2, '0')}h ${String(mLeft).padStart(2, '0')}m ${String(sLeft).padStart(2, '0')}s`;
    sessionMessage = `Closes in ${closingCountdown} (at 03:30 PM IST)`;
  } else if (isWeekend) {
    sessionMessage = 'Weekend: Next regular session opens Monday at 09:15 AM IST';
  } else if (isHoliday) {
    sessionMessage = 'Exchange Holiday: Regular equity trading is closed today';
  } else if (currentSecondsOfDay < marketOpenSeconds) {
    const secsToOpen = marketOpenSeconds - currentSecondsOfDay;
    const hToOpen = Math.floor(secsToOpen / 3600);
    const mToOpen = Math.floor((secsToOpen % 3600) / 60);
    sessionMessage = `Pre-market: Opens in ${hToOpen}h ${mToOpen}m (at 09:15 AM IST)`;
  } else {
    sessionMessage = 'MARKET CLOSED (Closed at 03:30 PM IST) — Showing last closing price; dividend scanner stays active';
  }

  const timeStringIST = istDate.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  });

  return {
    isOpen,
    isHoliday,
    isWeekend,
    closingCountdown,
    statusText: isOpen ? 'Market Open' : 'Market Closed',
    sessionMessage,
    istTimeString: `${timeStringIST} IST`,
    exchange: 'NSE / BSE',
  };
}
