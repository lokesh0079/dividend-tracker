import mongoose from 'mongoose';
import dotenv from 'dotenv';
import Stock from '../models/Stock.js';
import Dividend from '../models/Dividend.js';
import User from '../models/User.js';
import { connectDB, disconnectDB } from '../config/db.js';

dotenv.config();

export const SEED_STOCKS = [
  {
    symbol: 'TCS',
    name: 'Tata Consultancy Services Ltd.',
    isin: 'INE467B01029',
    exchange: 'NSE',
    sector: 'Information Technology',
    industry: 'Computers - Software',
    currentPrice: 4120.00,
    previousClose: 4062.20,
    change: 57.80,
    changePercent: 1.42,
    dayHigh: 4145.00,
    dayLow: 4055.10,
    yearHigh52: 4585.90,
    yearLow52: 3313.00,
    volume: 1845230,
    marketCap: '14.92 Lakh Cr',
    peRatio: 31.2,
    dividendYield: 1.82,
    priceDataSource: 'NSE Official Closing Quote',
    priceLastUpdated: new Date(),
    isRealtime: false,
    historicalPrices: [
      { date: '17 Nov', price: 4020 },
      { date: '18 Nov', price: 4045 },
      { date: '19 Nov', price: 4030 },
      { date: '20 Nov', price: 4085 },
      { date: '21 Nov', price: 4062 },
      { date: '24 Nov', price: 4120 },
    ],
  },
  {
    symbol: 'INFY',
    name: 'Infosys Limited',
    isin: 'INE009A01021',
    exchange: 'NSE',
    sector: 'Information Technology',
    industry: 'Computers - Software',
    currentPrice: 1850.50,
    previousClose: 1834.90,
    change: 15.60,
    changePercent: 0.85,
    dayHigh: 1862.00,
    dayLow: 1830.00,
    yearHigh52: 1991.45,
    yearLow52: 1358.35,
    volume: 4210900,
    marketCap: '7.68 Lakh Cr',
    peRatio: 26.8,
    dividendYield: 2.27,
    priceDataSource: 'NSE Official Closing Quote',
    priceLastUpdated: new Date(),
    isRealtime: false,
    historicalPrices: [
      { date: '17 Nov', price: 1810 },
      { date: '18 Nov', price: 1825 },
      { date: '19 Nov', price: 1820 },
      { date: '20 Nov', price: 1840 },
      { date: '21 Nov', price: 1835 },
      { date: '24 Nov', price: 1850.50 },
    ],
  },
  {
    symbol: 'COALINDIA',
    name: 'Coal India Limited',
    isin: 'INE522F01014',
    exchange: 'NSE',
    sector: 'Energy & Mining',
    industry: 'Coal Mining',
    currentPrice: 430.80,
    previousClose: 421.95,
    change: 8.85,
    changePercent: 2.10,
    dayHigh: 434.50,
    dayLow: 422.00,
    yearHigh52: 527.40,
    yearLow52: 320.15,
    volume: 6890120,
    marketCap: '2.65 Lakh Cr',
    peRatio: 8.4,
    dividendYield: 6.15,
    priceDataSource: 'NSE Official Closing Quote',
    priceLastUpdated: new Date(),
    isRealtime: false,
    historicalPrices: [
      { date: '17 Nov', price: 415 },
      { date: '18 Nov', price: 418 },
      { date: '19 Nov', price: 420 },
      { date: '20 Nov', price: 424 },
      { date: '21 Nov', price: 422 },
      { date: '24 Nov', price: 430.80 },
    ],
  },
  {
    symbol: 'VEDL',
    name: 'Vedanta Limited',
    isin: 'INE205A01025',
    exchange: 'BSE',
    sector: 'Metals & Mining',
    industry: 'Diversified Metals',
    currentPrice: 465.40,
    previousClose: 453.10,
    change: 12.30,
    changePercent: 2.72,
    dayHigh: 468.90,
    dayLow: 452.00,
    yearHigh52: 506.85,
    yearLow52: 207.85,
    volume: 8520000,
    marketCap: '1.73 Lakh Cr',
    peRatio: 14.2,
    dividendYield: 8.59,
    priceDataSource: 'BSE Official Closing Quote',
    priceLastUpdated: new Date(),
    isRealtime: false,
    historicalPrices: [
      { date: '17 Nov', price: 442 },
      { date: '18 Nov', price: 446 },
      { date: '19 Nov', price: 450 },
      { date: '20 Nov', price: 455 },
      { date: '21 Nov', price: 453 },
      { date: '24 Nov', price: 465.40 },
    ],
  },
  {
    symbol: 'ITC',
    name: 'ITC Limited',
    isin: 'INE154A01025',
    exchange: 'NSE',
    sector: 'Consumer FMCG',
    industry: 'Diversified FMCG',
    currentPrice: 475.25,
    previousClose: 472.40,
    change: 2.85,
    changePercent: 0.60,
    dayHigh: 478.00,
    dayLow: 471.50,
    yearHigh52: 528.55,
    yearLow52: 399.30,
    volume: 5310890,
    marketCap: '5.94 Lakh Cr',
    peRatio: 28.1,
    dividendYield: 3.34,
    priceDataSource: 'NSE Official Closing Quote',
    priceLastUpdated: new Date(),
    isRealtime: false,
    historicalPrices: [
      { date: '17 Nov', price: 468 },
      { date: '18 Nov', price: 470 },
      { date: '19 Nov', price: 471 },
      { date: '20 Nov', price: 473 },
      { date: '21 Nov', price: 472 },
      { date: '24 Nov', price: 475.25 },
    ],
  },
  {
    symbol: 'HDFCBANK',
    name: 'HDFC Bank Limited',
    isin: 'INE040A01034',
    exchange: 'NSE',
    sector: 'Banking & Finance',
    industry: 'Private Bank',
    currentPrice: 1740.10,
    previousClose: 1745.70,
    change: -5.60,
    changePercent: -0.32,
    dayHigh: 1754.00,
    dayLow: 1736.20,
    yearHigh52: 1794.00,
    yearLow52: 1363.55,
    volume: 7200450,
    marketCap: '13.26 Lakh Cr',
    peRatio: 18.4,
    dividendYield: 1.12,
    priceDataSource: 'NSE Official Closing Quote',
    priceLastUpdated: new Date(),
    isRealtime: false,
    historicalPrices: [
      { date: '17 Nov', price: 1760 },
      { date: '18 Nov', price: 1755 },
      { date: '19 Nov', price: 1750 },
      { date: '20 Nov', price: 1748 },
      { date: '21 Nov', price: 1746 },
      { date: '24 Nov', price: 1740.10 },
    ],
  },
];

export const SEED_DIVIDENDS = [
  {
    companyName: 'Tata Consultancy Services Ltd.',
    stockSymbol: 'TCS',
    exchange: 'NSE',
    currentPrice: 4120.00,
    dividendPerShare: 28.00,
    dividendYield: 1.82,
    dividendType: 'Interim',
    announcementDate: new Date('2026-11-10'),
    exDividendDate: new Date('2026-12-05'),
    recordDate: new Date('2026-12-06'),
    paymentDate: new Date('2026-12-24'),
    financialYear: 'FY 2026-27',
    dataSource: 'NSE Corporate Action Board Circular (Verified)',
    sourceUrl: 'https://www.nseindia.com/companies-listing/corporate-filings-actions',
    createdBy: 'System Seed Initializer',
    origin: 'Manual',
    publicationStatus: 'Published',
    verificationStatus: 'Verified',
    notes: '2nd Interim dividend of ₹28 per equity share declared at board meeting.',
  },
  {
    companyName: 'Infosys Limited',
    stockSymbol: 'INFY',
    exchange: 'NSE',
    currentPrice: 1850.50,
    dividendPerShare: 21.00,
    dividendYield: 2.27,
    dividendType: 'Interim',
    announcementDate: new Date('2026-11-12'),
    exDividendDate: new Date('2026-12-10'),
    recordDate: new Date('2026-12-11'),
    paymentDate: new Date('2026-12-30'),
    financialYear: 'FY 2026-27',
    dataSource: 'NSE Corporate Action Board Circular (Verified)',
    sourceUrl: 'https://www.nseindia.com/companies-listing/corporate-filings-actions',
    createdBy: 'System Seed Initializer',
    origin: 'Manual',
    publicationStatus: 'Published',
    verificationStatus: 'Verified',
    notes: 'Interim dividend approved for registered equity shareholders.',
  },
  {
    companyName: 'Coal India Limited',
    stockSymbol: 'COALINDIA',
    exchange: 'NSE',
    currentPrice: 430.80,
    dividendPerShare: 15.25,
    dividendYield: 6.15,
    dividendType: 'Interim',
    announcementDate: new Date('2026-11-15'),
    exDividendDate: new Date('2026-12-15'),
    recordDate: new Date('2026-12-16'),
    paymentDate: new Date('2027-01-05'),
    financialYear: 'FY 2026-27',
    dataSource: 'NSE Corporate Action Board Circular (Verified)',
    sourceUrl: 'https://www.nseindia.com/companies-listing/corporate-filings-actions',
    createdBy: 'System Seed Initializer',
    origin: 'Manual',
    publicationStatus: 'Published',
    verificationStatus: 'Verified',
    notes: 'First interim dividend for current financial year.',
  },
  {
    companyName: 'Vedanta Limited',
    stockSymbol: 'VEDL',
    exchange: 'BSE',
    currentPrice: 465.40,
    dividendPerShare: 20.00,
    dividendYield: 8.59,
    dividendType: 'Interim',
    announcementDate: new Date('2026-11-16'),
    exDividendDate: new Date('2026-12-18'),
    recordDate: new Date('2026-12-19'),
    paymentDate: new Date('2027-01-10'),
    financialYear: 'FY 2026-27',
    dataSource: 'BSE Corporate Announcement (Verified)',
    sourceUrl: 'https://www.bseindia.com/corporates/ann.html',
    createdBy: 'System Seed Initializer',
    origin: 'Manual',
    publicationStatus: 'Published',
    verificationStatus: 'Verified',
    notes: 'Special interim distribution from subsidiary reserves.',
  },
  {
    companyName: 'ITC Limited',
    stockSymbol: 'ITC',
    exchange: 'NSE',
    currentPrice: 475.25,
    dividendPerShare: 7.50,
    dividendYield: 3.34,
    dividendType: 'Interim',
    announcementDate: new Date('2026-10-24'),
    exDividendDate: new Date('2026-11-15'),
    recordDate: new Date('2026-11-16'),
    paymentDate: new Date('2026-12-02'),
    financialYear: 'FY 2026-27',
    dataSource: 'NSE Corporate Action Board Circular (Verified)',
    sourceUrl: 'https://www.nseindia.com',
    createdBy: 'System Seed Initializer',
    origin: 'Manual',
    publicationStatus: 'Published',
    verificationStatus: 'Verified',
    notes: 'Ex-date elapsed; payment distribution currently processing.',
  },
  {
    companyName: 'HDFC Bank Limited',
    stockSymbol: 'HDFCBANK',
    exchange: 'NSE',
    currentPrice: 1740.10,
    dividendPerShare: 19.50,
    dividendYield: 1.12,
    dividendType: 'Final',
    announcementDate: new Date('2026-10-18'),
    exDividendDate: new Date('2026-11-08'),
    recordDate: new Date('2026-11-09'),
    paymentDate: new Date('2026-11-25'),
    financialYear: 'FY 2025-26',
    dataSource: 'NSE/BSE Corporate Filings (Verified)',
    sourceUrl: 'https://www.nseindia.com',
    createdBy: 'System Seed Initializer',
    origin: 'Manual',
    publicationStatus: 'Published',
    verificationStatus: 'Verified',
    notes: 'Final dividend credited to eligible Demat accounts.',
  },
  // CRITICAL TEST CASE: UNPUBLISHED DRAFT RECORD
  // This announcement MUST NEVER appear in any public endpoint!
  {
    companyName: 'Unpublished Draft Corporation',
    stockSymbol: 'DRAFTCORP',
    exchange: 'NSE',
    currentPrice: 999.00,
    dividendPerShare: 50.00,
    dividendYield: 5.00,
    dividendType: 'Special',
    announcementDate: new Date('2026-11-20'),
    exDividendDate: new Date('2026-12-31'),
    recordDate: new Date('2027-01-01'),
    paymentDate: new Date('2027-01-20'),
    financialYear: 'FY 2026-27',
    dataSource: 'Internal Draft Proposal (Unverified)',
    sourceUrl: '',
    createdBy: 'Admin Draft Queue',
    origin: 'Manual',
    publicationStatus: 'Draft', // DRAFT STATUS
    verificationStatus: 'Pending_Review',
    notes: 'CONFIDENTIAL: Internal draft announcement pending board approval.',
  },
];

export async function seedDatabase() {
  console.log('[Seed] Starting database seed process...');
  const conn = await connectDB();
  if (!conn) {
    console.error('[Seed] Could not connect to MongoDB. Aborting seed.');
    return false;
  }

  try {
    // Upsert Stocks
    for (const stockData of SEED_STOCKS) {
      await Stock.findOneAndUpdate(
        { symbol: stockData.symbol },
        stockData,
        { upsert: true, new: true, runValidators: true }
      );
    }
    console.log(`[Seed] Seeded ${SEED_STOCKS.length} equities.`);

    // Upsert Dividends (attaching stockId)
    for (const divData of SEED_DIVIDENDS) {
      const stock = await Stock.findOne({ symbol: divData.stockSymbol });
      const record = {
        ...divData,
        stockId: stock ? stock._id : undefined,
      };

      await Dividend.findOneAndUpdate(
        {
          stockSymbol: divData.stockSymbol,
          financialYear: divData.financialYear,
          dividendType: divData.dividendType,
          announcementDate: divData.announcementDate,
        },
        record,
        { upsert: true, new: true, runValidators: true }
      );
    }
    console.log(`[Seed] Seeded ${SEED_DIVIDENDS.length} dividend corporate actions (including 1 Draft).`);

    // Ensure Default Admin User exists
    const adminEmail = process.env.ADMIN_EMAIL || 'admin@dividendtracker.in';
    const existingAdmin = await User.findOne({ email: adminEmail });
    if (!existingAdmin) {
      const defaultPassword = process.env.ADMIN_DEFAULT_PASSWORD || 'Admin@DividendTracker2026!';
      const admin = new User({
        name: 'System Administrator',
        email: adminEmail,
        password: defaultPassword,
        role: 'admin',
      });
      await admin.save();
      console.log(`[Seed] Created initial administrator account: ${adminEmail}`);
    }

    console.log('[Seed] Database seed completed successfully.');
    return true;
  } catch (error) {
    console.error(`[Seed] Seed error: ${error.message}`);
    return false;
  }
}

// Allow direct execution: `node src/scripts/seed.js`
if (process.argv[1]?.endsWith('seed.js')) {
  seedDatabase().then(async () => {
    await disconnectDB();
    process.exit(0);
  });
}
