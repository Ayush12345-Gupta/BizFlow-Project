import mongoose from 'mongoose';
import Application from '../models/Application.js';
import Business from '../models/Business.js';
import ApprovalCatalogue from '../models/ApprovalCatalogue.js';
import Department from '../models/Department.js';
import User from '../models/User.js';
import Document from '../models/Document.js';
import {
  APPLICATION_STATUS,
  APPLICATION_STATUSES,
  toApplicationCanonical,
  toApplicationSlug,
  APPLICATION_STATUS_LABELS,
} from '../utils/statusMaps.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { serializeApplication, serializeDocument } from '../utils/serialize.js';
import { parsePagination, escapeRegex, clampString, queryString, isValidEmail } from '../utils/validators.js';
import {
  compareOfficerDeadline,
  compareOfficerUrgency,
  compareTimestamp,
  getOfficerPriority,
} from '../utils/officerPriority.js';
import {
  createApplicationWithUniqueNumber,
  applicationPopulate,
  applicationLookupQuery,
  canAccessApplication,
  buildApplicationDetailsFromBody,
  findApplicationRaw,
  notifySubmission,
  notifyAssignedOfficer,
  RENEWAL_PURPOSE,
  resolveComplianceLink,
} from '../services/applicationService.js';
import { createNotification, notifyRoles } from '../services/notificationService.js';
import { createApplicationDocument, removeAllFilesForDocument } from '../services/documentService.js';
import { logAudit } from '../services/auditService.js';

const EDITABLE_STATUSES = [APPLICATION_STATUS.DRAFT, APPLICATION_STATUS.CORRECTION_REQUIRED];

const APPROVAL_CATEGORY_FIELDS = {
  'restaurant/food': ['foodActivityType', 'premisesType'],
  manufacturing: ['productionCategory', 'workerCountRange'],
  'retail/shops': ['outletType'],
  'it/it services': ['serviceMode'],
  'startup/small business': ['businessStage'],
  other: ['activityCategory'],
};

const APPROVAL_FIELD_LABELS = {
  foodActivityType: 'Food activity type',
  premisesType: 'Premises type',
  productionCategory: 'Production category',
  workerCountRange: 'Approximate worker count',
  outletType: 'Outlet type',
  serviceMode: 'Service delivery mode',
  businessStage: 'Business stage',
  activityCategory: 'Activity category',
};

function categoryMatchesApproval(businessCategory, approvalCategories) {
  const businessKey = String(businessCategory || '').trim().toLowerCase();
  const approvalKeys = (Array.isArray(approvalCategories) ? approvalCategories : [])
    .map((category) => String(category || '').trim().toLowerCase())
    .filter(Boolean);
  if (approvalKeys.length === 0) return true;
  if (!businessKey) return false;
  return approvalKeys.includes(businessKey);
}

function missingApprovalFormFields(application) {
  const approvalCategories = Array.isArray(application.approval?.businessCategory)
    ? application.approval.businessCategory
    : [];
  const businessCategory = String(application.business?.category || '').trim();
  const matchedCategory = approvalCategories.find(
    (category) => String(category || '').trim().toLowerCase() === businessCategory.toLowerCase(),
  ) || approvalCategories[0] || businessCategory;
  const fields = APPROVAL_CATEGORY_FIELDS[String(matchedCategory || '').trim().toLowerCase()] || [];
  const formValues = application.applicationDetails?.formValues || {};
  return fields
    .filter((field) => !String(formValues[field] || '').trim())
    .map((field) => APPROVAL_FIELD_LABELS[field] || field);
}

const ALL_APPROVAL_SPECIFIC_FIELDS = new Set(Object.values(APPROVAL_CATEGORY_FIELDS).flat());
const UNSAFE_FORM_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function filterFormValuesForApproval(source, approval, businessCategory) {
  if (!source || typeof source !== 'object' || Array.isArray(source)) return source;
  const approvalCategories = Array.isArray(approval?.businessCategory)
    ? approval.businessCategory
    : [];
  const normalizedBusinessCategory = String(businessCategory || '').trim().toLowerCase();
  const matchedCategory = approvalCategories.find(
    (category) => String(category || '').trim().toLowerCase() === normalizedBusinessCategory,
  ) || approvalCategories[0] || normalizedBusinessCategory;
  const allowedSpecific = new Set(
    APPROVAL_CATEGORY_FIELDS[String(matchedCategory || '').trim().toLowerCase()] || [],
  );
  const filtered = {};
  for (const [key, value] of Object.entries(source)) {
    if (UNSAFE_FORM_KEYS.has(key)) continue;
    if (ALL_APPROVAL_SPECIFIC_FIELDS.has(key) && !allowedSpecific.has(key)) continue;
    filtered[key] = value;
  }
  return filtered;
}

const APPLICANT_FIELD_MAP = [
  ['fullName', 'applicantFullName'],
  ['email', 'applicantEmail'],
  ['phone', 'applicantPhone'],
  ['designation', 'applicantDesignation'],
  ['idType', 'applicantIdType'],
  ['idNumber', 'applicantIdNumber'],
  ['correspondenceAddress', 'correspondenceAddress'],
];

function mergeApplicationDetails(existingDetails, body = {}) {
  const current = existingDetails && typeof existingDetails === 'object' ? existingDetails : {};
  const currentApplicant = current.applicant && typeof current.applicant === 'object' ? current.applicant : {};
  const currentFormValues = current.formValues && typeof current.formValues === 'object' && !Array.isArray(current.formValues)
    ? current.formValues
    : {};
  const incomingApplicant = body.applicant && typeof body.applicant === 'object' ? body.applicant : {};
  const incomingFormValues = body.formValues && typeof body.formValues === 'object' && !Array.isArray(body.formValues)
    ? body.formValues
    : (body.applicationDetails?.formValues && typeof body.applicationDetails.formValues === 'object' && !Array.isArray(body.applicationDetails.formValues)
      ? body.applicationDetails.formValues
      : {});

  const applicant = { ...currentApplicant };
  for (const [field, formAlias] of APPLICANT_FIELD_MAP) {
    if (Object.prototype.hasOwnProperty.call(incomingApplicant, field) && incomingApplicant[field] !== undefined) {
      applicant[field] = incomingApplicant[field] == null ? '' : String(incomingApplicant[field]);
    } else if (incomingFormValues[formAlias] !== undefined && incomingFormValues[formAlias] !== null) {
      applicant[field] = String(incomingFormValues[formAlias]);
    } else if (body[formAlias] !== undefined && body[formAlias] !== null) {
      applicant[field] = String(body[formAlias]);
    }
  }

  const formValues = { ...currentFormValues };
  for (const [key, value] of Object.entries(incomingFormValues)) {
    if (value !== undefined) formValues[key] = value;
  }

  return {
    applicant,
    formValues,
    complianceRecordId: current.complianceRecordId || '',
  };
}

export async function querySerializedApplications(user, baseFilter = {}, queryParams = {}) {
  const mongoQuery = { ...baseFilter };
  const and = [];

  const statusParam = queryString(queryParams.status);
  if (statusParam && statusParam !== 'all') {
    const canonical = toApplicationCanonical(statusParam) || statusParam;
    if (['officer', 'admin'].includes(user.role) && canonical === APPLICATION_STATUS.DRAFT) {
      return { applications: [], total: 0, page: 1, pages: 1 };
    }
    mongoQuery.status = canonical;
  }

  const departmentParam = queryString(queryParams.department);
  if (departmentParam && departmentParam !== 'all') {
    if (mongoose.Types.ObjectId.isValid(departmentParam)) {
      mongoQuery.department = departmentParam;
    } else {
      const department = await Department.findOne({
        departmentName: new RegExp(`^${escapeRegex(departmentParam)}$`, 'i'),
      }).select('_id');
      if (department) mongoQuery.department = department._id;
      else and.push({ department: null });
    }
  }

  const searchParam = queryString(queryParams.search);
  if (searchParam) {
    const regex = new RegExp(escapeRegex(searchParam), 'i');
    const [businessIds, departmentIds, officerIds] = await Promise.all([
      Business.find({ businessName: regex }).distinct('_id'),
      Department.find({ departmentName: regex }).distinct('_id'),
      User.find({ name: regex }).distinct('_id'),
    ]);
    and.push({
      $or: [
        { applicationNumber: regex },
        { approvalName: regex },
        { business: { $in: businessIds } },
        { department: { $in: departmentIds } },
        { assignedOfficer: { $in: officerIds } },
      ],
    });
  }

  const dateFromParam = queryString(queryParams.dateFrom, 40);
  const dateToParam = queryString(queryParams.dateTo, 40);
  if (dateFromParam || dateToParam) {
    const range = {};
    if (dateFromParam) {
      const from = new Date(`${dateFromParam}T00:00:00.000Z`);
      if (!Number.isNaN(from.getTime())) range.$gte = from;
    }
    if (dateToParam) {
      const to = new Date(`${dateToParam}T23:59:59.999Z`);
      if (!Number.isNaN(to.getTime())) range.$lte = to;
    }
    if (Object.keys(range).length > 0) and.push({ submittedAt: range });
  }

  if (and.length > 0) mongoQuery.$and = and;

  const sortByRaw = queryString(queryParams.sortBy, 40);
  const sortDir = queryString(queryParams.sortDir, 10) === 'asc' ? 1 : -1;
  const { page, limit, skip } = parsePagination(queryParams, { defaultLimit: 200, maxLimit: 500 });
  const includePrivate = user.role !== 'business';
  const priorityParam = queryString(queryParams.priority, 20);
  const priorityFilter = ['high', 'medium', 'normal'].includes(priorityParam) ? priorityParam : '';
  const computedSort = sortByRaw === 'urgency' || sortByRaw === 'deadline-asc';

  if (priorityFilter || computedSort) {
    // Server-side priority/SLA ordering uses only lightweight fields so large
    // officer queues stay paginated without loading full application documents.
    const leanCandidates = await Application.find(mongoQuery)
      .select('_id status submittedAt updatedAt')
      .lean();
    const now = new Date();
    let filtered = priorityFilter
      ? leanCandidates.filter((application) => getOfficerPriority(application, now) === priorityFilter)
      : leanCandidates;
    if (sortByRaw === 'urgency') {
      filtered = [...filtered].sort((left, right) => compareOfficerUrgency(left, right, now));
    } else if (sortByRaw === 'deadline-asc') {
      filtered = [...filtered].sort((left, right) => compareOfficerDeadline(left, right, now));
    } else if (sortByRaw === 'submittedAt') {
      filtered = [...filtered].sort(compareTimestamp('submittedAt', sortDir));
    } else {
      filtered = [...filtered].sort(compareTimestamp('updatedAt', -1));
    }
    const total = filtered.length;
    const pageIds = filtered.slice(skip, skip + limit).map((application) => application._id);
    const pageDocs = pageIds.length > 0
      ? await applicationPopulate(Application.find({ _id: { $in: pageIds } }))
      : [];
    const docsById = new Map(pageDocs.map((application) => [application._id.toString(), application]));
    const ordered = pageIds.map((id) => docsById.get(id.toString())).filter(Boolean);
    return {
      applications: ordered.map((application) => serializeApplication(application, { includePrivate })),
      total,
      page,
      pages: Math.max(1, Math.ceil(total / limit)),
    };
  }

  const sortKey = sortByRaw === 'submittedAt' ? 'submittedAt' : 'updatedAt';

  const [applications, total] = await Promise.all([
    applicationPopulate(Application.find(mongoQuery))
      .sort({ [sortKey]: sortDir, _id: -1 })
      .skip(skip)
      .limit(limit),
    Application.countDocuments(mongoQuery),
  ]);

  return {
    applications: applications.map((application) => serializeApplication(application, { includePrivate })),
    total,
    page,
    pages: Math.max(1, Math.ceil(total / limit)),
  };
}

function removeApplicationDocuments(applicationId) {
  return Document.find({ application: applicationId }).then(async (docs) => {
    await Promise.all(docs.map((doc) => removeAllFilesForDocument(doc)));
    await Document.deleteMany({ application: applicationId });
  });
}

const getApplications = asyncHandler(async (req, res) => {
  const baseFilter = {};
  if (req.user.role === 'business') baseFilter.submittedBy = req.user._id;
  else if (req.user.role === 'officer') {
    baseFilter.assignedOfficer = req.user._id;
    baseFilter.status = { $ne: APPLICATION_STATUS.DRAFT };
  } else if (req.user.role === 'admin') {
    baseFilter.status = { $ne: APPLICATION_STATUS.DRAFT };
  }

  const statusFilter = queryString(req.query.status);
  if (req.user.role === 'officer' && statusFilter && statusFilter !== 'all') {
    const canonical = toApplicationCanonical(statusFilter);
    if (canonical === APPLICATION_STATUS.DRAFT) {
      return res.json({ applications: [], total: 0, page: 1, pages: 1 });
    }
    if (canonical) baseFilter.status = canonical;
  }

  const result = await querySerializedApplications(req.user, baseFilter, req.query);
  res.json(result);
});

const getApplicationSummary = asyncHandler(async (req, res) => {
  const match = {};
  if (req.user.role === 'business') match.submittedBy = req.user._id;
  else if (req.user.role === 'officer') {
    match.assignedOfficer = req.user._id;
    match.status = { $ne: APPLICATION_STATUS.DRAFT };
  } else if (req.user.role === 'admin') {
    match.status = { $ne: APPLICATION_STATUS.DRAFT };
  }
  const rows = await Application.aggregate([
    { $match: match },
    { $group: { _id: '$status', count: { $sum: 1 } } },
  ]);
  const byStatus = {};
  let total = 0;
  for (const row of rows) {
    if (!row._id) continue;
    byStatus[toApplicationSlug(row._id)] = row.count;
    total += row.count;
  }
  res.json({ total, byStatus });
});

const getApplication = asyncHandler(async (req, res) => {
  const application = await applicationPopulate(Application.findOne(applicationLookupQuery(req.params.id)));
  if (!application) {
    res.status(404);
    throw new Error('Application not found.');
  }
  if (!canAccessApplication(application, req.user)) {
    res.status(403);
    throw new Error('You do not have access to this application.');
  }
  if (req.user.role === 'officer' && application.status === APPLICATION_STATUS.DRAFT) {
    res.status(403);
    throw new Error('Draft applications are not available for officer review.');
  }
  const includePrivate = req.user.role !== 'business';
  res.json({ application: serializeApplication(application, { includePrivate }) });
});

const createApplication = asyncHandler(async (req, res) => {
  const businessId = req.body.businessId || req.body.business;
  const approvalId = req.body.approvalId || req.body.approval;

  if (!mongoose.Types.ObjectId.isValid(businessId)) {
    res.status(400);
    throw new Error('Select a valid business.');
  }
  if (!mongoose.Types.ObjectId.isValid(approvalId)) {
    res.status(400);
    throw new Error('Select a valid approval.');
  }

  const business = await Business.findById(businessId);
  if (!business) {
    res.status(404);
    throw new Error('Business not found.');
  }
  if (business.owner.toString() !== req.user._id.toString()) {
    res.status(403);
    throw new Error('You can only create applications for your own business.');
  }

  const applicationDetails = buildApplicationDetailsFromBody(req.body);
  if (!applicationDetails.formValues.businessId) applicationDetails.formValues.businessId = businessId;
  if (!applicationDetails.formValues.approvalId) applicationDetails.formValues.approvalId = approvalId;

  const renewalRequested = String(applicationDetails.formValues.applicationPurpose || '').trim() === RENEWAL_PURPOSE;
  const suppliedComplianceRecordId = String(
    req.body.complianceRecordId || applicationDetails.complianceRecordId || '',
  ).trim();

  const approval = await ApprovalCatalogue.findById(approvalId).populate('department', 'departmentName');
  if (!approval) {
    res.status(404);
    throw new Error('Approval entry is not available.');
  }
  if (approval.status === 'inactive' && !renewalRequested) {
    res.status(404);
    throw new Error('Approval entry is not available.');
  }
  if (!categoryMatchesApproval(business.category, approval.businessCategory)) {
    res.status(400);
    throw new Error('This approval is not available for the selected business category.');
  }

  let complianceRecord = null;
  if (renewalRequested) {
    // A renewal manages an existing obligation, so it may reference a deactivated
    // approval without reactivating it. When the approval is deactivated, the renewal
    // must explicitly reference a valid compliance record for this business+approval;
    // when the approval is active, an explicit link is optional (resolved later at
    // approval time) but, if supplied, must be valid and not expired.
    const requireExplicitLink = approval.status === 'inactive';
    if (requireExplicitLink && !suppliedComplianceRecordId) {
      res.status(400);
      throw new Error('Select a valid compliance record for this renewal application.');
    }
    if (suppliedComplianceRecordId) {
      complianceRecord = await resolveComplianceLink({
        complianceRecordId: suppliedComplianceRecordId,
        businessId: business._id,
        approvalId: approval._id,
      });
      if (!complianceRecord) {
        res.status(400);
        throw new Error('Select a valid compliance record for this renewal application.');
      }
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const expiry = new Date(complianceRecord.expiryDate);
      expiry.setHours(0, 0, 0, 0);
      if (expiry < today) {
        res.status(409);
        throw new Error('This compliance record has expired and cannot be renewed.');
      }
    }
  }
  if (complianceRecord) {
    applicationDetails.complianceRecordId = complianceRecord._id.toString();
  } else {
    applicationDetails.complianceRecordId = '';
  }

  // Remove approval-specific fields that belong to a different approval category
  // while preserving common, applicant, metadata and custom/legacy fields.
  applicationDetails.formValues = filterFormValuesForApproval(
    applicationDetails.formValues || {},
    approval,
    business.category,
  );

  const now = new Date();
  const application = await createApplicationWithUniqueNumber({
    business: business._id,
    submittedBy: req.user._id,
    approval: approval._id,
    approvalName: approval.approvalName,
    department: approval.department?._id || approval.department || null,
    applicationDetails,
    status: APPLICATION_STATUS.DRAFT,
    complianceRecord: complianceRecord?._id || null,
    timeline: [{ label: 'Draft saved', at: now, complete: true }],
    statusHistory: [{
      status: APPLICATION_STATUS.DRAFT,
      at: now,
      note: 'Draft created.',
      changedBy: req.user._id,
    }],
  });

  await logAudit({
    performedBy: req.user._id,
    action: 'Application draft created',
    targetType: 'Application',
    targetId: application._id.toString(),
    details: `Created draft ${application.applicationNumber} for ${approval.approvalName}.`,
  });

  const populated = await applicationPopulate(Application.findById(application._id));
  res.status(201).json({
    message: 'Application draft saved.',
    application: serializeApplication(populated, { includePrivate: false }),
  });
});

const updateApplication = asyncHandler(async (req, res) => {
  const application = await findApplicationRaw(req.params.id);
  if (!application) {
    res.status(404);
    throw new Error('Application not found.');
  }
  if (!canAccessApplication(application, req.user)) {
    res.status(403);
    throw new Error('You can only edit your own applications.');
  }
  if (!EDITABLE_STATUSES.includes(application.status)) {
    res.status(409);
    throw new Error('This application can no longer be edited.');
  }

  if (req.body.businessId) {
    if (!mongoose.Types.ObjectId.isValid(req.body.businessId)) {
      res.status(400);
      throw new Error('Select a valid business.');
    }
    const business = await Business.findById(req.body.businessId);
    if (!business || business.owner.toString() !== req.user._id.toString()) {
      res.status(403);
      throw new Error('You can only use your own business.');
    }
    application.business = business._id;
  }

  if (req.body.approvalId) {
    if (!mongoose.Types.ObjectId.isValid(req.body.approvalId)) {
      res.status(400);
      throw new Error('Select a valid approval.');
    }
    const existingPurpose = String(application.applicationDetails?.formValues?.applicationPurpose || '').trim();
    const incomingPurpose = String(
      req.body.formValues?.applicationPurpose
        || req.body.applicationDetails?.formValues?.applicationPurpose
        || '',
    ).trim();
    const renewalRequested = existingPurpose === RENEWAL_PURPOSE || incomingPurpose === RENEWAL_PURPOSE;
    const approval = await ApprovalCatalogue.findById(req.body.approvalId);
    if (!approval || (approval.status === 'inactive' && !renewalRequested)) {
      res.status(404);
      throw new Error('Approval entry is not available.');
    }
    application.approval = approval._id;
    application.approvalName = approval.approvalName;
    application.department = approval.department || null;
  }

  // Remove incoming approval-specific fields that belong to a different approval
  // category while preserving common, applicant, metadata and custom/legacy fields.
  const [businessDoc, approvalDoc] = await Promise.all([
    Business.findById(application.business?._id || application.business).select('category'),
    ApprovalCatalogue.findById(application.approval?._id || application.approval).select('businessCategory'),
  ]);
  if (req.body.formValues) {
    req.body.formValues = filterFormValuesForApproval(req.body.formValues, approvalDoc, businessDoc?.category || '');
  }
  if (req.body.applicationDetails?.formValues) {
    req.body.applicationDetails.formValues = filterFormValuesForApproval(
      req.body.applicationDetails.formValues,
      approvalDoc,
      businessDoc?.category || '',
    );
  }

  const mergedDetails = mergeApplicationDetails(application.applicationDetails, req.body);
  if (req.body.businessId) {
    mergedDetails.formValues = { ...mergedDetails.formValues, businessId: req.body.businessId };
  }
  if (req.body.approvalId) {
    mergedDetails.formValues = { ...mergedDetails.formValues, approvalId: req.body.approvalId };
  }
  application.applicationDetails = mergedDetails;

  const renewalRequested = String(mergedDetails.formValues?.applicationPurpose || '').trim() === RENEWAL_PURPOSE;
  const incomingComplianceRecordId = String(
    req.body.complianceRecordId
      || req.body.applicationDetails?.complianceRecordId
      || req.body.formValues?.complianceRecordId
      || '',
  ).trim();
  if (renewalRequested) {
    if (incomingComplianceRecordId) {
      const record = await resolveComplianceLink({
        complianceRecordId: incomingComplianceRecordId,
        businessId: application.business?._id || application.business,
        approvalId: application.approval?._id || application.approval,
      });
      if (!record) {
        res.status(400);
        throw new Error('Select a valid compliance record for this renewal application.');
      }
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const expiry = new Date(record.expiryDate);
      expiry.setHours(0, 0, 0, 0);
      if (expiry < today) {
        res.status(409);
        throw new Error('This compliance record has expired and cannot be renewed.');
      }
      application.complianceRecord = record._id;
      application.applicationDetails.complianceRecordId = record._id.toString();
    } else {
      const currentLinkId = application.complianceRecord
        || application.applicationDetails.complianceRecordId;
      if (currentLinkId) {
        const validLink = await resolveComplianceLink({
          complianceRecordId: currentLinkId,
          businessId: application.business?._id || application.business,
          approvalId: application.approval?._id || application.approval,
        });
        if (!validLink) {
          application.complianceRecord = null;
          application.applicationDetails.complianceRecordId = '';
        }
      }
    }
  } else {
    application.complianceRecord = null;
    application.applicationDetails.complianceRecordId = '';
  }

  if (req.body.businessId || req.body.approvalId) {
    const [businessForCheck, approvalForCheck] = await Promise.all([
      Business.findById(application.business?._id || application.business).select('category'),
      ApprovalCatalogue.findById(application.approval?._id || application.approval).select('businessCategory'),
    ]);
    if (businessForCheck && approvalForCheck && !categoryMatchesApproval(
      businessForCheck.category,
      approvalForCheck.businessCategory,
    )) {
      res.status(400);
      throw new Error('This approval is not available for the selected business category.');
    }
  }

  await application.save();

  await logAudit({
    performedBy: req.user._id,
    action: application.status === APPLICATION_STATUS.DRAFT ? 'Application draft updated' : 'Application updated after corrections',
    targetType: 'Application',
    targetId: application._id.toString(),
    details: `${application.approvalName} (${application.applicationNumber}) details updated.`,
  });

  // Application schema does not allow direct reassignment through save on populated paths; update via ids.
  const populated = await applicationPopulate(Application.findById(application._id));
  res.json({
    message: 'Application updated.',
    application: serializeApplication(populated, { includePrivate: false }),
  });
});

function validateRequiredDocuments(application, documents) {
  const required = application.approval?.requiredDocuments || [];
  if (!Array.isArray(required) || required.length === 0) return [];
  const presentLabels = new Set(
    documents.map((doc) => String(doc.slotLabel || doc.documentType || '').trim().toLowerCase()),
  );
  return required.filter((label) => !presentLabels.has(String(label).trim().toLowerCase()));
}

function missingApplicationDetailFields(application) {
  const details = application.applicationDetails && typeof application.applicationDetails === 'object'
    ? application.applicationDetails
    : {};
  const applicant = details.applicant && typeof details.applicant === 'object' ? details.applicant : {};
  const formValues = details.formValues && typeof details.formValues === 'object' ? details.formValues : {};
  const missing = [];
  const checks = [
    ['full name', applicant.fullName],
    ['email', applicant.email],
    ['phone', applicant.phone],
    ['designation', applicant.designation],
    ['ID type', applicant.idType],
    ['ID number', applicant.idNumber],
    ['correspondence address', applicant.correspondenceAddress],
    ['application purpose', formValues.applicationPurpose],
    ['business activity notes', formValues.operationalNotes],
  ];
  for (const [label, value] of checks) {
    if (!String(value || '').trim()) missing.push(label);
  }
  return { missing, email: String(applicant.email || '').trim() };
}

const submitApplication = asyncHandler(async (req, res) => {
  const application = await findApplicationRaw(req.params.id);
  if (!application) {
    res.status(404);
    throw new Error('Application not found.');
  }
  const ownerId = application.business?.owner?._id || application.business?.owner || application.submittedBy;
  if (ownerId.toString() !== req.user._id.toString()) {
    res.status(403);
    throw new Error('You can only submit your own applications.');
  }
  if (![APPLICATION_STATUS.DRAFT, APPLICATION_STATUS.CORRECTION_REQUIRED].includes(application.status)) {
    res.status(409);
    throw new Error('This application cannot be submitted from its current status.');
  }

  const documents = application.documents || [];
  const missing = validateRequiredDocuments(application, documents);
  if (missing.length > 0) {
    res.status(400);
    throw new Error(`Upload the required documents before submitting: ${missing.join(', ')}.`);
  }
  const { missing: missingDetails, email: applicantEmail } = missingApplicationDetailFields(application);
  if (missingDetails.length > 0) {
    res.status(400);
    throw new Error(`Complete the required application details before submitting: ${missingDetails.join(', ')}.`);
  }
  if (!isValidEmail(applicantEmail)) {
    res.status(400);
    throw new Error('Enter a valid applicant email address before submitting.');
  }
  const missingApprovalFields = missingApprovalFormFields(application);
  if (missingApprovalFields.length > 0) {
    res.status(400);
    throw new Error(`Complete the required approval details before submitting: ${missingApprovalFields.join(', ')}.`);
  }
  if (!categoryMatchesApproval(application.business?.category, application.approval?.businessCategory)) {
    res.status(400);
    throw new Error('This approval is not available for the selected business category.');
  }

  const now = new Date();
  const wasCorrection = application.status === APPLICATION_STATUS.CORRECTION_REQUIRED;
  const setFields = {
    status: APPLICATION_STATUS.SUBMITTED,
    'correctionRequests.$[openRequest].status': 'resolved',
    'correctionRequests.$[openRequest].resolvedAt': now,
  };
  if (!application.submittedAt) setFields.submittedAt = now;

  // Atomic status-guarded update prevents concurrent duplicate submissions
  // from creating duplicate history entries, notifications, or audit logs.
  const updated = await Application.findOneAndUpdate(
    {
      _id: application._id,
      status: application.status,
    },
    {
      $set: setFields,
      $push: {
        statusHistory: {
          status: APPLICATION_STATUS.SUBMITTED,
          at: now,
          note: wasCorrection ? 'Corrected application resubmitted by the business owner.' : 'Application submitted by the business owner.',
          changedBy: req.user._id,
        },
        timeline: {
          label: wasCorrection ? 'Corrections submitted' : 'Application submitted',
          at: now,
          complete: true,
        },
      },
    },
    {
      returnDocument: 'after',
      arrayFilters: [{ 'openRequest.status': 'open' }],
    },
  );
  if (!updated) {
    res.status(409);
    throw new Error('This application cannot be submitted from its current status.');
  }

  const populated = await applicationPopulate(Application.findById(updated._id));
  await notifySubmission(populated, { _id: req.user._id });
  if (wasCorrection && populated.assignedOfficer) {
    await notifyAssignedOfficer(
      populated,
      'Corrected application resubmitted',
      `Application ${populated.applicationNumber} was resubmitted after corrections.`,
      'info',
    );
  } else {
    await notifyRoles(['admin'], {
      title: 'New application submitted',
      message: `${populated.approvalName} application ${populated.applicationNumber} was submitted by ${req.user.name}.`,
      type: 'info',
      relatedApplication: populated._id,
    });
  }

  await logAudit({
    performedBy: req.user._id,
    action: wasCorrection ? 'Application resubmitted after corrections' : 'Application submitted',
    targetType: 'Application',
    targetId: populated._id.toString(),
    details: `${populated.approvalName} (${populated.applicationNumber}) submitted.`,
  });

  res.json({ message: 'Application submitted successfully.', application: serializeApplication(populated, { includePrivate: false }) });
});

const deleteApplication = asyncHandler(async (req, res) => {
  const application = await findApplicationRaw(req.params.id);
  if (!application) {
    res.status(404);
    throw new Error('Application not found.');
  }
  const ownerId = application.business?.owner?._id || application.business?.owner || application.submittedBy;
  if (ownerId.toString() !== req.user._id.toString()) {
    res.status(403);
    throw new Error('You can only delete your own applications.');
  }
  if (application.status !== APPLICATION_STATUS.DRAFT) {
    res.status(409);
    throw new Error('Only draft applications can be deleted.');
  }

  await removeApplicationDocuments(application._id);
  await application.deleteOne();
  await logAudit({
    performedBy: req.user._id,
    action: 'Application draft deleted',
    targetType: 'Application',
    targetId: application._id.toString(),
    details: `Deleted draft application ${application.applicationNumber}.`,
  });

  res.json({ message: 'Draft application deleted.' });
});

const uploadApplicationDocuments = asyncHandler(async (req, res) => {
  const application = await findApplicationRaw(req.params.id);
  if (!application) {
    res.status(404);
    throw new Error('Application not found.');
  }
  if (!canAccessApplication(application, req.user)) {
    res.status(403);
    throw new Error('You can only upload documents to your own applications.');
  }
  if (!EDITABLE_STATUSES.includes(application.status)) {
    res.status(409);
    throw new Error('Documents can only be uploaded while the application is a draft or awaiting corrections.');
  }
  if (!req.files || req.files.length === 0) {
    res.status(400);
    throw new Error('Choose at least one file to upload.');
  }

  const slotId = clampString(req.body.slotId, 200);
  const slotLabel = clampString(req.body.slotLabel, 300);
  const documentType = clampString(req.body.documentType, 100) || 'Supporting Document';
  const notes = clampString(req.body.notes, 500);
  const businessId = application.business?._id || application.business;

  const created = [];
  try {
    for (const file of req.files) {
      const doc = await createApplicationDocument({
        file,
        application,
        businessId,
        uploadedBy: req.user._id,
        documentType,
        slotId,
        slotLabel,
        notes,
        source: 'application',
      });
      created.push(doc);
    }
  } catch (error) {
    if (created.length > 0) {
      const createdIds = created.map((doc) => doc._id);
      await Application.findByIdAndUpdate(application._id, {
        $pull: { documents: { $in: createdIds } },
      }).catch(() => {});
      await Promise.all(created.map((doc) => removeAllFilesForDocument(doc).catch(() => {})));
      await Document.deleteMany({ _id: { $in: createdIds } }).catch(() => {});
    }
    throw error;
  }
  req.uploadCommitted = true;

  const rawApp = await Application.findById(application._id);
  rawApp.timeline.push({
    label: application.status === APPLICATION_STATUS.CORRECTION_REQUIRED ? 'Corrected documents uploaded' : 'Documents uploaded',
    at: new Date(),
    complete: true,
  });
  await rawApp.save();

  await logAudit({
    performedBy: req.user._id,
    action: 'Application documents uploaded',
    targetType: 'Application',
    targetId: rawApp._id.toString(),
    details: `${created.length} document(s) uploaded to ${rawApp.applicationNumber}.`,
  });

  const populated = await applicationPopulate(Application.findById(rawApp._id));
  res.status(201).json({
    message: 'Documents uploaded successfully.',
    documents: created.map(serializeDocument),
    application: serializeApplication(populated, { includePrivate: false }),
  });
});

export {
  getApplications,
  getApplicationSummary,
  getApplication,
  createApplication,
  updateApplication,
  submitApplication,
  deleteApplication,
  uploadApplicationDocuments,
};
export default {
  getApplications,
  getApplicationSummary,
  getApplication,
  createApplication,
  updateApplication,
  submitApplication,
  deleteApplication,
  uploadApplicationDocuments,
};

export { APPLICATION_STATUS, APPLICATION_STATUSES, toApplicationSlug, APPLICATION_STATUS_LABELS };
