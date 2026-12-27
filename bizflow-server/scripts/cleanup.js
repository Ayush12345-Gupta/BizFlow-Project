import 'dotenv/config';
import mongoose from 'mongoose';
import connectDB from '../config/db.js';
import { validateEnv } from '../config/env.js';
import { cleanupOldNotifications, cleanupOldAuditLogs } from '../services/retentionService.js';

const DAY_MS = 24 * 60 * 60 * 1000;

function readRetentionDays(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === null || String(raw).trim() === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1) {
    throw new Error(`${name} must be a positive integer.`);
  }
  return value;
}

async function run() {
  validateEnv();

  const dryRun = process.argv.includes('--dry-run')
    || /^(1|true|yes)$/i.test(String(process.env.CLEANUP_DRY_RUN || ''));
  const notificationDays = readRetentionDays('NOTIFICATION_RETENTION_DAYS', 90);
  const auditLogDays = readRetentionDays('AUDIT_LOG_RETENTION_DAYS', 365);
  const now = Date.now();
  const notificationCutoff = new Date(now - notificationDays * DAY_MS);
  const auditLogCutoff = new Date(now - auditLogDays * DAY_MS);

  await connectDB();

  const notifications = await cleanupOldNotifications({ cutoff: notificationCutoff, dryRun });
  const auditLogs = await cleanupOldAuditLogs({ cutoff: auditLogCutoff, dryRun });

  const mode = dryRun ? 'DRY RUN' : 'CLEANUP';
  console.log(`[cleanup:${mode}] Read personal notifications older than ${notificationDays} days (before ${notificationCutoff.toISOString()}): ${dryRun ? 'matched' : 'deleted'} ${notifications.matchedCount}`);
  console.log(`[cleanup:${mode}] Audit logs older than ${auditLogDays} days (before ${auditLogCutoff.toISOString()}): ${dryRun ? 'matched' : 'deleted'} ${auditLogs.matchedCount}`);
  console.log('[cleanup] Broadcast announcements and unread personal notifications are never deleted.');

  await mongoose.disconnect();
}

run().catch(async (error) => {
  console.error('[cleanup] Failed:', error.message);
  try { await mongoose.disconnect(); } catch (disconnectError) { /* ignore */ }
  process.exit(1);
});
