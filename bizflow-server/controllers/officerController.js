import mongoose from 'mongoose';
import Application from '../models/Application.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { serializeApplication } from '../utils/serialize.js';
import { clampString, queryString } from '../utils/validators.js';
import {
  APPLICATION_STATUS,
  APPLICATION_STATUS_LABELS,
  toApplicationCanonical,
  toApplicationSlug,
} from '../utils/statusMaps.js';
import {
  applicationPopulate,
  applicationLookupQuery,
  findApplicationRaw,
  createComplianceForApprovedApplication,
  notifyBusiness,
  assertApprovedApplicationCompliance,
} from '../services/applicationService.js';
import { querySerializedApplications } from './applicationController.js';
import { logAudit } from '../services/auditService.js';
import {
  activityStatusLabel,
  buildApplicationStatusDescription,
  conciseUserRemark,
  normalizeActivityText,
} from '../utils/activityText.js';

const OFFICER_TARGET_STATUSES = [
  APPLICATION_STATUS.UNDER_REVIEW,
  APPLICATION_STATUS.CORRECTION_REQUIRED,
  APPLICATION_STATUS.APPROVED,
  APPLICATION_STATUS.REJECTED,
];

const ALLOWED_TRANSITIONS = {
  [APPLICATION_STATUS.SUBMITTED]: [
    APPLICATION_STATUS.UNDER_REVIEW,
    APPLICATION_STATUS.CORRECTION_REQUIRED,
    APPLICATION_STATUS.APPROVED,
    APPLICATION_STATUS.REJECTED,
  ],
  [APPLICATION_STATUS.UNDER_REVIEW]: [
    APPLICATION_STATUS.CORRECTION_REQUIRED,
    APPLICATION_STATUS.APPROVED,
    APPLICATION_STATUS.REJECTED,
  ],
  [APPLICATION_STATUS.CORRECTION_REQUIRED]: [
    APPLICATION_STATUS.UNDER_REVIEW,
    APPLICATION_STATUS.APPROVED,
    APPLICATION_STATUS.REJECTED,
  ],
  [APPLICATION_STATUS.APPROVED]: [],
  [APPLICATION_STATUS.REJECTED]: [],
};

const OWNER_MESSAGE_BY_STATUS = {
  [APPLICATION_STATUS.UNDER_REVIEW]: 'Your application is now under review.',
  [APPLICATION_STATUS.CORRECTION_REQUIRED]: 'Corrections were requested for your application.',
  [APPLICATION_STATUS.APPROVED]: 'Your application has been approved.',
  [APPLICATION_STATUS.REJECTED]: 'Your application has been rejected.',
};

const NOTIFICATION_TITLE_BY_STATUS = {
  [APPLICATION_STATUS.UNDER_REVIEW]: 'Application under review',
  [APPLICATION_STATUS.CORRECTION_REQUIRED]: 'Correction requested',
  [APPLICATION_STATUS.APPROVED]: 'Application approved',
  [APPLICATION_STATUS.REJECTED]: 'Application rejected',
};

const NOTIFICATION_TYPE_BY_STATUS = {
  [APPLICATION_STATUS.UNDER_REVIEW]: 'info',
  [APPLICATION_STATUS.CORRECTION_REQUIRED]: 'warning',
  [APPLICATION_STATUS.APPROVED]: 'success',
  [APPLICATION_STATUS.REJECTED]: 'error',
};

function getOfficerDepartmentName(user) {
  const department = user?.department;
  if (department && typeof department === 'object') {
    return department.departmentName || department.name || '';
  }
  return '';
}

const getOfficerApplications = asyncHandler(async (req, res) => {
  const baseFilter = {
    assignedOfficer: req.user._id,
    status: { $ne: APPLICATION_STATUS.DRAFT },
  };
  const statusFilter = queryString(req.query.status);
  if (statusFilter && statusFilter !== 'all') {
    const canonical = toApplicationCanonical(statusFilter);
    if (canonical === APPLICATION_STATUS.DRAFT) {
      return res.json({ applications: [], total: 0, page: 1, pages: 1 });
    }
    if (canonical) baseFilter.status = canonical;
  }
  const result = await querySerializedApplications(req.user, baseFilter, req.query);
  res.json(result);
});

const getOfficerApplication = asyncHandler(async (req, res) => {
  const application = await applicationPopulate(Application.findOne(applicationLookupQuery(req.params.id)));
  if (!application) {
    res.status(404);
    throw new Error('Application not found.');
  }
  const assignedId = application.assignedOfficer?._id || application.assignedOfficer;
  if (!assignedId || assignedId.toString() !== req.user._id.toString()) {
    res.status(403);
    throw new Error('You can only access applications assigned to you.');
  }
  if (application.status === APPLICATION_STATUS.DRAFT) {
    res.status(403);
    throw new Error('Draft applications are not available for review.');
  }
  res.json({ application: serializeApplication(application, { includePrivate: true }) });
});

const updateApplicationStatus = asyncHandler(async (req, res) => {
  const requestedStatus = toApplicationCanonical(req.body.status);
  if (!requestedStatus || !OFFICER_TARGET_STATUSES.includes(requestedStatus)) {
    res.status(400);
    throw new Error('Select a valid application review status.');
  }
  const rawReason = clampString(req.body.reason || req.body.remark || req.body.officerRemark, 1000);
  const reason = conciseUserRemark(rawReason, 200);
  const internalNote = clampString(req.body.internalNote, 1000);

  if (
    [APPLICATION_STATUS.CORRECTION_REQUIRED, APPLICATION_STATUS.REJECTED].includes(requestedStatus)
    && !rawReason
  ) {
    res.status(400);
    throw new Error(requestedStatus === APPLICATION_STATUS.REJECTED
      ? 'Enter a reason before rejecting this application.'
      : 'Explain which corrections are required.');
  }

  const found = await findApplicationRaw(req.params.id);
  if (!found) {
    res.status(404);
    throw new Error('Application not found.');
  }
  const assignedId = found.assignedOfficer?._id || found.assignedOfficer;
  if (!assignedId || assignedId.toString() !== req.user._id.toString()) {
    res.status(403);
    throw new Error('You can only review applications assigned to you.');
  }

  const allowed = ALLOWED_TRANSITIONS[found.status] || [];
  if (!allowed.includes(requestedStatus)) {
    res.status(400);
    throw new Error(`Cannot move application from ${APPLICATION_STATUS_LABELS[found.status] || found.status} to ${APPLICATION_STATUS_LABELS[requestedStatus] || requestedStatus}.`);
  }

  if (requestedStatus === APPLICATION_STATUS.APPROVED) {
    await assertApprovedApplicationCompliance(found);
  }

  const now = new Date();
  const requiresVisibleReason = [
    APPLICATION_STATUS.CORRECTION_REQUIRED,
    APPLICATION_STATUS.REJECTED,
  ].includes(requestedStatus);
  const visibleReason = requiresVisibleReason ? normalizeActivityText(rawReason, 1000) : reason;
  const baseOwnerMessage = OWNER_MESSAGE_BY_STATUS[requestedStatus];
  const ownerMessage = `${baseOwnerMessage}${reason ? ` ${reason}` : ''}`;
  const ownerRemarkMessage = `${baseOwnerMessage}${visibleReason ? ` ${visibleReason}` : ''}`;
  const notificationReason = reason
    || (requiresVisibleReason ? normalizeActivityText(rawReason, 300) : '');
  const statusLabel = APPLICATION_STATUS_LABELS[requestedStatus] || requestedStatus;
  const descriptionStatusLabel = activityStatusLabel(statusLabel) || statusLabel;
  const statusDescription = buildApplicationStatusDescription(found.applicationNumber, descriptionStatusLabel);

  const pushUpdate = {
    statusHistory: {
      status: requestedStatus,
      at: now,
      note: ownerMessage,
      changedBy: req.user._id,
    },
    timeline: {
      label: statusLabel,
      at: now,
      complete: true,
    },
    officerRemarks: {
      at: now,
      officer: req.user._id,
      officerName: req.user.name,
      text: ownerRemarkMessage,
    },
    officerActivity: {
      at: now,
      officer: req.user._id,
      actor: req.user.name,
      action: statusLabel,
      detail: statusDescription,
      visibility: 'officer',
    },
  };

  if (internalNote) {
    pushUpdate.officerNotes = {
      at: now,
      officer: req.user._id,
      officerName: req.user.name,
      officerDepartment: getOfficerDepartmentName(req.user),
      text: internalNote,
    };
  }

  const updateDoc = {
    $set: { status: requestedStatus },
    $push: pushUpdate,
  };
  let arrayFilters;

  if (requestedStatus === APPLICATION_STATUS.CORRECTION_REQUIRED) {
    pushUpdate.correctionRequests = {
      requestedBy: req.user._id,
      requestedAt: now,
      message: rawReason,
      status: 'open',
      resolvedAt: null,
    };
  } else {
    updateDoc.$set['correctionRequests.$[openRequest].status'] = 'resolved';
    updateDoc.$set['correctionRequests.$[openRequest].resolvedAt'] = now;
    arrayFilters = [{ 'openRequest.status': 'open' }];
  }

  // Atomic status-guarded transition prevents concurrent requests from
  // duplicating statusHistory, timeline, remarks, activity, notifications or audit logs.
  const application = await Application.findOneAndUpdate(
    {
      _id: found._id,
      assignedOfficer: req.user._id,
      status: found.status,
    },
    updateDoc,
    {
      returnDocument: 'after',
      ...(arrayFilters ? { arrayFilters } : {}),
    },
  );
  if (!application) {
    res.status(409);
    throw new Error('This application status was updated concurrently. Refresh and try again.');
  }

  let populated = await applicationPopulate(Application.findById(application._id));

  if (requestedStatus === APPLICATION_STATUS.APPROVED) {
    await createComplianceForApprovedApplication(populated, req.user);
    populated = await applicationPopulate(Application.findById(application._id));
  }

  await notifyBusiness(
    populated,
    NOTIFICATION_TITLE_BY_STATUS[requestedStatus] || statusLabel,
    `${populated.approvalName} (${populated.applicationNumber}): ${baseOwnerMessage}${notificationReason ? ` ${notificationReason}` : ''}`,
    NOTIFICATION_TYPE_BY_STATUS[requestedStatus] || 'info',
  );

  await logAudit({
    performedBy: req.user._id,
    action: `Application ${statusLabel.toLowerCase()}`,
    targetType: 'Application',
    targetId: populated._id.toString(),
    details: statusDescription,
  });

  res.json({
    message: `Application marked ${statusLabel}.`,
    application: serializeApplication(populated, { includePrivate: true }),
  });
});

const addInternalNote = asyncHandler(async (req, res) => {
  const text = clampString(req.body.text || req.body.note, 1000);
  if (!text) {
    res.status(400);
    throw new Error('Write a note before saving.');
  }

  const found = await findApplicationRaw(req.params.id);
  if (!found) {
    res.status(404);
    throw new Error('Application not found.');
  }
  const assignedId = found.assignedOfficer?._id || found.assignedOfficer;
  if (!assignedId || assignedId.toString() !== req.user._id.toString()) {
    res.status(403);
    throw new Error('You can only add notes to applications assigned to you.');
  }

  const application = await Application.findById(found._id);
  const now = new Date();
  application.officerNotes.push({
    at: now,
    officer: req.user._id,
    officerName: req.user.name,
    officerDepartment: getOfficerDepartmentName(req.user),
    text,
  });
  application.officerActivity.push({
    at: now,
    officer: req.user._id,
    actor: req.user.name,
    action: 'Internal note added',
    detail: 'Private officer note',
    visibility: 'officer',
  });
  await application.save();

  await logAudit({
    performedBy: req.user._id,
    action: 'Internal note added',
    targetType: 'Application',
    targetId: application._id.toString(),
    details: `Private note added to ${application.applicationNumber}.`,
  });

  const populated = await applicationPopulate(Application.findById(application._id));
  res.status(201).json({
    message: 'Private officer note saved.',
    application: serializeApplication(populated, { includePrivate: true }),
  });
});

const getOfficerDashboard = asyncHandler(async (req, res) => {
  const applications = await Application.find({
    assignedOfficer: req.user._id,
    status: { $ne: APPLICATION_STATUS.DRAFT },
  }).select('status submittedAt');

  const count = (status) => applications.filter((item) => item.status === status).length;
  res.json({
    stats: {
      assigned: applications.length,
      pending: count(APPLICATION_STATUS.SUBMITTED),
      underReview: count(APPLICATION_STATUS.UNDER_REVIEW),
      approved: count(APPLICATION_STATUS.APPROVED),
      rejected: count(APPLICATION_STATUS.REJECTED),
      attention: count(APPLICATION_STATUS.CORRECTION_REQUIRED),
    },
  });
});

export {
  getOfficerApplications,
  getOfficerApplication,
  updateApplicationStatus,
  addInternalNote,
  getOfficerDashboard,
};
export default {
  getOfficerApplications,
  getOfficerApplication,
  updateApplicationStatus,
  addInternalNote,
  getOfficerDashboard,
};

export { toApplicationSlug };
