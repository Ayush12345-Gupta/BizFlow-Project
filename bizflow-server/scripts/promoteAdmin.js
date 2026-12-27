
import 'dotenv/config';
import mongoose from 'mongoose';
import connectDB from '../config/db.js';
import User from '../models/User.js';
import { validateEnv } from '../config/env.js';

async function promoteAdmin() {
  const email = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();

  if (!email) {
    throw new Error('ADMIN_EMAIL is required.');
  }

  validateEnv();
  await connectDB();

  const user = await User.findOne({ email });

  if (!user) {
    throw new Error(`Existing account not found: ${email}. No account was created.`);
  }

  if (user.role === 'admin' && user.accountStatus === 'active') {
    console.log('[admin] Account is already an active administrator.');
    return;
  }

  user.role = 'admin';
  user.accountStatus = 'active';
  user.designation = 'Platform Administrator';

  await user.save();

  console.log(`[admin] Existing account promoted successfully: ${email}`);
  console.log('[admin] Password and other account credentials were not changed.');
}

promoteAdmin()
  .catch((error) => {
    console.error('[admin] Promotion failed:', error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect().catch(() => {});
  });
