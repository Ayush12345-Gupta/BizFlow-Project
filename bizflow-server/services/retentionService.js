import Notification from '../models/Notification.js';
import AuditLog from '../models/AuditLog.js';

function assertValidCutoff(cutoff) {
  if (!(cutoff instanceof Date) || Number.isNaN(cutoff.getTime())) {
    throw new Error('A valid cutoff date is required.');
  }
}

function notificationRetentionFilter(cutoff) {
  return {
    recipient: { $ne: null },
    isRead: true,
    createdAt: { $lt: cutoff },
  };
}

function auditLogRetentionFilter(cutoff) {
  return {
    timestamp: { $lt: cutoff },
  };
}

export async function cleanupOldNotifications({ cutoff, dryRun = false }) {
  assertValidCutoff(cutoff);
  const filter = notificationRetentionFilter(cutoff);
  if (dryRun) {
    return { matchedCount: await Notification.countDocuments(filter), deletedCount: 0, dryRun: true };
  }
  const result = await Notification.deleteMany(filter);
  return { matchedCount: result.deletedCount, deletedCount: result.deletedCount, dryRun: false };
}

export async function cleanupOldAuditLogs({ cutoff, dryRun = false }) {
  assertValidCutoff(cutoff);
  const filter = auditLogRetentionFilter(cutoff);
  if (dryRun) {
    return { matchedCount: await AuditLog.countDocuments(filter), deletedCount: 0, dryRun: true };
  }
  const result = await AuditLog.deleteMany(filter);
  return { matchedCount: result.deletedCount, deletedCount: result.deletedCount, dryRun: false };
}
