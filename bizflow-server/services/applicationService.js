import crypto from 'node:crypto';
import mongoose from 'mongoose';
import Application from '../models/Application.js';
import Document from '../models/Document.js';
import Notification from '../models/Notification.js';
import ComplianceRecord from '../models/ComplianceRecord.js';
import { APPLICATION_STATUS, toApplicationSlug } from '../utils/statusMaps.js';
import { createNotification } from './notificationService.js';
import { logAudit } from './auditService.js';

export function generateApplicationNumber() {
  const year = new Date().getFullYear();
  const stamp = Date.now().toString().slice(-6);
  const suffix = crypto.randomInt(100, 999);
  return `BF-${year}-${stamp}${suffix}`;
}

export async function createApplicationWithUniqueNumber(data = {}, { attempts = 5, generateNumber = generateApplicationNumber } = {}) {
  const maxAttempts = Math.max(1, Number(attempts) || 1);
  let lastError;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      return await Application.create({
        ...data,
        applicationNumber: generateNumber(),
      });
    } catch (error) {
      const isNumberCollision = error?.code === 11000
        && (error?.keyPattern?.applicationNumber
          || error?.keyValue?.applicationNumber
          || /applicationNumber/i.test(error?.message || ''));
      if (!isNumberCollision) throw error;
      lastError = error;
    }
  }
  const error = new Error('Could not generate a unique application number. Please try again.');
  error.statusCode = 503;
  error.cause = lastError;
  throw error;
}

export function applicationPopulate(query) {
  return query
    .populate('business', 'businessName category businessType owner registrationNumber address district city state pincode description')
    .populate('approval', 'approvalName department businessCategory requiredDocuments description eligibility estimatedProcessingDays')
    .populate('department', 'departmentName')
    .populate('assignedOfficer', 'name email role department designation')
    .populate({
      path: 'documents',
      populate: [
        { path: 'business', select: 'businessName owner' },
        { path: 'application', select: 'applicationNumber business' },
        { path: 'uploadedBy', select: 'name role' },
        { path: 'reviewedBy', select: 'name role' },
      ],
    });
}

export async function getApplicationById(applicationId) {
  return applicationPopulate(Application.findById(applicationId));
}

export async function getApplicationByNumber(applicationNumber) {
  return applicationPopulate(Application.findOne({ applicationNumber }));
}

export function applicationLookupQuery(id) {
  return /^[a-fA-F0-9]{24}$/.test(String(id || ''))
    ? { $or: [{ _id: id }, { applicationNumber: id }] }
    : { applicationNumber: id };
}

export async function getApplicationByIdOrNumberPopulated(id) {
  return applicationPopulate(Application.findOne(applicationLookupQuery(id)));
}

export async function findApplicationRaw(id) {
  const query = Application.findOne(applicationLookupQuery(id))
    .populate('business', 'businessName owner category')
    .populate('approval', 'approvalName department requiredDocuments estimatedProcessingDays businessCategory')
    .populate('department', 'departmentName')
    .populate('assignedOfficer', 'name email role')
    .populate('documents');
  return query;
}

export function canAccessApplication(application, user) {
  if (!application || !user) return false;
  if (user.role === 'admin') return true;
  if (user.role === 'officer') {
    const assigned = application.assignedOfficer && (application.assignedOfficer._id || application.assignedOfficer);
    return Boolean(assigned && assigned.toString() === user._id.toString());
  }
  const owner = application.business?.owner;
  return Boolean(
    application.submittedBy?.toString() === user._id.toString()
    || (owner && owner.toString() === user._id.toString()),
  );
}

export function buildApplicationDetailsFromBody(body = {}) {
  const applicantSource = body.applicant || {};
  const formValues = body.formValues || body.applicationDetails?.formValues || {};
  const applicant = {
    fullName: applicantSource.fullName || formValues.applicantFullName || body.applicantFullName || '',
    email: applicantSource.email || formValues.applicantEmail || body.applicantEmail || '',
    phone: applicantSource.phone || formValues.applicantPhone || body.applicantPhone || '',
    designation: applicantSource.designation || formValues.applicantDesignation || body.applicantDesignation || '',
    idType: applicantSource.idType || formValues.applicantIdType || body.applicantIdType || '',
    idNumber: applicantSource.idNumber || formValues.applicantIdNumber || body.applicantIdNumber || '',
    correspondenceAddress: applicantSource.correspondenceAddress
      || formValues.correspondenceAddress
      || body.correspondenceAddress
      || '',
  };
  return {
    applicant,
    formValues,
    complianceRecordId: body.complianceRecordId || formValues.complianceRecordId || '',
  };
}

export async function pushTimeline(application, label, at = new Date()) {
  application.timeline.push({ label, at, complete: true });
}

export async function pushStatusHistory(application, status, note, changedBy) {
  application.statusHistory.push({ status, at: new Date(), note, changedBy });
}

const APPROVAL_VALIDITY_YEARS = 1;
export const RENEWAL_PURPOSE = 'Renewal / continuation (demo)';

function dateOnly(value) {
  return value ? new Date(value).toISOString().slice(0, 10) : '';
}

function addApprovalValidityPeriod(date) {
  const extended = new Date(date);
  extended.setFullYear(extended.getFullYear() + APPROVAL_VALIDITY_YEARS);
  return extended;
}

function toIdString(value) {
  if (!value) return '';
  if (typeof value === 'object') {
    if (value._id) return value._id.toString();
    if (typeof value.toString === 'function') return value.toString();
    return '';
  }
  return String(value);
}

function complianceRecordIdCandidates(application) {
  const ids = [];
  const add = (value) => {
    const id = toIdString(value).trim();
    if (id && !ids.includes(id)) ids.push(id);
  };
  add(application?.complianceRecord);
  add(application?.applicationDetails?.complianceRecordId);
  add(application?.applicationDetails?.formValues?.complianceRecordId);
  return ids;
}

function applicationPurpose(application) {
  return String(application?.applicationDetails?.formValues?.applicationPurpose || '').trim();
}

export function isRenewalPurpose(application) {
  return applicationPurpose(application) === RENEWAL_PURPOSE;
}

async function findComplianceRecordedForApplication(application, businessId, approvalId) {
  const applicationId = toIdString(application?._id);
  const applicationNumber = application?.applicationNumber || '';
  const historyTerms = [];
  if (applicationId) historyTerms.push({ 'history.applicationId': applicationId });
  if (applicationNumber) {
    historyTerms.push({ 'history.applicationNumber': applicationNumber });
    const escapedNumber = applicationNumber.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    historyTerms.push(
      { 'history.note': { $regex: escapedNumber } },
      { 'history.title': { $regex: escapedNumber } },
    );
  }
  if (!businessId || !approvalId || historyTerms.length === 0) return null;

  const candidates = await ComplianceRecord.find({
    business: businessId,
    approval: approvalId,
    $or: historyTerms,
  }).limit(2);
  const matches = candidates.filter((record) => isApplicationRecordedInHistory(record, application));
  if (matches.length > 1) {
    const error = new Error('Multiple compliance records are already linked to this application.');
    error.statusCode = 409;
    throw error;
  }
  return matches[0] || null;
}

export async function resolveComplianceLink({ complianceRecordId, businessId, approvalId }) {
  const recordId = String(complianceRecordId || '').trim();
  if (!recordId || !mongoose.Types.ObjectId.isValid(recordId)) return null;
  const record = await ComplianceRecord.findById(recordId);
  if (!record) return null;
  if (!businessId || !record.business || record.business.toString() !== String(businessId)) return null;
  if (!approvalId || !record.approval || record.approval.toString() !== String(approvalId)) return null;
  return record;
}

async function resolveComplianceTarget(application) {
  const businessId = toIdString(application?.business);
  const approvalId = toIdString(application?.approval);
  const renewalPurpose = isRenewalPurpose(application);
  const candidateIds = complianceRecordIdCandidates(application);

  let invalidReference = false;
  for (const candidateId of candidateIds) {
    const record = await resolveComplianceLink({ complianceRecordId: candidateId, businessId, approvalId });
    if (record) {
      if (!renewalPurpose && !isApplicationRecordedInHistory(record, application)) {
        return {
          record: null,
          renewalPurpose: false,
          hasReference: true,
          invalidReference: false,
          ambiguous: false,
          missingLookup: false,
          fallback: false,
          nonRenewalLinked: true,
        };
      }
      return {
        record,
        renewalPurpose,
        hasReference: true,
        invalidReference,
        ambiguous: false,
        missingLookup: false,
        fallback: false,
        nonRenewalLinked: false,
      };
    }
    invalidReference = true;
  }

  if (candidateIds.length > 0) {
    return {
      record: null,
      renewalPurpose,
      hasReference: true,
      invalidReference: true,
      ambiguous: false,
      missingLookup: false,
      fallback: false,
    };
  }
  const applicationRecord = await findComplianceRecordedForApplication(application, businessId, approvalId);
  if (applicationRecord) {
    return {
      record: applicationRecord,
      renewalPurpose,
      hasReference: false,
      invalidReference: false,
      ambiguous: false,
      missingLookup: false,
      fallback: false,
    };
  }
  if (!renewalPurpose) {
    return {
      record: null,
      renewalPurpose: false,
      hasReference: false,
      invalidReference: false,
      ambiguous: false,
      missingLookup: false,
      fallback: false,
    };
  }
  if (!businessId || !approvalId) {
    return {
      record: null,
      renewalPurpose: true,
      hasReference: false,
      invalidReference: false,
      ambiguous: false,
      missingLookup: true,
      fallback: false,
    };
  }

  const matches = await ComplianceRecord.find({ business: businessId, approval: approvalId })
    .sort({ issueDate: 1, createdAt: 1, _id: 1 })
    .limit(2);
  if (matches.length > 1) {
    return {
      record: null,
      renewalPurpose: true,
      hasReference: false,
      invalidReference: false,
      ambiguous: true,
      missingLookup: false,
      fallback: false,
    };
  }
  return {
    record: matches[0] || null,
    renewalPurpose: true,
    hasReference: false,
    invalidReference: false,
    ambiguous: false,
    missingLookup: false,
    fallback: Boolean(matches[0]),
  };
}

function complianceTargetError(target) {
  if (target.nonRenewalLinked) {
    const error = new Error('Only renewal applications can extend an existing compliance record.');
    error.statusCode = 409;
    return error;
  }
  if (target.record) return null;
  if (target.ambiguous) {
    const error = new Error('Multiple compliance records match this renewal application, so it cannot be renewed automatically.');
    error.statusCode = 409;
    return error;
  }
  if (target.missingLookup) {
    const error = new Error('This renewal application is missing the business or approval needed to locate its compliance record.');
    error.statusCode = 409;
    return error;
  }
  if (target.renewalPurpose && (target.hasReference || target.invalidReference)) {
    const error = new Error('This renewal application is not linked to a valid compliance record.');
    error.statusCode = 409;
    return error;
  }
  return null;
}

export async function assertApprovedApplicationCompliance(application) {
  const target = await resolveComplianceTarget(application);
  const error = complianceTargetError(target);
  if (error) throw error;
  return target;
}

function isApplicationRecordedInHistory(record, application) {
  const applicationId = application._id?.toString?.() || '';
  const applicationNumber = application.applicationNumber || '';
  return (record.history || []).some((entry) => (
    (applicationId && entry.applicationId === applicationId)
    || (applicationNumber && entry.applicationNumber === applicationNumber)
    || (applicationNumber && entry.note?.includes(applicationNumber))
    || (applicationNumber && entry.title?.includes(applicationNumber))
  ));
}

export async function createComplianceForApprovedApplication(application, actor) {
  const target = await resolveComplianceTarget(application);
  const targetError = complianceTargetError(target);
  if (targetError) throw targetError;
  const linkedRecord = target.record;

  if (linkedRecord) {
    if (!target.renewalPurpose && !isApplicationRecordedInHistory(linkedRecord, application)) {
      const error = new Error('Only renewal applications can extend an existing compliance record.');
      error.statusCode = 409;
      throw error;
    }
    const linkedId = linkedRecord._id.toString();
    const currentLinkedId = application.complianceRecord?._id?.toString?.()
      || application.complianceRecord?.toString?.()
      || '';
    if (currentLinkedId !== linkedId) {
      application.complianceRecord = linkedRecord._id;
      if (application.applicationDetails) {
        application.applicationDetails.complianceRecordId = linkedId;
      }
      await application.save();
    }
    if (!target.renewalPurpose) return linkedRecord;

    if (isApplicationRecordedInHistory(linkedRecord, application)) {
      return linkedRecord;
    }

    const approvalDate = dateOnly(new Date());
    const previousExpiryDate = dateOnly(linkedRecord.expiryDate);
    const extendedExpiry = addApprovalValidityPeriod(linkedRecord.expiryDate);
    const newExpiryDate = dateOnly(extendedExpiry);
    const historyEntry = {
      title: `Renewal approved: ${application.applicationNumber}`,
      date: approvalDate,
      note: `Renewal application ${application.applicationNumber} approved. Expiry extended from ${previousExpiryDate} to ${newExpiryDate}.`,
      applicationId: application._id.toString(),
      applicationNumber: application.applicationNumber,
      previousExpiryDate,
      newExpiryDate,
    };

    const updated = await ComplianceRecord.findOneAndUpdate(
      {
        _id: linkedRecord._id,
        'history.applicationId': { $ne: application._id.toString() },
        'history.applicationNumber': { $ne: application.applicationNumber },
      },
      {
        $set: { expiryDate: extendedExpiry },
        $push: { history: historyEntry },
      },
      { returnDocument: 'after' },
    );
    if (!updated) {
      return (await ComplianceRecord.findById(linkedRecord._id)) || linkedRecord;
    }

    await logAudit({
      performedBy: actor?._id || application.submittedBy,
      action: 'Compliance record renewed',
      targetType: 'ComplianceRecord',
      targetId: updated._id.toString(),
      details: `Extended "${updated.approvalName}" expiry from ${previousExpiryDate} to ${newExpiryDate} for application ${application.applicationNumber}.`,
    });
    return updated;
  }

  const applicationId = toIdString(application._id);
  const complianceId = new mongoose.Types.ObjectId(
    crypto.createHash('sha256')
      .update(`bizflow.compliance.application:${applicationId}`)
      .digest()
      .subarray(0, 12)
      .toString('hex'),
  );
  const now = new Date();
  const expiry = addApprovalValidityPeriod(now);
  const recordData = {
    business: application.business?._id || application.business,
    businessName: application.business?.businessName || '',
    approval: application.approval?._id || application.approval || null,
    approvalName: application.approvalName,
    departmentName: application.department?.departmentName || '',
    issueDate: now,
    expiryDate: expiry,
    history: [
      {
        title: 'Approval recorded',
        date: dateOnly(now),
        note: `Linked to approved application ${application.applicationNumber}.`,
        applicationId: application._id.toString(),
        applicationNumber: application.applicationNumber,
      },
    ],
    isDemoData: false,
  };
  let creationResult;
  try {
    creationResult = await ComplianceRecord.updateOne(
      { _id: complianceId },
      { $setOnInsert: recordData },
      { upsert: true },
    );
  } catch (error) {
    if (error?.code !== 11000) throw error;
  }

  const compliance = await ComplianceRecord.findById(complianceId);
  if (!compliance || !isApplicationRecordedInHistory(compliance, application)) {
    const error = new Error('Could not safely resolve the compliance record for this approved application.');
    error.statusCode = 409;
    throw error;
  }

  application.complianceRecord = compliance._id;
  if (application.applicationDetails) {
    application.applicationDetails.complianceRecordId = compliance._id.toString();
  }
  await application.save();
  if (creationResult?.upsertedCount) {
    await logAudit({
      performedBy: actor?._id || application.submittedBy,
      action: 'Compliance record created',
      targetType: 'ComplianceRecord',
      targetId: compliance._id.toString(),
      details: `Created for approved application ${application.applicationNumber}`,
    });
  }
  return compliance;
}

export async function notifySubmission(application, owner) {
  await createNotification({
    recipient: owner._id,
    title: 'Application submitted',
    message: `Your application ${application.applicationNumber} for ${application.approvalName} was submitted successfully.`,
    type: 'info',
    relatedApplication: application._id,
  });
}

export async function notifyBusiness(application, title, message, type = 'info') {
  const ownerId = application.submittedBy?._id || application.submittedBy
    || application.business?.owner?._id
    || application.business?.owner;
  if (!ownerId) return;
  await createNotification({
    recipient: ownerId,
    title,
    message,
    type,
    relatedApplication: application._id,
  });
}

export async function notifyAssignedOfficer(application, title, message, type = 'info') {
  const officerId = application.assignedOfficer?._id || application.assignedOfficer;
  if (!officerId) return;
  await createNotification({
    recipient: officerId,
    title,
    message,
    type,
    relatedApplication: application._id,
  });
}

export async function syncApplicationDocumentsArray(applicationId) {
  const docs = await Document.find({ application: applicationId }).select('_id');
  await Application.findByIdAndUpdate(applicationId, {
    documents: docs.map((doc) => doc._id),
  });
}

export async function markApplicationNotificationsRead(userId) {
  await Notification.updateMany(
    { recipient: userId, isRead: false },
    { $set: { isRead: true } },
  );
}

export { APPLICATION_STATUS, toApplicationSlug };
