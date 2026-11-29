import dotenv from 'dotenv';
import mongoose from 'mongoose';
import User from '../models/User.js';
import { connectDB, disconnectDB } from '../config/db.js';

dotenv.config();

/**
 * Secure Administrator Password Reset Utility
 *
 * Usage:
 *   node src/scripts/resetAdminPassword.js <email> <newPassword>
 * Or via env:
 *   ADMIN_EMAIL=admin@dividendtracker.in ADMIN_NEW_PASSWORD=MySecurePassword123! npm run admin:reset
 */
export async function resetAdminPassword(targetEmail, targetPassword) {
  const email = (targetEmail || process.env.ADMIN_EMAIL || 'admin@dividendtracker.in').trim().toLowerCase();
  const newPassword = targetPassword || process.env.ADMIN_NEW_PASSWORD || process.env.ADMIN_DEFAULT_PASSWORD;

  if (!email || !newPassword) {
    console.error('[Error] Both admin email and new password must be provided.');
    console.error('Usage: node src/scripts/resetAdminPassword.js <email> <newPassword>');
    return false;
  }

  if (newPassword.length < 8) {
    console.error('[Error] New password must be at least 8 characters long.');
    return false;
  }

  try {
    await connectDB();

    let admin = await User.findOne({ email });

    if (admin) {
      admin.password = newPassword;
      admin.role = 'admin';
      await admin.save();
      console.log(`[Success] Password successfully reset for administrator: ${email}`);
    } else {
      admin = new User({
        name: 'System Administrator',
        email,
        password: newPassword,
        role: 'admin',
      });
      await admin.save();
      console.log(`[Success] Created new administrator account: ${email}`);
    }

    return true;
  } catch (error) {
    console.error(`[Error] Failed to reset administrator password: ${error.message}`);
    return false;
  } finally {
    await disconnectDB();
  }
}

// Allow direct execution from command line
if (process.argv[1]?.endsWith('resetAdminPassword.js')) {
  const args = process.argv.slice(2);
  const emailArg = args[0];
  const passArg = args[1];

  resetAdminPassword(emailArg, passArg).then((success) => {
    process.exit(success ? 0 : 1);
  });
}
