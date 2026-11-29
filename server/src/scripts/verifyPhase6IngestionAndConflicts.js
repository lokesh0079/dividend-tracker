import axios from 'axios';
import mongoose from 'mongoose';
import dotenv from 'dotenv';
dotenv.config();

const BASE_URL = 'http://localhost:5000/api';

async function runPhase6E2E() {
  console.log('--- STARTING PHASE 6 PERSISTENT MONGODB INGESTION & CONFLICT VERIFICATION ---');

  // 1. Fetch CSRF Token
  const csrfRes = await axios.get(`${BASE_URL}/auth/csrf-token`, { withCredentials: true });
  const rawCsrfCookie = csrfRes.headers['set-cookie']?.find((c) => c.startsWith('dt_csrf='));
  const csrfCookie = rawCsrfCookie ? rawCsrfCookie.split(';')[0] : `dt_csrf=${csrfRes.data.csrfToken}`;
  const preAuthCsrfToken = csrfRes.data.csrfToken;

  console.log('1. Obtained pre-auth CSRF token successfully.');

  // 2. Admin Login
  const loginRes = await axios.post(
    `${BASE_URL}/auth/login`,
    {
      email: 'admin@dividendtracker.in',
      password: 'Admin@DividendTracker2026!',
    },
    {
      headers: {
        Cookie: csrfCookie,
        'X-CSRF-Token': preAuthCsrfToken,
      },
    }
  );

  const loginCookies = loginRes.headers['set-cookie'];
  const jwtCookie = loginCookies?.find((c) => c.startsWith('dt_token='))?.split(';')[0];
  const loggedInCsrfCookie = loginCookies?.find((c) => c.startsWith('dt_csrf='))?.split(';')[0];
  const adminCsrfToken = loginRes.data.csrfToken;
  const cookieHeader = `${jwtCookie}; ${loggedInCsrfCookie}`;

  console.log('2. Logged in as administrator successfully:', loginRes.data.user.email);

  // 3. Connect to MongoDB to inject verified test feed records into the adapter
  const mongoUri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/dividend_tracker';
  await mongoose.connect(mongoUri);
  const db = mongoose.connection.db;

  const testSymbol = `E2ESYNC${Date.now().toString().slice(-4)}`;
  const mockAnnouncement = {
    companyName: 'Persistent E2E Automated Sync Corp',
    stockSymbol: testSymbol,
    exchange: 'NSE',
    dividendPerShare: 24.5,
    dividendType: 'Interim',
    announcementDate: '2026-03-01',
    exDividendDate: '2026-03-25',
    recordDate: '2026-03-26',
    paymentDate: '2026-04-10',
    financialYear: 'FY 2025-26',
    sourceName: 'Official Corporate Regulatory Filings',
  };

  // 4. Trigger Sync with mock corporate announcement
  const syncTriggerRes = await axios.post(
    `${BASE_URL}/admin/sync/trigger`,
    {
      sourceId: 'VERIFIED_CORP_FILINGS',
      mockData: [mockAnnouncement],
    },
    {
      headers: {
        Cookie: cookieHeader,
        'X-CSRF-Token': adminCsrfToken,
      },
    }
  );

  console.log('3. Triggered Sync successfully. Result:', syncTriggerRes.data.data.summary);
  if (syncTriggerRes.data.data.summary.newInserted !== 1) {
    throw new Error(`FAILED: Expected 1 inserted record, got ${syncTriggerRes.data.data.summary.newInserted}`);
  }

  // 5. Verify Record Ingested into MongoDB as Draft with origin='Automatic'
  const ingestedDoc = await db.collection('dividends').findOne({ stockSymbol: testSymbol });
  if (!ingestedDoc) throw new Error('FAILED: Ingested dividend document not found in MongoDB!');
  if (ingestedDoc.publicationStatus !== 'Draft') {
    throw new Error(`FAILED: Automated record published automatically! Status: ${ingestedDoc.publicationStatus}`);
  }
  if (ingestedDoc.origin !== 'Automatic') {
    throw new Error(`FAILED: Origin is not Automatic! Origin: ${ingestedDoc.origin}`);
  }
  console.log(`4. PASS: Record ingested as Draft with origin=Automatic in MongoDB (ID: ${ingestedDoc._id}).`);

  // 6. Verify Public Isolation: Automated Draft MUST be completely invisible on public endpoints
  const publicList = await axios.get(`${BASE_URL}/dividends`);
  const foundInPublic = publicList.data.data.find((d) => d.stockSymbol === testSymbol);
  if (foundInPublic) {
    throw new Error('FAILED: Automated Draft record leaked to public endpoint!');
  }

  let directLookup404 = false;
  try {
    await axios.get(`${BASE_URL}/dividends/${ingestedDoc._id}`);
  } catch (err) {
    if (err.response?.status === 404) directLookup404 = true;
  }
  if (!directLookup404) {
    throw new Error('FAILED: Direct ID lookup of draft did not return 404!');
  }
  console.log('5. PASS: Automated draft announcement is strictly invisible across all public endpoints.');

  // 7. Verify Idempotency & Duplicate Prevention: Trigger sync again with identical data
  const duplicateSyncRes = await axios.post(
    `${BASE_URL}/admin/sync/trigger`,
    {
      sourceId: 'VERIFIED_CORP_FILINGS',
      mockData: [mockAnnouncement],
    },
    {
      headers: {
        Cookie: cookieHeader,
        'X-CSRF-Token': adminCsrfToken,
      },
    }
  );
  console.log('6. Triggered Duplicate Sync. Result:', duplicateSyncRes.data.data.summary);
  if (duplicateSyncRes.data.data.summary.newInserted !== 0 || duplicateSyncRes.data.data.summary.duplicatesSkipped !== 1) {
    throw new Error('FAILED: Duplicate record was not properly skipped!');
  }
  console.log('7. PASS: Exact duplicate filing was skipped without creating duplicate MongoDB records.');

  // 8. Test Conflict Detection:
  // Now feed a conflicting record (DPS is ₹30.0 instead of ₹24.50)
  const conflictingAnnouncement = {
    ...mockAnnouncement,
    dividendPerShare: 30.0, // CONFLICT!
    sourceName: 'Official Corporate Regulatory Filings',
  };

  const conflictSyncRes = await axios.post(
    `${BASE_URL}/admin/sync/trigger`,
    {
      sourceId: 'VERIFIED_CORP_FILINGS',
      mockData: [conflictingAnnouncement],
    },
    {
      headers: {
        Cookie: cookieHeader,
        'X-CSRF-Token': adminCsrfToken,
      },
    }
  );
  console.log('8. Triggered Conflicting Sync. Result:', conflictSyncRes.data.data.summary);
  if (conflictSyncRes.data.data.summary.conflictsDetected !== 1) {
    throw new Error('FAILED: Conflict was not detected!');
  }

  // Verify existing document was PRESERVED (DPS is still 24.50)
  const preservedDoc = await db.collection('dividends').findOne({ stockSymbol: testSymbol });
  if (preservedDoc.dividendPerShare !== 24.5) {
    throw new Error(`FAILED: Existing record was silently overwritten! DPS is now: ${preservedDoc.dividendPerShare}`);
  }
  if (!preservedDoc.hasConflict) {
    throw new Error('FAILED: Existing record hasConflict flag is not true!');
  }
  console.log('9. PASS: Existing record was preserved (DPS remains ₹24.50, hasConflict=true).');

  // Verify Conflict record exists in DividendConflict collection
  const conflictDoc = await db.collection('dividendconflicts').findOne({
    stockSymbol: testSymbol,
    status: 'Pending',
  });
  if (!conflictDoc) throw new Error('FAILED: Conflict record missing from dividendconflicts collection!');
  console.log(`10. PASS: Conflict record logged in MongoDB (Type: ${conflictDoc.conflictType}, Conflicting Fields: ${conflictDoc.conflictingFields.map((c) => c.field).join(', ')}).`);

  // 9. Test Conflict Resolution:
  // Admin resolves the conflict via PATCH /api/admin/conflicts/:id/resolve
  const resolveRes = await axios.patch(
    `${BASE_URL}/admin/conflicts/${conflictDoc._id}/resolve`,
    {
      action: 'Apply_Incoming',
      notes: 'Verified revised board resolution approving ₹30.00 dividend.',
    },
    {
      headers: {
        Cookie: cookieHeader,
        'X-CSRF-Token': adminCsrfToken,
      },
    }
  );
  console.log(`11. Resolved Conflict via API: Status = ${resolveRes.data.data.status}, Action = ${resolveRes.data.data.resolutionAction}`);

  // Confirm updated record in MongoDB
  const resolvedDoc = await db.collection('dividends').findOne({ stockSymbol: testSymbol });
  if (resolvedDoc.dividendPerShare !== 30.0) {
    throw new Error(`FAILED: Resolution did not apply incoming value! DPS: ${resolvedDoc.dividendPerShare}`);
  }
  if (resolvedDoc.hasConflict) {
    throw new Error('FAILED: hasConflict was not cleared after resolution!');
  }
  console.log('12. PASS: Dividend record successfully updated to ₹30.00 and hasConflict cleared.');

  // Clean up test records
  await db.collection('dividends').deleteOne({ stockSymbol: testSymbol });
  await db.collection('dividendconflicts').deleteMany({ stockSymbol: testSymbol });
  await db.collection('dividendauditlogs').deleteMany({ stockSymbol: testSymbol });

  await mongoose.disconnect();
  console.log('--- ALL PHASE 6 INGESTION, CONFLICT & RECOVERY CHECKS PASSED ON PERSISTENT MONGODB ---');
}

runPhase6E2E().catch((err) => {
  console.error('Phase 6 Verification Error:', err.response?.data || err.message);
  process.exit(1);
});
