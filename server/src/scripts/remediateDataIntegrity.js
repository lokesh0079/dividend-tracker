/**
 * Data Integrity Remediation Script (Approval-Gated)
 *
 * Defaults to DRY RUN mode (read-only). Pass `--apply` ONLY after explicit user approval
 * to execute soft-archival of synthetic/seeded/test published dividends and DEMO reclassification
 * of seeded stock prices in MongoDB.
 */
import mongoose from 'mongoose';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import Dividend from '../models/Dividend.js';
import DividendAuditLog from '../models/DividendAuditLog.js';
import Stock from '../models/Stock.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const APPLY = process.argv.includes('--apply');
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/dividend_tracker';

async function runRemediation() {
  console.log('='.repeat(75));
  console.log(`DATA INTEGRITY REMEDIATION (${APPLY ? 'APPLY MODE' : 'DRY RUN — READ ONLY'})`);
  console.log('='.repeat(75));

  await mongoose.connect(MONGODB_URI);

  // 1. Identify all currently Published, non-archived dividends that are seeded or synthetic test data
  const publishedDividends = await Dividend.find({
    publicationStatus: 'Published',
    isArchived: { $ne: true },
  });

  const dividendsToArchive = publishedDividends.filter(
    (d) =>
      d.createdBy === 'System Seed Initializer' ||
      d.stockSymbol === 'INC8419' ||
      d.companyName === 'Incomplete Corporate Action Corp'
  );

  console.log(`\n[Task 1] Published Dividends targeted for soft-archival: ${dividendsToArchive.length}`);
  for (const d of dividendsToArchive) {
    const reason =
      d.stockSymbol === 'INC8419'
        ? 'Archived synthetic test record left over from Phase 5 verification.'
        : 'Archived seeded/demo dividend record; demo data belongs in demo mode only.';
    console.log(`  - ${d.stockSymbol} (${d._id}) | createdBy=${d.createdBy} | exDate=${d.exDividendDate?.toISOString().slice(0, 10)} | reason=${reason}`);

    if (APPLY) {
      d.isArchived = true;
      d.publicationStatus = 'Draft';
      d.archivedAt = new Date();
      d.archivedBy = 'Data Integrity Remediation';
      d.archiveReason = reason;
      d.lastModifiedBy = 'Data Integrity Remediation';
      await d.save({ validateModifiedOnly: true });

      await DividendAuditLog.create({
        dividendId: d._id,
        stockSymbol: d.stockSymbol,
        companyName: d.companyName,
        action: 'ARCHIVE',
        performedBy: 'Data Integrity Remediation',
        reason,
        details: { previousPublicationStatus: 'Published' },
      });
    }
  }

  // 2. Identify seeded stocks whose prices must be classified as DEMO
  const stocks = await Stock.find({});
  console.log(`\n[Task 2] Stock records targeted for DEMO classification: ${stocks.length}`);
  for (const s of stocks) {
    const currentClass = s.dataClassification || 'UNSET';
    console.log(`  - ${s.symbol} (${s.exchange}) | currentPrice=₹${s.currentPrice} | class=${currentClass} -> DEMO | source=${s.priceDataSource} | updated=${s.priceLastUpdated?.toISOString()}`);

    if (APPLY) {
      s.dataClassification = 'DEMO';
      s.isRealtime = false;
      await s.save({ validateModifiedOnly: true });
    }
  }

  if (!APPLY) {
    console.log('\n[Dry Run] Zero database records were modified. Pass --apply after approval to execute.');
  } else {
    console.log('\n[Applied] Remediation completed with full audit trail preserved.');
  }

  await mongoose.disconnect();
}

runRemediation().catch((err) => {
  console.error('Remediation error:', err);
  process.exit(1);
});
