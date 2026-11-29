import mongoose from 'mongoose';
import request from 'supertest';
import app from '../app.js';
import Dividend from '../models/Dividend.js';
import { connectDB, disconnectDB } from '../config/db.js';

async function runLifecycleVerification() {
  console.log('=== STARTING DRAFT-PUBLISH-DRAFT LIFECYCLE VERIFICATION ===\n');

  await connectDB();

  // Clean any previous test run leftovers
  await Dividend.deleteMany({ stockSymbol: 'TESTLIFECYCLE' });

  // Baseline stats
  const baselineStatsRes = await request(app).get('/api/dashboard/stats');
  const initialAnnouncements = baselineStatsRes.body.data.totalAnnouncements;
  console.log(`[Baseline] Total Published Announcements in DB: ${initialAnnouncements}`);

  // Step 1: Create a test record as DRAFT
  console.log('\n--- Step 1: Creating Draft Dividend Record ---');
  const testDraft = new Dividend({
    companyName: 'Test Lifecycle Systems Ltd.',
    stockSymbol: 'TESTLIFECYCLE',
    exchange: 'NSE',
    currentPrice: 1500.00,
    dividendPerShare: 25.50,
    dividendYield: 1.70,
    dividendType: 'Interim',
    announcementDate: new Date('2026-11-20'),
    exDividendDate: new Date('2026-12-15'), // Upcoming in Dec 2026
    recordDate: new Date('2026-12-16'),
    financialYear: 'FY 2026-27',
    dataSource: 'Manual Admin Verification Test',
    origin: 'Manual',
    publicationStatus: 'Draft',
    verificationStatus: 'Pending_Review',
  });
  await testDraft.save();
  const testId = testDraft._id.toString();
  console.log(`Draft record created in MongoDB with ID: ${testId}`);

  // Step 2: Verify it is completely HIDDEN from all public endpoints
  console.log('\n--- Step 2: Verifying DRAFT is hidden across all public endpoints ---');

  // 2a. List endpoint
  const listDraftRes = await request(app).get('/api/dividends?search=TESTLIFECYCLE');
  console.log(`GET /api/dividends?search=TESTLIFECYCLE -> HTTP ${listDraftRes.status}, count: ${listDraftRes.body.data.length}`);
  if (listDraftRes.body.data.length !== 0) throw new Error('FAIL: Draft appeared in public list!');

  // 2b. Upcoming endpoint
  const upcomingDraftRes = await request(app).get('/api/dividends/upcoming');
  const upcomingDraftFound = upcomingDraftRes.body.data.some((d) => d.stockSymbol === 'TESTLIFECYCLE');
  console.log(`GET /api/dividends/upcoming -> Found in upcoming? ${upcomingDraftFound}`);
  if (upcomingDraftFound) throw new Error('FAIL: Draft appeared in upcoming list!');

  // 2c. Calendar endpoint
  const calendarDraftRes = await request(app).get('/api/dividends/calendar?month=12&year=2026');
  const calendarDraftFound = calendarDraftRes.body.data.some((d) => d.stockSymbol === 'TESTLIFECYCLE');
  console.log(`GET /api/dividends/calendar?month=12&year=2026 -> Found in calendar? ${calendarDraftFound}`);
  if (calendarDraftFound) throw new Error('FAIL: Draft appeared in calendar!');

  // 2d. ID direct lookup
  const idDraftRes = await request(app).get(`/api/dividends/${testId}`);
  console.log(`GET /api/dividends/${testId} -> HTTP ${idDraftRes.status}, message: "${idDraftRes.body.message}"`);
  if (idDraftRes.status !== 404) throw new Error(`FAIL: Expected 404 for draft direct lookup, got ${idDraftRes.status}`);

  // 2e. Dashboard stats
  const statsDraftRes = await request(app).get('/api/dashboard/stats');
  console.log(`GET /api/dashboard/stats -> totalAnnouncements: ${statsDraftRes.body.data.totalAnnouncements} (Expected: ${initialAnnouncements})`);
  if (statsDraftRes.body.data.totalAnnouncements !== initialAnnouncements) {
    throw new Error('FAIL: Draft record contaminated dashboard statistics!');
  }

  // Step 3: Transition to PUBLISHED
  console.log('\n--- Step 3: Transitioning Record to PUBLISHED in Database ---');
  testDraft.publicationStatus = 'Published';
  testDraft.verificationStatus = 'Verified';
  await testDraft.save();
  console.log('Record updated to publicationStatus: "Published" in MongoDB');

  // Step 4: Verify it APPEARS in public endpoints
  console.log('\n--- Step 4: Verifying PUBLISHED record appears in public endpoints ---');

  // 4a. List endpoint
  const listPubRes = await request(app).get('/api/dividends?search=TESTLIFECYCLE');
  console.log(`GET /api/dividends?search=TESTLIFECYCLE -> HTTP ${listPubRes.status}, count: ${listPubRes.body.data.length}`);
  console.log('List response item:', JSON.stringify(listPubRes.body.data[0], null, 2));
  if (listPubRes.body.data.length !== 1) throw new Error('FAIL: Published record not found in list!');

  // 4b. ID direct lookup
  const idPubRes = await request(app).get(`/api/dividends/${testId}`);
  console.log(`GET /api/dividends/${testId} -> HTTP ${idPubRes.status}, stockSymbol: ${idPubRes.body.data?.stockSymbol}`);
  if (idPubRes.status !== 200 || idPubRes.body.data?.stockSymbol !== 'TESTLIFECYCLE') {
    throw new Error('FAIL: Published record direct lookup failed!');
  }

  // 4c. Upcoming endpoint
  const upcomingPubRes = await request(app).get('/api/dividends/upcoming');
  const upcomingPubFound = upcomingPubRes.body.data.some((d) => d.stockSymbol === 'TESTLIFECYCLE');
  console.log(`GET /api/dividends/upcoming -> Found in upcoming? ${upcomingPubFound}`);
  if (!upcomingPubFound) throw new Error('FAIL: Published record missing from upcoming!');

  // 4d. Calendar endpoint
  const calendarPubRes = await request(app).get('/api/dividends/calendar?month=12&year=2026');
  const calendarPubFound = calendarPubRes.body.data.some((d) => d.stockSymbol === 'TESTLIFECYCLE');
  console.log(`GET /api/dividends/calendar?month=12&year=2026 -> Found in calendar? ${calendarPubFound}`);
  if (!calendarPubFound) throw new Error('FAIL: Published record missing from calendar!');

  // 4e. Dashboard stats increment
  const statsPubRes = await request(app).get('/api/dashboard/stats');
  console.log(`GET /api/dashboard/stats -> totalAnnouncements: ${statsPubRes.body.data.totalAnnouncements} (Expected: ${initialAnnouncements + 1})`);
  if (statsPubRes.body.data.totalAnnouncements !== initialAnnouncements + 1) {
    throw new Error('FAIL: Dashboard totalAnnouncements did not increment!');
  }

  // Step 5: Transition BACK to DRAFT
  console.log('\n--- Step 5: Transitioning Record BACK to DRAFT ---');
  testDraft.publicationStatus = 'Draft';
  await testDraft.save();
  console.log('Record set back to publicationStatus: "Draft" in MongoDB');

  // Step 6: Verify it is REMOVED from all public endpoints again
  console.log('\n--- Step 6: Verifying REMOVAL from all public endpoints ---');

  const listRevertRes = await request(app).get('/api/dividends?search=TESTLIFECYCLE');
  console.log(`GET /api/dividends?search=TESTLIFECYCLE -> count: ${listRevertRes.body.data.length} (Expected: 0)`);
  if (listRevertRes.body.data.length !== 0) throw new Error('FAIL: Reverted draft still in list!');

  const idRevertRes = await request(app).get(`/api/dividends/${testId}`);
  console.log(`GET /api/dividends/${testId} -> HTTP ${idRevertRes.status} (Expected: 404)`);
  if (idRevertRes.status !== 404) throw new Error('FAIL: Reverted draft direct lookup did not return 404!');

  const upcomingRevertRes = await request(app).get('/api/dividends/upcoming');
  const upcomingRevertFound = upcomingRevertRes.body.data.some((d) => d.stockSymbol === 'TESTLIFECYCLE');
  console.log(`GET /api/dividends/upcoming -> Found in upcoming? ${upcomingRevertFound} (Expected: false)`);
  if (upcomingRevertFound) throw new Error('FAIL: Reverted draft still in upcoming!');

  const calendarRevertRes = await request(app).get('/api/dividends/calendar?month=12&year=2026');
  const calendarRevertFound = calendarRevertRes.body.data.some((d) => d.stockSymbol === 'TESTLIFECYCLE');
  console.log(`GET /api/dividends/calendar?month=12&year=2026 -> Found in calendar? ${calendarRevertFound} (Expected: false)`);
  if (calendarRevertFound) throw new Error('FAIL: Reverted draft still in calendar!');

  const statsRevertRes = await request(app).get('/api/dashboard/stats');
  console.log(`GET /api/dashboard/stats -> totalAnnouncements: ${statsRevertRes.body.data.totalAnnouncements} (Expected: ${initialAnnouncements})`);
  if (statsRevertRes.body.data.totalAnnouncements !== initialAnnouncements) {
    throw new Error('FAIL: Dashboard totalAnnouncements did not revert!');
  }

  // Clean up
  await Dividend.findByIdAndDelete(testId);
  console.log(`\nTest record ${testId} cleanly removed from MongoDB.`);

  await disconnectDB();
  console.log('\n=== ALL LIFECYCLE ASSERTIONS PASSED WITH 100% SUCCESS ===');
}

runLifecycleVerification().catch((err) => {
  console.error('\nLIFECYCLE VERIFICATION FAILED:', err);
  process.exit(1);
});
