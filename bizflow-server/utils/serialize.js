import mongoose from 'mongoose';
import {
  APPLICATION_STATUS_LABELS,
  toApplicationSlug,
} from './statusMaps.js';
import {
  sanitizeActivityDescription,
  sanitizeAuditDescription,
} from './activityText.js';

export function refId(value) {
  if (!value) return null;
  if (typeof value === 'object' && value._id) return value._id.toString();
  return value.toString();
}

export function isObjectId(value) {
  return Boolean(value && mongoose.Types.ObjectId.isValid(value));
}

export function serializeUser(user) {
  if (!user) return null;
  const department = user.department && typeof user.department === 'object'
    ? user.department.departmentName
    : '';
  const departmentId = user.department && typeof user.department === 'object'
    ? refId(user.department)
    : refId(user.department);

  return {
    id: user._id.toString(),
    userId: user._id.toString(),
    name: user.name,
    email: user.email,
    phone: user.phone || '',
    role: user.role,
    department,
    departmentId,
    status: user.accountStatus,
    accountStatus: user.accountStatus,
    designation: user.designation || '',
    avatarDataUrl: user.avatarDataUrl || '',
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
    isDemo: false,
  };
}

export function serializeBusiness(business) {
  if (!business) return null;
  const owner = business.owner && typeof business.owner === 'object'
    ? {
      id: business.owner._id.toString(),
      name: business.owner.name,
      email: business.owner.email,
      phone: business.owner.phone || '',
    }
    : null;

  return {
    id: business._id.toString(),
    businessId: business._id.toString(),
    ownerId: refId(business.owner),
    owner,
    businessName: business.businessName,
    category: business.category,
    businessType: business.businessType,
    description: business.description || '',
    address: business.address,
    fullAddress: business.address,
    district: business.district,
    city: business.city,
    state: business.state,
    pincode: business.pincode,
    registrationNumber: business.registrationNumber,
    contactDetails: business.contactDetails || {},
    status: business.status || 'active',
    createdAt: business.createdAt,
    updatedAt: business.updatedAt,
    isDemo: false,
  };
}

export function serializeDepartment(department) {
  if (!department) return null;
  const officers = (department.assignedOfficers || []).map((officer) => (
    typeof officer === 'object' && officer?._id
      ? { id: officer._id.toString(), name: officer.name, email: officer.email }
      : { id: officer.toString() }
  ));

  return {
    id: department._id.toString(),
    departmentName: department.departmentName,
    name: department.departmentName,
    description: department.description || '',
    officerIds: officers.map((officer) => officer.id),
    assignedOfficers: officers,
    status: department.status || 'active',
    isDemo: Boolean(department.isDemoData),
    createdAt: department.createdAt,
    updatedAt: department.updatedAt,
  };
}

export function serializeApproval(approval) {
  if (!approval) return null;
  const department = approval.department && typeof approval.department === 'object'
    ? approval.department.departmentName
    : '';
  const departmentId = refId(approval.department);

  return {
    id: approval._id.toString(),
    approvalId: approval._id.toString(),
    name: approval.approvalName,
    approvalName: approval.approvalName,
    department,
    departmentId,
    categories: approval.businessCategory || [],
    businessCategory: approval.businessCategory || [],
    status: approval.status,
    shortDescription: approval.shortDescription || '',
    description: approval.description || '',
    eligibility: approval.eligibility || '',
    requiredDocuments: approval.requiredDocuments || [],
    estimatedProcessingDays: approval.estimatedProcessingDays || 0,
    renewalInformation: approval.renewalInformation || '',
    isDemoData: Boolean(approval.isDemoData),
    isDemo: Boolean(approval.isDemoData),
    createdAt: approval.createdAt,
    updatedAt: approval.updatedAt,
  };
}

export function serializeDocument(document) {
  if (!document) return null;
  const application = document.application && typeof document.application === 'object'
    ? document.application
    : null;
  const business = document.business && typeof document.business === 'object'
    ? document.business
    : application?.business && typeof application.business === 'object'
      ? application.business
      : null;
  const reviewedBy = document.reviewedBy && typeof document.reviewedBy === 'object'
    ? document.reviewedBy.name
    : '';

  return {
    id: document._id.toString(),
    documentId: document._id.toString(),
    application: refId(document.application),
    applicationId: application?.applicationNumber || refId(document.application) || '',
    applicationRef: application?.applicationNumber || refId(document.application) || '',
    applicationStatus: application?.status || '',
    businessId: refId(document.business || application?.business) || '',
    businessName: business?.businessName || '',
    name: document.originalName,
    originalName: document.originalName,
    storedFileName: document.storedFileName,
    type: document.mimeType,
    mimeType: document.mimeType,
    size: document.fileSize,
    fileSize: document.fileSize,
    filePath: document.filePath,
    documentType: document.documentType || 'Supporting Document',
    slotId: document.slotId || '',
    slotLabel: document.slotLabel || '',
    status: document.verificationStatus || 'pending',
    verificationStatus: document.verificationStatus || 'pending',
    officerRemarks: document.officerRemarks || '',
    reviewRemark: document.officerRemarks || '',
    reviewedAt: document.reviewedAt || null,
    reviewedBy,
    notes: document.notes || '',
    source: document.source || 'manual',
    uploadedBy: refId(document.uploadedBy),
    uploadedAt: document.createdAt,
    createdAt: document.createdAt,
    updatedAt: document.updatedAt,
    versions: (document.versions || []).map((version) => ({
      id: version.versionId,
      versionNo: version.versionNo,
      name: version.originalName,
      type: version.mimeType,
      size: version.fileSize,
      uploadedAt: version.uploadedAt,
      note: version.note || '',
    })),
    currentVersionId: document.currentVersionId || null,
  };
}

export function serializeApplication(application, { includePrivate = false } = {}) {
  if (!application) return null;
  const business = application.business && typeof application.business === 'object'
    ? application.business
    : null;
  const approval = application.approval && typeof application.approval === 'object'
    ? application.approval
    : null;
  const department = application.department && typeof application.department === 'object'
    ? application.department
    : null;
  const officer = application.assignedOfficer && typeof application.assignedOfficer === 'object'
    ? application.assignedOfficer
    : null;
  const details = application.applicationDetails || {};
  const applicant = details.applicant || {};
  const docs = (application.documents || []).filter((doc) => doc && typeof doc === 'object' && doc._id);

  const documentsBySlot = {};
  const documentReviews = {};
  docs.forEach((doc) => {
    const serialized = serializeDocument(doc);
    const slotId = doc.slotId || 'supporting-note';
    if (!documentsBySlot[slotId]) documentsBySlot[slotId] = [];
    documentsBySlot[slotId].push({
      id: serialized.id,
      docId: serialized.id,
      name: serialized.name,
      size: serialized.size,
      type: serialized.type,
      status: serialized.status,
    });
    documentReviews[serialized.id] = {
      status: serialized.status,
      reviewedAt: serialized.reviewedAt,
      reviewedBy: serialized.reviewedBy,
      reviewRemark: serialized.officerRemarks || '',
    };
  });

  const statusLabel = APPLICATION_STATUS_LABELS[application.status] || application.status;
  const slug = toApplicationSlug(application.status);

  const payload = {
    id: application.applicationNumber,
    applicationId: application._id.toString(),
    applicationNumber: application.applicationNumber,
    status: slug,
    statusLabel,
    statusCanonical: application.status,
    businessId: refId(application.business),
    businessName: business?.businessName || application.businessName || '',
    businessCategory: business?.category || '',
    approvalId: refId(application.approval),
    approvalName: application.approvalName || approval?.approvalName || '',
    department: department?.departmentName || application.departmentName || '',
    departmentId: refId(application.department),
    applicantFullName: applicant.fullName || details.formValues?.applicantFullName || '',
    applicantEmail: applicant.email || details.formValues?.applicantEmail || '',
    applicantPhone: applicant.phone || details.formValues?.applicantPhone || '',
    applicantDesignation: applicant.designation || details.formValues?.applicantDesignation || '',
    applicantIdType: applicant.idType || details.formValues?.applicantIdType || '',
    applicantIdNumber: applicant.idNumber || details.formValues?.applicantIdNumber || '',
    correspondenceAddress: applicant.correspondenceAddress || details.formValues?.correspondenceAddress || '',
    formValues: details.formValues || {},
    applicationDetails: details,
    documents: documentsBySlot,
    documentList: docs.map(serializeDocument),
    documentReviews,
    submittedAt: application.submittedAt || null,
    createdAt: application.createdAt,
    updatedAt: application.updatedAt,
    statusHistory: (application.statusHistory || []).map((event) => ({
      status: toApplicationSlug(event.status),
      statusLabel: APPLICATION_STATUS_LABELS[event.status] || event.status,
      at: event.at,
      note: sanitizeActivityDescription(event.note, {
        applicationNumber: application.applicationNumber,
        action: APPLICATION_STATUS_LABELS[event.status] || event.status,
      }),
    })),
    timeline: (application.timeline || []).map((event) => ({
      label: event.label,
      at: event.at,
      complete: Boolean(event.complete),
    })),
    officerRemarks: (application.officerRemarks || []).map((remark) => ({
      at: remark.at,
      officerId: refId(remark.officer),
      officerName: remark.officerName || '',
      text: remark.text,
      visibility: 'business',
    })),
    correctionRequests: (application.correctionRequests || []).map((request) => ({
      id: request._id?.toString?.() || undefined,
      at: request.requestedAt,
      requestedAt: request.requestedAt,
      message: request.message,
      status: request.status,
      resolvedAt: request.resolvedAt || null,
      requestedBy: refId(request.requestedBy),
    })),
    assignedOfficerId: refId(application.assignedOfficer),
    assignedOfficerName: officer?.name || application.assignedOfficerName || '',
    assignedToId: refId(application.assignedOfficer),
    assignedToName: officer?.name || application.assignedOfficerName || '',
    complianceRecordId: refId(application.complianceRecord) || '',
    isDemo: false,
  };

  if (includePrivate) {
    payload.officerNotes = (application.officerNotes || []).map((note) => {
      const officerRef = note.officer && typeof note.officer === 'object' ? note.officer : null;
      const officerDepartment = officerRef?.department && typeof officerRef.department === 'object'
        ? officerRef.department.departmentName || ''
        : '';
      return {
        at: note.at,
        officerId: refId(note.officer),
        officerName: note.officerName || officerRef?.name || '',
        department: note.officerDepartment || officerDepartment,
        text: note.text,
      };
    });
    payload.officerActivity = (application.officerActivity || []).map((activity) => ({
      id: `${application.applicationNumber}-${activity.at instanceof Date ? activity.at.getTime() : Date.parse(activity.at)}-${activity.action}`,
      at: activity.at,
      officerId: refId(activity.officer),
      actor: activity.actor || '',
      action: activity.action,
      detail: sanitizeActivityDescription(activity.detail, {
        applicationNumber: application.applicationNumber,
        action: activity.action,
      }),
      visibility: 'officer',
    }));
  }

  return payload;
}

export function serializeNotification(notification, userId) {
  if (!notification) return null;
  const isBroadcast = !notification.recipient;
  const read = isBroadcast
    ? (notification.readBy || []).some((id) => id.toString() === userId?.toString())
    : Boolean(notification.isRead);

  return {
    id: notification._id.toString(),
    title: notification.title,
    message: notification.message,
    detail: notification.message,
    type: notification.type,
    audience: notification.audience,
    relatedApplication: refId(notification.relatedApplication),
    applicationId: notification.relatedApplication?.applicationNumber
      || refId(notification.relatedApplication)
      || null,
    isRead: read,
    isBroadcast,
    active: notification.active !== false,
    createdAt: notification.createdAt,
    at: notification.createdAt,
    isDemo: false,
  };
}

export function serializeComplianceRecord(record) {
  if (!record) return null;
  const business = record.business && typeof record.business === 'object' ? record.business : null;
  const approval = record.approval && typeof record.approval === 'object' ? record.approval : null;
  const dateOnly = (value) => (value ? new Date(value).toISOString().slice(0, 10) : null);

  return {
    id: record._id.toString(),
    businessId: refId(record.business),
    businessName: business?.businessName || record.businessName || '',
    approvalId: refId(record.approval),
    approvalName: record.approvalName || approval?.approvalName || '',
    department: record.departmentName || (record.department && typeof record.department === 'object'
      ? record.department.departmentName
      : ''),
    issueDate: dateOnly(record.issueDate),
    expiryDate: dateOnly(record.expiryDate),
    history: (record.history || []).map((entry) => ({
      id: entry._id?.toString?.() || undefined,
      title: entry.title,
      date: entry.date,
      note: entry.note || '',
      applicationId: entry.applicationId || '',
      applicationNumber: entry.applicationNumber || '',
      previousExpiryDate: entry.previousExpiryDate || '',
      newExpiryDate: entry.newExpiryDate || '',
    })),
    isDemo: Boolean(record.isDemoData),
  };
}

export function serializeAuditLog(log) {
  if (!log) return null;
  const actor = log.performedBy && typeof log.performedBy === 'object' ? log.performedBy : null;
  const source = actor?.role === 'admin'
    ? 'Admin'
    : actor?.role === 'officer'
      ? 'Officer'
      : actor?.role === 'business'
        ? 'Business'
        : 'System';

  const detail = sanitizeAuditDescription(log.details, log.action);

  return {
    id: log._id.toString(),
    at: log.timestamp || log.createdAt,
    timestamp: log.timestamp || log.createdAt,
    actor: actor?.name || 'System',
    actorId: refId(log.performedBy),
    performedBy: actor ? { id: actor._id.toString(), name: actor.name, role: actor.role } : null,
    action: log.action,
    detail,
    details: detail,
    targetType: log.targetType || '',
    targetId: log.targetId || '',
    source,
  };
}
