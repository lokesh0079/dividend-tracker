import axios from 'axios';
import mongoose from 'mongoose';
import dotenv from 'dotenv';
dotenv.config();

const BASE_URL = 'http://localhost:5000/api';

async function runE2ELifecycleTest() {
  console.log('--- STARTING PHASE 5 PERSISTENT MONGODB DATA INTEGRITY AUDIT ---');

  // 1. Fetch CSRF token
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

  // 3. Test Publication Bypass on Creation (Attempt POST with publicationStatus: "Published")
  const testSymbol = `E2E${Date.now().toString().slice(-4)}`;
  const bypassCreatePayload = {
    companyName: 'Data Integrity Audit Corp',
    stockSymbol: testSymbol,
    exchange: 'NSE',
    dividendPerShare: 55.0,
    dividendType: 'Interim',
    announcementDate: '2026-03-01',
    exDividendDate: '2026-03-25',
    recordDate: '2026-03-26',
    paymentDate: '2026-04-15',
    financialYear: 'FY 2025-26',
    publicationStatus: 'Published', // Attempt direct publication bypass!
    dataSource: 'NSE Corporate Regulatory Filing',
    remarks: 'Audit Verification for Publication Bypass Prevention',
  };

  const bypassCreateRes = await axios.post(`${BASE_URL}/admin/dividends`, bypassCreatePayload, {
    headers: {
      Cookie: cookieHeader,
      'X-CSRF-Token': adminCsrfToken,
    },
  });

  const createdId = bypassCreateRes.data.data._id;
  if (bypassCreateRes.data.data.publicationStatus !== 'Draft') {
    throw new Error(`FAILED: Backend did not force status to Draft! Got: ${bypassCreateRes.data.data.publicationStatus}`);
  }
  console.log(`3. PASS: Direct POST with publicationStatus="Published" was strictly forced to "${bypassCreateRes.data.data.publicationStatus}".`);

  // 4. Test Publication Bypass on Update (Attempt PUT with publicationStatus: "Published")
  let putBypassBlocked = false;
  try {
    await axios.put(
      `${BASE_URL}/admin/dividends/${createdId}`,
      { ...bypassCreatePayload, publicationStatus: 'Published' },
      {
        headers: {
          Cookie: cookieHeader,
          'X-CSRF-Token': adminCsrfToken,
        },
      }
    );
  } catch (err) {
    if (err.response?.status === 400 && err.response?.data?.code === 'PUBLICATION_BYPASS_PROHIBITED') {
      putBypassBlocked = true;
    }
  }
  if (!putBypassBlocked) {
    throw new Error('FAILED: PUT /api/admin/dividends/:id did not reject direct status change to Published!');
  }
  console.log('4. PASS: Direct PUT attempt to change status to Published returned 400 PUBLICATION_BYPASS_PROHIBITED.');

  // 5. Test Incomplete Record Publication Rejection
  // Connect to MongoDB and insert an incomplete draft record (e.g., dividendPerShare is 0 or missing dataSource)
  const mongoUri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/dividend_tracker';
  await mongoose.connect(mongoUri);
  const db = mongoose.connection.db;

  const incompleteSymbol = `INC${Date.now().toString().slice(-4)}`;
  const insertRawResult = await db.collection('dividends').insertOne({
    companyName: 'Incomplete Corporate Action Corp',
    stockSymbol: incompleteSymbol,
    exchange: 'NSE',
    dividendPerShare: 0, // Incomplete / Invalid dividend amount
    dividendType: 'Interim',
    announcementDate: new Date('2026-03-01'),
    exDividendDate: new Date('2026-03-25'),
    recordDate: new Date('2026-03-26'),
    financialYear: 'FY 2025-26',
    dataSource: 'Manual Draft',
    publicationStatus: 'Draft',
    verificationStatus: 'Pending_Review',
    isArchived: false,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  const incompleteId = insertRawResult.insertedId.toString();

  let publishIncompleteBlocked = false;
  try {
    await axios.patch(
      `${BASE_URL}/admin/dividends/${incompleteId}/publish`,
      {},
      {
        headers: {
          Cookie: cookieHeader,
          'X-CSRF-Token': adminCsrfToken,
        },
      }
    );
  } catch (err) {
    if (err.response?.status === 400 && err.response?.data?.code === 'INCOMPLETE_DATA') {
      publishIncompleteBlocked = true;
    }
  }
  if (!publishIncompleteBlocked) {
    throw new Error('FAILED: Incomplete record was permitted to publish!');
  }
  console.log('5. PASS: Incomplete record publication was strictly rejected with 400 INCOMPLETE_DATA.');

  // 6. Verify Public Invisibility while Draft
  const publicListDraft = await axios.get(`${BASE_URL}/dividends`);
  const foundInPublicDraft = publicListDraft.data.data.find((d) => d._id === createdId || d.stockSymbol === testSymbol);
  if (foundInPublicDraft) {
    throw new Error('FAILED: Draft dividend was found in public listing!');
  }

  let directLookup404 = false;
  try {
    await axios.get(`${BASE_URL}/dividends/${createdId}`);
  } catch (err) {
    if (err.response?.status === 404) directLookup404 = true;
  }
  if (!directLookup404) {
    throw new Error('FAILED: Direct ID lookup of draft did not return 404!');
  }
  console.log('6. PASS: Draft records are completely invisible across all public endpoints.');

  // 7. Explicitly Publish via Dedicated Endpoint
  const publishRes = await axios.patch(
    `${BASE_URL}/admin/dividends/${createdId}/publish`,
    {},
    {
      headers: {
        Cookie: cookieHeader,
        'X-CSRF-Token': adminCsrfToken,
      },
    }
  );
  console.log(`7. PASS: Dedicated /publish endpoint succeeded. publicationStatus = ${publishRes.data.data.publicationStatus}`);

  // 8. Verify Public Visibility while Published
  const publicListPublished = await axios.get(`${BASE_URL}/dividends`);
  const foundInPublicPublished = publicListPublished.data.data.find((d) => d._id === createdId);
  if (!foundInPublicPublished) {
    throw new Error('FAILED: Published dividend not found in public listing!');
  }

  const directLookupPublished = await axios.get(`${BASE_URL}/dividends/${createdId}`);
  if (directLookupPublished.data.data.stockSymbol !== testSymbol) {
    throw new Error('FAILED: Direct lookup did not return matching published stock!');
  }
  console.log('8. PASS: Published record is immediately visible on public API and direct ID lookup.');

  // 9. Soft Deletion & Archival
  const archiveReason = 'Corporate action cancelled by issuer regulatory filing';
  const deleteRes = await axios.delete(`${BASE_URL}/admin/dividends/${createdId}`, {
    headers: {
      Cookie: cookieHeader,
      'X-CSRF-Token': adminCsrfToken,
    },
    data: { reason: archiveReason },
  });
  console.log(`9. PASS: Soft deletion completed. Message: "${deleteRes.data.message}", isArchived = ${deleteRes.data.data.isArchived}`);

  // 10. Verify Soft-Deleted Record is Immediately Excluded from Public Endpoints
  const publicListPostArchive = await axios.get(`${BASE_URL}/dividends`);
  const foundInPublicPostArchive = publicListPostArchive.data.data.find((d) => d._id === createdId);
  if (foundInPublicPostArchive) {
    throw new Error('FAILED: Archived record still appears in public listing!');
  }

  let directLookupPostArchive404 = false;
  try {
    await axios.get(`${BASE_URL}/dividends/${createdId}`);
  } catch (err) {
    if (err.response?.status === 404) directLookupPostArchive404 = true;
  }
  if (!directLookupPostArchive404) {
    throw new Error('FAILED: Direct lookup of archived record did not return 404!');
  }
  console.log('10. PASS: Soft-deleted/archived record is strictly excluded from all public endpoints.');

  // 11. Connect directly to MongoDB and verify Audit Trail & Record Metadata
  if (mongoose.connection.readyState !== 1) {
    const mongoUri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/dividend_tracker';
    await mongoose.connect(mongoUri);
  }
  const verifiedDb = mongoose.connection.db;

  const dividendDoc = await verifiedDb.collection('dividends').findOne({ _id: new mongoose.Types.ObjectId(createdId) });
  if (!dividendDoc) throw new Error('FAILED: Dividend document missing from MongoDB!');
  if (!dividendDoc.isArchived) throw new Error('FAILED: isArchived is not true in MongoDB!');
  if (dividendDoc.archivedBy !== 'admin@dividendtracker.in') throw new Error('FAILED: archivedBy mismatch in MongoDB!');
  if (dividendDoc.archiveReason !== archiveReason) throw new Error('FAILED: archiveReason mismatch in MongoDB!');
  if (dividendDoc.createdBy !== 'admin@dividendtracker.in') throw new Error('FAILED: createdBy missing in MongoDB!');

  const auditLogs = await verifiedDb.collection('dividendauditlogs').find({ dividendId: new mongoose.Types.ObjectId(createdId) }).toArray();
  console.log(`11. Verified MongoDB Audit Trail for record: ${auditLogs.length} audit entries found:`);
  auditLogs.forEach((log) => {
    console.log(`    - Action: ${log.action.padEnd(8)} | PerformedBy: ${log.performedBy} | Timestamp: ${log.timestamp?.toISOString()}`);
  });

  if (auditLogs.length < 3) {
    throw new Error(`FAILED: Expected at least 3 audit log entries (CREATE, PUBLISH, ARCHIVE), found ${auditLogs.length}`);
  }

  // Clean up incomplete test record
  await axios.delete(`${BASE_URL}/admin/dividends/${incompleteId}`, {
    headers: {
      Cookie: cookieHeader,
      'X-CSRF-Token': adminCsrfToken,
    },
    data: { reason: 'Clean up test record' },
  });

  await mongoose.disconnect();
  console.log('--- ALL PHASE 5 DATA INTEGRITY & AUDIT VERIFICATIONS PASSED ---');
}

runE2ELifecycleTest().catch((err) => {
  console.error('Audit Verification Error:', err.response?.data || err.message);
  process.exit(1);
});
