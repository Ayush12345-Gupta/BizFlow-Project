import mongoose from 'mongoose';
import ApprovalCatalogue from '../models/ApprovalCatalogue.js';
import Department from '../models/Department.js';
import Application from '../models/Application.js';
import ComplianceRecord from '../models/ComplianceRecord.js';
import Setting from '../models/Setting.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { serializeApproval } from '../utils/serialize.js';
import { DEFAULT_BUSINESS_CATEGORIES } from '../utils/statusMaps.js';
import { escapeRegex, clampString, queryString, toBoolean } from '../utils/validators.js';
import { logAudit } from '../services/auditService.js';

export async function getBusinessCategories() {
  const setting = await Setting.findOne({ key: 'businessCategories' });
  if (setting && Array.isArray(setting.value) && setting.value.length > 0) return setting.value;
  return DEFAULT_BUSINESS_CATEGORIES;
}

async function resolveDepartment(value) {
  if (!value) return null;
  if (mongoose.Types.ObjectId.isValid(value)) {
    const byId = await Department.findById(value);
    if (byId) return byId;
  }
  const name = clampString(value, 150);
  if (!name) return null;
  return Department.findOne({
    departmentName: new RegExp(`^${escapeRegex(name)}$`, 'i'),
  });
}

function normalizeStringArray(value) {
  if (Array.isArray(value)) return value.map((item) => clampString(item, 300)).filter(Boolean);
  if (typeof value === 'string') {
    return value.split(/\r?\n|,/).map((item) => clampString(item, 300)).filter(Boolean);
  }
  return [];
}

export async function normalizeKnownBusinessCategories(value) {
  const requested = normalizeStringArray(value);
  const allowed = await getBusinessCategories();
  const canonicalByLower = new Map(
    allowed
      .map((item) => String(item || '').trim())
      .filter(Boolean)
      .map((item) => [item.toLowerCase(), item]),
  );
  const categories = [];
  for (const category of requested) {
    const canonical = canonicalByLower.get(category.trim().toLowerCase());
    if (!canonical) {
      return { error: `Unknown business category: ${category}.` };
    }
    if (!categories.includes(canonical)) categories.push(canonical);
  }
  return { categories };
}

export const listApprovals = asyncHandler(async (req, res) => {
  const query = {};
  const status = queryString(req.query.status);
  const includeInactive = ['true', '1'].includes(queryString(req.query.includeInactive).toLowerCase());
  const canIncludeInactive = req.user.role === 'admin' && includeInactive;

  if (!canIncludeInactive) query.status = { $ne: 'inactive' };
  if (status && (status !== 'inactive' || req.user.role === 'admin')) {
    query.status = status;
  }

  const category = queryString(req.query.category);
  if (category && category !== 'all') {
    query.businessCategory = category;
  }
  const department = queryString(req.query.department);
  if (department && department !== 'all') {
    query.department = department;
  }
  const search = queryString(req.query.search);
  if (search) {
    const regex = new RegExp(escapeRegex(search), 'i');
    query.$or = [
      { approvalName: regex },
      { shortDescription: regex },
      { description: regex },
      { eligibility: regex },
    ];
  }

  const approvals = await ApprovalCatalogue.find(query)
    .populate('department', 'departmentName')
    .sort({ createdAt: 1 });
  res.json({ approvals: approvals.map(serializeApproval) });
});

export const listAllApprovalsForAdmin = asyncHandler(async (req, res) => {
  const approvals = await ApprovalCatalogue.find({})
    .populate('department', 'departmentName')
    .sort({ createdAt: -1 });
  res.json({ approvals: approvals.map(serializeApproval) });
});

export const getApprovalById = asyncHandler(async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    res.status(400);
    throw new Error('Invalid approval id.');
  }
  const approval = await ApprovalCatalogue.findById(req.params.id).populate('department', 'departmentName');
  if (!approval) {
    res.status(404);
    throw new Error('Approval entry not found.');
  }
  if (approval.status === 'inactive' && req.user.role !== 'admin') {
    let allowedForRenewal = false;
    const complianceRecordId = queryString(req.query.complianceRecordId, 80);
    if (
      req.user.role === 'business'
      && complianceRecordId
      && mongoose.Types.ObjectId.isValid(complianceRecordId)
    ) {
      const record = await ComplianceRecord.findById(complianceRecordId)
        .populate('business', 'owner')
        .select('business approval');
      const ownerId = record?.business?.owner?._id || record?.business?.owner;
      if (
        record
        && record.approval
        && record.approval.toString() === approval._id.toString()
        && ownerId
        && ownerId.toString() === req.user._id.toString()
      ) {
        allowedForRenewal = true;
      }
    }
    if (!allowedForRenewal) {
      res.status(404);
      throw new Error('Approval entry not found.');
    }
  }
  res.json({ approval: serializeApproval(approval) });
});

export const createApproval = asyncHandler(async (req, res) => {
  const approvalName = clampString(req.body.approvalName || req.body.name, 180);
  const department = await resolveDepartment(req.body.department || req.body.departmentId);
  const categoryResult = await normalizeKnownBusinessCategories(req.body.businessCategory || req.body.categories);
  const businessCategory = categoryResult.categories || [];
  const requiredDocuments = normalizeStringArray(req.body.requiredDocuments);

  if (!approvalName) {
    res.status(400);
    throw new Error('Approval name is required.');
  }
  if (!department) {
    res.status(400);
    throw new Error('Select an existing department for this approval.');
  }
  if (categoryResult.error) {
    res.status(400);
    throw new Error(categoryResult.error);
  }
  if (businessCategory.length === 0) {
    res.status(400);
    throw new Error('At least one business category is required.');
  }
  if (requiredDocuments.length === 0) {
    res.status(400);
    throw new Error('At least one required document is required.');
  }

  const existing = await ApprovalCatalogue.findOne({ approvalName: new RegExp(`^${escapeRegex(approvalName)}$`, 'i') });
  if (existing) {
    res.status(400);
    throw new Error('An approval with this name already exists.');
  }

  const status = ['potential', 'verify', 'information', 'inactive'].includes(req.body.status)
    ? req.body.status
    : 'potential';

  const approval = await ApprovalCatalogue.create({
    approvalName,
    description: clampString(req.body.description, 1500),
    shortDescription: clampString(req.body.shortDescription, 300),
    eligibility: clampString(req.body.eligibility, 1200),
    businessCategory,
    department: department._id,
    requiredDocuments,
    estimatedProcessingDays: Math.max(0, Number(req.body.estimatedProcessingDays) || 0),
    renewalInformation: clampString(req.body.renewalInformation, 500),
    status,
    isDemoData: req.body.isDemoData !== undefined ? toBoolean(req.body.isDemoData, false) : false,
  });
  await approval.populate('department', 'departmentName');

  await logAudit({
    performedBy: req.user._id,
    action: 'Approval catalogue entry created',
    targetType: 'ApprovalCatalogue',
    targetId: approval._id.toString(),
    details: `Created approval "${approval.approvalName}".`,
  });

  res.status(201).json({ message: 'Approval entry created.', approval: serializeApproval(approval) });
});

export const updateApproval = asyncHandler(async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    res.status(400);
    throw new Error('Invalid approval id.');
  }
  const approval = await ApprovalCatalogue.findById(req.params.id);
  if (!approval) {
    res.status(404);
    throw new Error('Approval entry not found.');
  }

  const approvalName = req.body.approvalName !== undefined || req.body.name !== undefined
    ? clampString(req.body.approvalName || req.body.name, 180)
    : approval.approvalName;
  if (!approvalName) {
    res.status(400);
    throw new Error('Approval name is required.');
  }

  const duplicate = await ApprovalCatalogue.findOne({
    _id: { $ne: approval._id },
    approvalName: new RegExp(`^${escapeRegex(approvalName)}$`, 'i'),
  });
  if (duplicate) {
    res.status(400);
    throw new Error('An approval with this name already exists.');
  }

  if (req.body.department !== undefined || req.body.departmentId !== undefined) {
    const department = await resolveDepartment(req.body.departmentId || req.body.department);
    if (!department) {
      res.status(400);
      throw new Error('Select an existing department for this approval.');
    }
    approval.department = department._id;
  }

  if (req.body.businessCategory !== undefined || req.body.categories !== undefined) {
    const categoryResult = await normalizeKnownBusinessCategories(req.body.businessCategory ?? req.body.categories);
    if (categoryResult.error) {
      res.status(400);
      throw new Error(categoryResult.error);
    }
    const categories = categoryResult.categories || [];
    if (categories.length === 0) {
      res.status(400);
      throw new Error('At least one business category is required.');
    }
    approval.businessCategory = categories;
  }
  if (req.body.requiredDocuments !== undefined) {
    const docs = normalizeStringArray(req.body.requiredDocuments);
    if (docs.length === 0) {
      res.status(400);
      throw new Error('At least one required document is required.');
    }
    approval.requiredDocuments = docs;
  }
  if (req.body.status !== undefined) {
    if (!['potential', 'verify', 'information', 'inactive'].includes(req.body.status)) {
      res.status(400);
      throw new Error('Invalid approval status.');
    }
    approval.status = req.body.status;
  }

  approval.approvalName = approvalName;
  if (req.body.description !== undefined) approval.description = clampString(req.body.description, 1500);
  if (req.body.shortDescription !== undefined) approval.shortDescription = clampString(req.body.shortDescription, 300);
  if (req.body.eligibility !== undefined) approval.eligibility = clampString(req.body.eligibility, 1200);
  if (req.body.estimatedProcessingDays !== undefined) {
    approval.estimatedProcessingDays = Math.max(0, Number(req.body.estimatedProcessingDays) || 0);
  }
  if (req.body.renewalInformation !== undefined) {
    approval.renewalInformation = clampString(req.body.renewalInformation, 500);
  }
  if (req.body.isDemoData !== undefined) approval.isDemoData = toBoolean(req.body.isDemoData, approval.isDemoData);

  await approval.save();
  await approval.populate('department', 'departmentName');

  await logAudit({
    performedBy: req.user._id,
    action: 'Approval catalogue entry updated',
    targetType: 'ApprovalCatalogue',
    targetId: approval._id.toString(),
    details: `Updated approval "${approval.approvalName}".`,
  });

  res.json({ message: 'Approval entry updated.', approval: serializeApproval(approval) });
});

export const deleteApproval = asyncHandler(async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    res.status(400);
    throw new Error('Invalid approval id.');
  }
  const approval = await ApprovalCatalogue.findById(req.params.id);
  if (!approval) {
    res.status(404);
    throw new Error('Approval entry not found.');
  }

  const linkedApplications = await Application.countDocuments({ approval: approval._id });
  if (linkedApplications > 0) {
    // Deactivate instead of destroying records referenced by applications.
    approval.status = 'inactive';
    await approval.save();
    await logAudit({
      performedBy: req.user._id,
      action: 'Approval catalogue entry deactivated',
      targetType: 'ApprovalCatalogue',
      targetId: approval._id.toString(),
      details: `Deactivated approval "${approval.approvalName}" (linked to ${linkedApplications} application(s)).`,
    });
    return res.json({ message: 'Approval entry deactivated (linked applications exist).', deactivated: true });
  }

  await approval.deleteOne();
  await logAudit({
    performedBy: req.user._id,
    action: 'Approval catalogue entry deleted',
    targetType: 'ApprovalCatalogue',
    targetId: approval._id.toString(),
    details: `Deleted approval "${approval.approvalName}".`,
  });
  return res.json({ message: 'Approval entry deleted.' });
});
