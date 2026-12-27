import AuditLog from '../models/AuditLog.js';

export async function logAudit({ performedBy, action, targetType = '', targetId = '', details = '' }) {
  if (!performedBy) return null;
  try {
    return await AuditLog.create({
      performedBy,
      action,
      targetType,
      targetId: String(targetId || ''),
      details,
      timestamp: new Date(),
    });
  } catch (error) {
    console.error('Audit log error:', error.message);
    return null;
  }
}

export default logAudit;
