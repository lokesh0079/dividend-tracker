/**
 * Non-destructive migration script: copies reference & discovered datasets from local MongoDB
 * to a target MongoDB Atlas database without dropping or overwriting existing Atlas records.
 *
 * Usage:
 *   SOURCE_MONGODB_URI="mongodb://127.0.0.1:27017/dividend_tracker" \
 *   TARGET_MONGODB_URI="mongodb+srv://..." \
 *   node src/scripts/syncLocalToAtlas.js
 */
import mongoose from 'mongoose';
import dotenv from 'dotenv';

dotenv.config();

const sourceUri = process.env.SOURCE_MONGODB_URI || 'mongodb://127.0.0.1:27017/dividend_tracker';
const targetUri = process.env.TARGET_MONGODB_URI;

if (!targetUri) {
  console.error('ERROR: TARGET_MONGODB_URI is required.');
  process.exit(1);
}

const COLLECTIONS = [
  'stocks',
  'dividends',
  'personaldividendevents',
  'corporateactionscancheckpoints',
  'corporateactionretryitems',
];

const sourceConn = await mongoose.createConnection(sourceUri).asPromise();
const targetConn = await mongoose.createConnection(targetUri).asPromise();

try {
  for (const name of COLLECTIONS) {
    const docs = await sourceConn.db.collection(name).find({}).toArray();
    if (docs.length === 0) {
      console.log(`${name}: 0 source docs (skipped)`);
      continue;
    }

    const ops = docs.map((doc) => ({
      updateOne: {
        filter: { _id: doc._id },
        update: { $setOnInsert: doc },
        upsert: true,
      },
    }));

    const res = await targetConn.db.collection(name).bulkWrite(ops, { ordered: false });
    console.log(
      `${name}: source=${docs.length}, inserted=${res.upsertedCount}, alreadyPresent=${docs.length - res.upsertedCount}`
    );
  }
} finally {
  await sourceConn.close();
  await targetConn.close();
}
