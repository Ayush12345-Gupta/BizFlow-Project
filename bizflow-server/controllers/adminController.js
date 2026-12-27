import crypto from 'node:crypto';
import mongoose from 'mongoose';
import User from '../models/User.js';
import Department from '../models/Department.js';
import ApprovalCatalogue from '../models/ApprovalCatalogue.js';
import Application from '../models/Application.js';
import Business from '../models/Business.js';
import Setting from '../models/Setting.js';
import Notification from '../models/Notification.js';
import AuditLog from '../models/AuditLog.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import {
  serializeUser,
  serializeDepartment,
  serializeApplication,
  serializeAuditLog,
} from '../utils/serialize.js';
import { DEFAULT_ADMIN_SETTINGS, APPLICATION_STATUS, toApplicationCanonical } from '../utils/statusMaps.js';
import { isValidEmail, escapeRegex, parsePagination, parseDateRangeQuery, clampString, toBoolean, queryString } from '../utils/validators.js';
import { applicationPopulate, applicationLookupQuery, notifyAssignedOfficer, notifyBusiness } from '../services/applicationService.js';
import { querySerializedApplications } from './applicationController.js';
import { getBusinessCategories } from './approvalController.js';
import { logAudit } from '../services/auditService.js';

function validatePhone(phone) {
  if (!phone) return true;
  const digits = String(phone).replace(/\D/g, '');
  return digits.length >= 7 && digits.length <= 15;
}

async function resolveDepartment(value) {
  if (!value) return null;
  if (mongoose.Types.ObjectId.isValid(value)) {
    const byId = await Department.findById(value);
    if (byId) return byId;
  }
  const name = clampString(value, 150);
  if (!name) return null;
  return Department.findOne({ departmentName: new RegExp(`^${escapeRegex(name)}$`, 'i') });
}

async function resolveActiveDepartment(value) {
  const department = await resolveDepartment(value);
  if (!department || department.status === 'inactive') return null;
  return department;
}

async function assertActiveOfficerDepartment(user, res) {
  if (user.role !== 'officer' || user.accountStatus !== 'active') return;
  const department = user.department
    ? await resolveActiveDepartment(user.department.toString())
    : null;
  if (!department) {
    res.status(400);
    throw new Error('Select a valid active department before activating or updating an officer account.');
  }
}

async function getSetting(key, fallback) {
  const setting = await Setting.findOne({ key });
  if (!setting || setting.value === null || setting.value === undefined) return fallback;
  return setting.value;
}

async function setSetting(key, value) {
  const setting = await Setting.findOneAndUpdate(
    { key },
    { $set: { value } },
    { returnDocument: 'after', upsert: true, setDefaultsOnInsert: true },
  );
  return setting.value;
}

async function renameWorkflowDepartmentReferences({ departmentId, oldName, newName }) {
  const oldKey = String(oldName || '').trim().toLowerCase();
  const newTrimmed = String(newName || '').trim();
  if (!oldKey || !newTrimmed) return;
  const workflows = await getSetting('workflows', []);
  if (!Array.isArray(workflows) || workflows.length === 0) return;
  let changed = false;
  const next = workflows.map((workflow) => {
    if (!Array.isArray(workflow?.stages)) return workflow;
    const stages = workflow.stages.map((stage) => {
      const stageDepartment = String(stage?.department || '').trim();
      if (!stageDepartment) return stage;
      if (stageDepartment.toLowerCase() !== oldKey && stageDepartment !== String(departmentId)) return stage;
      changed = true;
      return { ...stage, department: newTrimmed };
    });
    return changed ? { ...workflow, stages } : workflow;
  });
  if (changed) await setSetting('workflows', next);
}

function shapeAnnouncement(notification) {
  return {
    id: notification._id.toString(),
    title: notification.title,
    message: notification.message,
    audience: notification.audience || 'Everyone',
    active: notification.active !== false,
    type: notification.type || 'announcement',
    createdAt: notification.createdAt,
    isDemo: false,
  };
}

// -------------------- Users --------------------

const getUsers = asyncHandler(async (req, res) => {
  const query = {};
  const roleFilter = queryString(req.query.role, 40);
  const statusFilter = queryString(req.query.status, 40);
  const search = queryString(req.query.search);
  const departmentFilter = queryString(req.query.department, 150);

  if (roleFilter && roleFilter !== 'all') {
    if (!['business', 'officer', 'admin'].includes(roleFilter)) {
      res.status(400);
      throw new Error('Select a valid role filter.');
    }
    query.role = roleFilter;
  }
  if (statusFilter && statusFilter !== 'all') {
    if (!['active', 'inactive'].includes(statusFilter)) {
      res.status(400);
      throw new Error('Select a valid account status filter.');
    }
    query.accountStatus = statusFilter;
  }
  if (search) {
    const regex = new RegExp(escapeRegex(search), 'i');
    query.$or = [{ name: regex }, { email: regex }, { phone: regex }];
  }
  if (departmentFilter && departmentFilter !== 'all') {
    const department = await resolveDepartment(departmentFilter);
    if (department) query.department = department._id;
    else query.department = null;
  }

  const users = await User.find(query)
    .select('-avatarDataUrl')
    .populate('department', 'departmentName')
    .sort({ createdAt: -1 });

  res.json({ users: users.map(serializeUser), total: users.length });
});

const createUser = asyncHandler(async (req, res) => {
  const name = clampString(req.body.name, 100);
  const email = clampString(req.body.email, 254).toLowerCase();
  const phone = clampString(req.body.phone, 25);
  const designation = clampString(req.body.designation, 100);
  const password = typeof req.body.password === 'string' ? req.body.password : '';
  const role = req.body.role || 'officer';

  if (!['officer', 'business'].includes(role)) {
    res.status(400);
    throw new Error('Only officer and business accounts can be created through this endpoint.');
  }
  if (!name || name.length < 2) {
    res.status(400);
    throw new Error('Enter a valid full name.');
  }
  if (!isValidEmail(email)) {
    res.status(400);
    throw new Error('Enter a valid email address.');
  }
  if (!password) {
    res.status(400);
    throw new Error('Password is required.');
  }
  if (!validatePhone(phone)) {
    res.status(400);
    throw new Error('Enter a valid phone number.');
  }
  if (await User.findOne({ email })) {
    res.status(400);
    throw new Error('A user with this email address already exists.');
  }

  if (role === 'business' && req.body.department) {
    res.status(400);
    throw new Error('Department can only be assigned to officer or admin accounts.');
  }

  let department = null;
  if (req.body.department) {
    department = await resolveActiveDepartment(req.body.department);
    if (!department) {
      res.status(400);
      throw new Error('Selected department is not available.');
    }
  }
  if (role === 'officer' && !department) {
    res.status(400);
    throw new Error('Select a department for the officer account.');
  }

  const user = await User.create({
    name,
    email,
    phone,
    designation,
    password,
    role,
    department: department?._id || null,
    accountStatus: 'active',
  });

  if (department && role === 'officer') {
    await Department.findByIdAndUpdate(department._id, {
      $addToSet: { assignedOfficers: user._id },
    });
  }

  await user.populate('department', 'departmentName');
  await logAudit({
    performedBy: req.user._id,
    action: `${role === 'officer' ? 'Officer' : 'Business user'} account created`,
    targetType: 'User',
    targetId: user._id.toString(),
    details: `Created ${role} account for ${name} (${email}).`,
  });
  res.status(201).json({ message: 'User account created.', user: serializeUser(user) });
});

const updateUser = asyncHandler(async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    res.status(400);
    throw new Error('Invalid user id.');
  }
  const target = await User.findById(req.params.id).select('+password');
  if (!target) {
    res.status(404);
    throw new Error('User not found.');
  }

  const isSelf = target._id.toString() === req.user._id.toString();
  const nextStatus = req.body.accountStatus !== undefined ? req.body.accountStatus : req.body.status;
  const nextRole = req.body.role;
  const previousRole = target.role;
  const previousDepartment = target.department ? target.department.toString() : null;

  if (target.role === 'admin' && !isSelf && (
    req.body.email !== undefined
    || (req.body.password !== undefined && req.body.password !== '')
  )) {
    res.status(403);
    throw new Error("You cannot change another administrator's email or password.");
  }

  if (nextRole !== undefined && nextRole !== target.role) {
    if (isSelf) {
      res.status(400);
      throw new Error('You cannot change your own role.');
    }
    if (target.role === 'admin' || nextRole === 'admin') {
      res.status(400);
      throw new Error('Administrator roles cannot be changed through this endpoint.');
    }
    if (!['business', 'officer'].includes(nextRole)) {
      res.status(400);
      throw new Error('Select a valid role.');
    }
    target.role = nextRole;
  }

  if (nextStatus !== undefined) {
    if (!['active', 'inactive'].includes(nextStatus)) {
      res.status(400);
      throw new Error('Invalid account status.');
    }
    if (nextStatus === 'inactive') {
      const deactivatingAdmin = target.role === 'admin';
      if (deactivatingAdmin && target.accountStatus === 'active') {
        const remainingActiveAdmins = await User.countDocuments({
          _id: { $ne: target._id },
          role: 'admin',
          accountStatus: 'active',
        });
        if (remainingActiveAdmins === 0) {
          res.status(400);
          throw new Error('The last active administrator account cannot be deactivated.');
        }
      }
      if (isSelf) {
        res.status(400);
        throw new Error('You cannot deactivate your own account.');
      }
      if (deactivatingAdmin) {
        res.status(400);
        throw new Error('Administrator accounts cannot be deactivated.');
      }
    }
    target.accountStatus = nextStatus;
  }

  if (req.body.name !== undefined) {
    const name = clampString(req.body.name, 100);
    if (!name || name.length < 2) {
      res.status(400);
      throw new Error('Enter a valid full name.');
    }
    target.name = name;
  }
  if (req.body.email !== undefined) {
    const email = clampString(req.body.email, 254).toLowerCase();
    if (!isValidEmail(email)) {
      res.status(400);
      throw new Error('Enter a valid email address.');
    }
    const duplicate = await User.findOne({ email, _id: { $ne: target._id } });
    if (duplicate) {
      res.status(400);
      throw new Error('A user with this email address already exists.');
    }
    target.email = email;
  }
  if (req.body.phone !== undefined) {
    const phone = clampString(req.body.phone, 25);
    if (!validatePhone(phone)) {
      res.status(400);
      throw new Error('Enter a valid phone number.');
    }
    target.phone = phone;
  }
  if (req.body.designation !== undefined) target.designation = clampString(req.body.designation, 100);

  if (req.body.password !== undefined && req.body.password !== '') {
    if (typeof req.body.password !== 'string' || req.body.password.length === 0) {
      res.status(400);
      throw new Error('Password is required.');
    }
    target.password = req.body.password;
    target.tokenVersion = (target.tokenVersion || 0) + 1;
  }

  const roleChanged = target.role !== previousRole;
  const movingToBusiness = roleChanged && target.role === 'business';
  const promotingToOfficer = roleChanged && target.role === 'officer';

  if (target.role === 'business' && req.body.department !== undefined && req.body.department !== null && req.body.department !== '') {
    res.status(400);
    throw new Error('Department can only be assigned to officer or admin accounts.');
  }

  let requestedDepartment = null;
  if (req.body.department !== undefined && req.body.department) {
    requestedDepartment = await resolveActiveDepartment(req.body.department);
    if (!requestedDepartment) {
      res.status(400);
      throw new Error('Selected department is not available.');
    }
  }

  if (movingToBusiness) {
    target.department = null;
  } else if (promotingToOfficer) {
    let department = requestedDepartment;
    if (!department && target.department) {
      department = await resolveActiveDepartment(target.department.toString());
    }
    if (!department) {
      res.status(400);
      throw new Error('Select a department for the officer account.');
    }
    target.department = department._id;
  } else if (req.body.department !== undefined) {
    target.department = requestedDepartment?._id || null;
  }

  await assertActiveOfficerDepartment(target, res);

  const nextDepartment = target.department ? target.department.toString() : null;
  await target.save();

  if (previousDepartment && previousDepartment !== nextDepartment) {
    await Department.findByIdAndUpdate(previousDepartment, { $pull: { assignedOfficers: target._id } });
  }
  if (target.role === 'officer' && nextDepartment) {
    await Department.findByIdAndUpdate(nextDepartment, { $addToSet: { assignedOfficers: target._id } });
  }

  await target.populate('department', 'departmentName');

  await logAudit({
    performedBy: req.user._id,
    action: 'User account updated',
    targetType: 'User',
    targetId: target._id.toString(),
    details: `Updated account for ${target.name} (${target.email}).`,
  });

  res.json({ message: 'User updated successfully.', user: serializeUser(target) });
});

const updateUserStatus = asyncHandler(async (req, res, next) => {
  req.body.accountStatus = req.body.accountStatus || req.body.status;
  return updateUser(req, res, next);
});

// -------------------- Departments --------------------

const getDepartments = asyncHandler(async (req, res) => {
  const query = {};
  const search = queryString(req.query.search);
  if (search) {
    const regex = new RegExp(escapeRegex(search), 'i');
    query.$or = [{ departmentName: regex }, { description: regex }];
  }
  const [departments, approvalCounts, applicationCounts, usersWithDepartment, workflows] = await Promise.all([
    Department.find(query)
      .populate('assignedOfficers', 'name email role')
      .sort({ createdAt: 1 }),
    ApprovalCatalogue.aggregate([
      { $match: { department: { $ne: null } } },
      { $group: { _id: '$department', count: { $sum: 1 } } },
    ]),
    Application.aggregate([
      { $match: { department: { $ne: null } } },
      { $group: { _id: '$department', count: { $sum: 1 } } },
    ]),
    User.find({ department: { $ne: null } }).select('_id department'),
    getSetting('workflows', []),
  ]);

  const approvalCountMap = new Map(approvalCounts.map((row) => [row._id.toString(), row.count]));
  const applicationCountMap = new Map(applicationCounts.map((row) => [row._id.toString(), row.count]));
  const officersByDepartment = new Map();
  for (const user of usersWithDepartment) {
    const key = user.department.toString();
    if (!officersByDepartment.has(key)) officersByDepartment.set(key, new Set());
    officersByDepartment.get(key).add(user._id.toString());
  }
  const serializedDepartments = departments.map((department) => {
    const departmentId = department._id.toString();
    const officers = new Set(officersByDepartment.get(departmentId) || []);
    for (const officer of department.assignedOfficers || []) {
      const officerId = officer && typeof officer === 'object' && officer._id
        ? officer._id.toString()
        : officer?.toString?.();
      if (officerId) officers.add(officerId);
    }
    const departmentNameKey = String(department.departmentName || '').trim().toLowerCase();
    let workflowStages = 0;
    for (const workflow of Array.isArray(workflows) ? workflows : []) {
      for (const stage of Array.isArray(workflow?.stages) ? workflow.stages : []) {
        const stageDepartment = String(stage?.department ?? stage?.departmentId ?? '').trim().toLowerCase();
        if (stageDepartment && (stageDepartment === departmentNameKey || stageDepartment === departmentId)) {
          workflowStages += 1;
        }
      }
    }
    return {
      ...serializeDepartment(department),
      dependencyCounts: {
        approvals: approvalCountMap.get(departmentId) || 0,
        applications: applicationCountMap.get(departmentId) || 0,
        officers: officers.size,
        workflows: workflowStages,
      },
    };
  });
  res.json({ departments: serializedDepartments });
});

const createDepartment = asyncHandler(async (req, res) => {
  const departmentName = clampString(req.body.departmentName || req.body.name, 150);
  const description = clampString(req.body.description, 500);
  if (!departmentName || departmentName.length < 2) {
    res.status(400);
    throw new Error('Enter a department name.');
  }
  const existing = await Department.findOne({
    departmentName: new RegExp(`^${escapeRegex(departmentName)}$`, 'i'),
  });
  if (existing) {
    res.status(400);
    throw new Error('A department with this name already exists.');
  }

  let officerIds = [];
  if (Array.isArray(req.body.officerIds)) {
    const officers = await User.find({
      _id: { $in: req.body.officerIds },
      role: 'officer',
      accountStatus: 'active',
    }).select('_id');
    officerIds = officers.map((officer) => officer._id);
  }

  const department = await Department.create({
    departmentName,
    description,
    assignedOfficers: officerIds,
    status: ['active', 'inactive'].includes(req.body.status) ? req.body.status : 'active',
  });

  if (officerIds.length > 0) {
    await User.updateMany({ _id: { $in: officerIds } }, { $set: { department: department._id } });
    await Department.updateMany(
      { _id: { $ne: department._id }, assignedOfficers: { $in: officerIds } },
      { $pull: { assignedOfficers: { $in: officerIds } } },
    );
  }

  await department.populate('assignedOfficers', 'name email role');
  await logAudit({
    performedBy: req.user._id,
    action: 'Department created',
    targetType: 'Department',
    targetId: department._id.toString(),
    details: `Created department "${department.departmentName}".`,
  });

  res.status(201).json({ message: 'Department created.', department: serializeDepartment(department) });
});

const updateDepartment = asyncHandler(async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    res.status(400);
    throw new Error('Invalid department id.');
  }
  const department = await Department.findById(req.params.id);
  if (!department) {
    res.status(404);
    throw new Error('Department not found.');
  }
  const previousDepartmentName = department.departmentName;

  if (req.body.departmentName !== undefined || req.body.name !== undefined) {
    const departmentName = clampString(req.body.departmentName || req.body.name, 150);
    if (!departmentName || departmentName.length < 2) {
      res.status(400);
      throw new Error('Enter a department name.');
    }
    const duplicate = await Department.findOne({
      _id: { $ne: department._id },
      departmentName: new RegExp(`^${escapeRegex(departmentName)}$`, 'i'),
    });
    if (duplicate) {
      res.status(400);
      throw new Error('A department with this name already exists.');
    }
    department.departmentName = departmentName;
  }
  if (req.body.description !== undefined) department.description = clampString(req.body.description, 500);
  if (req.body.status !== undefined) {
    if (!['active', 'inactive'].includes(req.body.status)) {
      res.status(400);
      throw new Error('Invalid department status.');
    }
    department.status = req.body.status;
  }

  if (Array.isArray(req.body.officerIds)) {
    const officers = await User.find({
      _id: { $in: req.body.officerIds },
      role: 'officer',
      accountStatus: 'active',
    }).select('_id');
    const newIds = officers.map((officer) => officer._id.toString());
    const previousIds = (department.assignedOfficers || []).map((id) => id.toString());
    const removed = previousIds.filter((id) => !newIds.includes(id));

    if (removed.length > 0) {
      const activeRemoved = await User.find({
        _id: { $in: removed },
        role: 'officer',
        accountStatus: 'active',
      }).select('name');
      if (activeRemoved.length > 0) {
        res.status(400);
        throw new Error(`Deactivate or reassign active officers before removing them from this department: ${activeRemoved.map((officer) => officer.name).join(', ')}.`);
      }
    }

    department.assignedOfficers = officers.map((officer) => officer._id);

    if (newIds.length > 0) {
      await User.updateMany({ _id: { $in: newIds } }, { $set: { department: department._id } });
      await Department.updateMany(
        { _id: { $ne: department._id }, assignedOfficers: { $in: department.assignedOfficers } },
        { $pull: { assignedOfficers: { $in: department.assignedOfficers } } },
      );
    }
    if (removed.length > 0) {
      await User.updateMany(
        { _id: { $in: removed }, department: department._id },
        { $set: { department: null } },
      );
    }
  }

  await department.save();
  if (previousDepartmentName.trim().toLowerCase() !== department.departmentName.trim().toLowerCase()) {
    await renameWorkflowDepartmentReferences({
      departmentId: department._id.toString(),
      oldName: previousDepartmentName,
      newName: department.departmentName,
    });
  }
  await department.populate('assignedOfficers', 'name email role');
  await logAudit({
    performedBy: req.user._id,
    action: 'Department updated',
    targetType: 'Department',
    targetId: department._id.toString(),
    details: `Updated department "${department.departmentName}".`,
  });

  res.json({ message: 'Department updated.', department: serializeDepartment(department) });
});

const deleteDepartment = asyncHandler(async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    res.status(400);
    throw new Error('Invalid department id.');
  }
  const department = await Department.findById(req.params.id);
  if (!department) {
    res.status(404);
    throw new Error('Department not found.');
  }

  const [approvalCount, applicationCount, userCount, activeOfficerCount, workflows] = await Promise.all([
    ApprovalCatalogue.countDocuments({ department: department._id }),
    Application.countDocuments({ department: department._id }),
    User.countDocuments({ department: department._id }),
    User.countDocuments({ department: department._id, role: 'officer', accountStatus: 'active' }),
    getSetting('workflows', []),
  ]);
  const assignedOfficerCount = (department.assignedOfficers || []).length;
  if (activeOfficerCount > 0) {
    res.status(409);
    throw new Error('This department has active officers assigned and cannot be deleted. Reassign or deactivate them first.');
  }
  const normalizedDepartmentName = department.departmentName.trim().toLowerCase();
  const departmentId = department._id.toString();
  const workflowReference = (Array.isArray(workflows) ? workflows : []).some((workflow) => (
    Array.isArray(workflow?.stages)
    && workflow.stages.some((stage) => {
      const stageDepartment = String(stage?.department || '').trim().toLowerCase();
      return Boolean(stageDepartment)
        && (stageDepartment === normalizedDepartmentName || stageDepartment === departmentId);
    })
  ));
  if (
    approvalCount > 0
    || applicationCount > 0
    || userCount > 0
    || assignedOfficerCount > 0
    || workflowReference
  ) {
    res.status(409);
    throw new Error('This department is in use by approvals, applications, assigned officers, or workflows and cannot be deleted.');
  }

  await department.deleteOne();
  await logAudit({
    performedBy: req.user._id,
    action: 'Department deleted',
    targetType: 'Department',
    targetId: department._id.toString(),
    details: `Deleted department "${department.departmentName}".`,
  });
  res.json({ message: 'Department deleted.' });
});

// -------------------- Categories & Workflows & Settings --------------------

const getCategories = asyncHandler(async (req, res) => {
  const categories = await getBusinessCategories();
  res.json({ categories });
});

const addCategory = asyncHandler(async (req, res) => {
  const category = clampString(req.body.name || req.body.category, 80);
  if (!category) {
    res.status(400);
    throw new Error('Enter a category name.');
  }
  const categories = await getBusinessCategories();
  if (categories.some((item) => item.toLowerCase() === category.toLowerCase())) {
    res.status(400);
    throw new Error('That category already exists.');
  }
  const next = [...categories, category];
  await setSetting('businessCategories', next);
  await logAudit({
    performedBy: req.user._id,
    action: 'Business category created',
    targetType: 'Setting',
    targetId: 'businessCategories',
    details: `Added business category "${category}".`,
  });
  res.status(201).json({ message: 'Category added.', categories: next });
});

const deleteCategory = asyncHandler(async (req, res) => {
  const category = clampString(req.params.category, 80);
  const categories = await getBusinessCategories();
  if (!categories.some((item) => item.toLowerCase() === category.toLowerCase())) {
    res.status(404);
    throw new Error('Category not found.');
  }
  const workflows = await getSetting('workflows', []);
  const referencedByWorkflow = (Array.isArray(workflows) ? workflows : []).some((workflow) => (
    String(workflow?.category || '').trim().toLowerCase() === category.toLowerCase()
  ));
  const [businessCount, approvalCount] = await Promise.all([
    Business.countDocuments({ category: new RegExp(`^${escapeRegex(category)}$`, 'i') }),
    ApprovalCatalogue.countDocuments({ businessCategory: new RegExp(`^${escapeRegex(category)}$`, 'i') }),
  ]);
  if (businessCount > 0 || approvalCount > 0 || referencedByWorkflow) {
    res.status(409);
    throw new Error('This category is in use by a business, approval, or workflow and cannot be deleted.');
  }
  const next = categories.filter((item) => item.toLowerCase() !== category.toLowerCase());
  await setSetting('businessCategories', next);
  await logAudit({
    performedBy: req.user._id,
    action: 'Business category deleted',
    targetType: 'Setting',
    targetId: 'businessCategories',
    details: `Deleted business category "${category}".`,
  });
  res.json({ message: 'Category deleted.', categories: next });
});

const getWorkflows = asyncHandler(async (req, res) => {
  const workflows = await getSetting('workflows', []);
  res.json({ workflows: Array.isArray(workflows) ? workflows : [] });
});

async function validateWorkflowPayload(body) {
  const name = clampString(body.name, 120);
  if (!name || name.length < 2) return { error: 'Enter a workflow name.' };
  const stages = Array.isArray(body.stages) ? body.stages : [];
  if (stages.length === 0) return { error: 'Add at least one review stage.' };

  const requestedCategory = clampString(body.category, 100) || 'All categories';
  let category = 'All categories';
  if (requestedCategory.toLowerCase() !== 'all categories') {
    const allowedCategories = await getBusinessCategories();
    const matched = (Array.isArray(allowedCategories) ? allowedCategories : []).find(
      (item) => String(item || '').trim().toLowerCase() === requestedCategory.toLowerCase(),
    );
    if (!matched) return { error: `Unknown business category: ${requestedCategory}.` };
    category = String(matched).trim();
  }

  const normalizedStages = [];
  const seenNames = new Set();
  const seenIds = new Set();
  for (const stage of stages) {
    const stageName = clampString(stage?.name, 100);
    const departmentValue = clampString(stage?.department, 150);
    if (!stageName || !departmentValue) return { error: 'Every stage needs a name and department.' };

    const nameKey = stageName.toLowerCase();
    if (seenNames.has(nameKey)) return { error: `Duplicate stage name: ${stageName}.` };
    seenNames.add(nameKey);

    let department = null;
    if (mongoose.Types.ObjectId.isValid(departmentValue)) {
      department = await Department.findById(departmentValue);
    }
    if (!department) {
      department = await Department.findOne({
        departmentName: new RegExp(`^${escapeRegex(departmentValue)}$`, 'i'),
      });
    }
    if (!department) return { error: `Department does not exist: ${departmentValue}.` };
    if (department.status === 'inactive') {
      return { error: `Department is inactive and cannot be used in a workflow stage: ${departmentValue}.` };
    }

    const stageId = clampString(stage?.id, 80) || `stage-${crypto.randomUUID()}`;
    if (seenIds.has(stageId)) return { error: 'Every stage must have a unique id.' };
    seenIds.add(stageId);

    let officerId = '';
    const requestedOfficerId = clampString(stage?.officerId, 80);
    if (requestedOfficerId) {
      if (!mongoose.Types.ObjectId.isValid(requestedOfficerId)) {
        return { error: `Selected officer is not valid for stage "${stageName}".` };
      }
      const officer = await User.findById(requestedOfficerId).select('role accountStatus department');
      if (!officer || officer.role !== 'officer') {
        return { error: `Selected officer is not available for stage "${stageName}".` };
      }
      if (officer.accountStatus !== 'active') {
        return { error: `Selected officer must be active for stage "${stageName}".` };
      }
      if (!officer.department || officer.department.toString() !== department._id.toString()) {
        return { error: `Selected officer must belong to the department for stage "${stageName}".` };
      }
      officerId = officer._id.toString();
    }

    normalizedStages.push({
      id: stageId,
      name: stageName,
      department: department.departmentName,
      officerId,
    });
  }
  return {
    workflow: {
      name,
      category,
      active: toBoolean(body.active, true),
      stages: normalizedStages,
    },
  };
}

const createWorkflow = asyncHandler(async (req, res) => {
  const { workflow, error } = await validateWorkflowPayload(req.body);
  if (error) {
    res.status(400);
    throw new Error(error);
  }
  const workflows = (await getSetting('workflows', [])) || [];
  if (workflows.some((item) => item.name.toLowerCase() === workflow.name.toLowerCase())) {
    res.status(400);
    throw new Error('A workflow with this name already exists.');
  }
  const created = { ...workflow, id: `workflow-${crypto.randomUUID()}`, isDemo: false, createdAt: new Date().toISOString() };
  const next = [created, ...workflows];
  await setSetting('workflows', next);
  await logAudit({
    performedBy: req.user._id,
    action: 'Workflow created',
    targetType: 'Workflow',
    targetId: created.id,
    details: `Created workflow "${created.name}".`,
  });
  res.status(201).json({ message: 'Workflow created.', workflow: created });
});

const updateWorkflow = asyncHandler(async (req, res) => {
  const { workflow, error } = await validateWorkflowPayload(req.body);
  if (error) {
    res.status(400);
    throw new Error(error);
  }
  const workflows = (await getSetting('workflows', [])) || [];
  const index = workflows.findIndex((item) => item.id === req.params.id);
  if (index < 0) {
    res.status(404);
    throw new Error('Workflow not found.');
  }
  if (workflows.some((item, itemIndex) => itemIndex !== index && item.name.toLowerCase() === workflow.name.toLowerCase())) {
    res.status(400);
    throw new Error('A workflow with this name already exists.');
  }
  const updated = { ...workflows[index], ...workflow };
  const next = workflows.map((item, itemIndex) => (itemIndex === index ? updated : item));
  await setSetting('workflows', next);
  await logAudit({
    performedBy: req.user._id,
    action: 'Workflow updated',
    targetType: 'Workflow',
    targetId: updated.id,
    details: `Updated workflow "${updated.name}".`,
  });
  res.json({ message: 'Workflow updated.', workflow: updated });
});

const deleteWorkflow = asyncHandler(async (req, res) => {
  const workflows = (await getSetting('workflows', [])) || [];
  const target = workflows.find((item) => item.id === req.params.id);
  if (!target) {
    res.status(404);
    throw new Error('Workflow not found.');
  }
  const next = workflows.filter((item) => item.id !== req.params.id);
  await setSetting('workflows', next);
  await logAudit({
    performedBy: req.user._id,
    action: 'Workflow deleted',
    targetType: 'Workflow',
    targetId: target.id,
    details: `Deleted workflow "${target.name}".`,
  });
  res.json({ message: 'Workflow deleted.' });
});

const getAdminSettings = asyncHandler(async (req, res) => {
  const saved = await getSetting('adminSettings', {});
  res.json({ settings: { ...DEFAULT_ADMIN_SETTINGS, ...(saved || {}) } });
});

const updateAdminSettings = asyncHandler(async (req, res) => {
  const current = await getAdminSettingsValue();
  const next = {
    ...current,
    ...(req.body.emailNotifications !== undefined ? { emailNotifications: toBoolean(req.body.emailNotifications, current.emailNotifications) } : {}),
    ...(req.body.weeklySummary !== undefined ? { weeklySummary: toBoolean(req.body.weeklySummary, current.weeklySummary) } : {}),
    ...(req.body.compactTables !== undefined ? { compactTables: toBoolean(req.body.compactTables, current.compactTables) } : {}),
    ...(req.body.timezone ? { timezone: clampString(req.body.timezone, 60) } : {}),
  };
  await setSetting('adminSettings', next);
  await logAudit({
    performedBy: req.user._id,
    action: 'Admin preferences updated',
    targetType: 'Setting',
    targetId: 'adminSettings',
    details: 'Updated admin notification, display and timezone preferences.',
  });
  res.json({ message: 'Settings saved.', settings: next });
});

async function getAdminSettingsValue() {
  const saved = await getSetting('adminSettings', {});
  return { ...DEFAULT_ADMIN_SETTINGS, ...(saved || {}) };
}

// -------------------- Announcements --------------------

const getAnnouncements = asyncHandler(async (req, res) => {
  const announcements = await Notification.find({ recipient: null })
    .sort({ createdAt: -1 });
  res.json({ notifications: announcements.map(shapeAnnouncement) });
});

const createAnnouncement = asyncHandler(async (req, res) => {
  const title = clampString(req.body.title, 150);
  const message = clampString(req.body.message, 1500);
  const audience = ['Everyone', 'Business Owners', 'Officers', 'Administrators'].includes(req.body.audience)
    ? req.body.audience
    : 'Everyone';
  if (!title || !message) {
    res.status(400);
    throw new Error('Enter both a notification title and message.');
  }
  const notification = await Notification.create({
    recipient: null,
    title,
    message,
    audience,
    active: toBoolean(req.body.active, true),
    type: 'announcement',
  });
  await logAudit({
    performedBy: req.user._id,
    action: 'Announcement created',
    targetType: 'Notification',
    targetId: notification._id.toString(),
    details: title,
  });
  res.status(201).json({ message: 'Announcement created.', notification: shapeAnnouncement(notification) });
});

const updateAnnouncement = asyncHandler(async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    res.status(400);
    throw new Error('Invalid notification id.');
  }
  const notification = await Notification.findOne({ _id: req.params.id, recipient: null });
  if (!notification) {
    res.status(404);
    throw new Error('Announcement not found.');
  }
  if (req.body.title !== undefined) notification.title = clampString(req.body.title, 150);
  if (req.body.message !== undefined) notification.message = clampString(req.body.message, 1500);
  if (req.body.audience !== undefined && ['Everyone', 'Business Owners', 'Officers', 'Administrators'].includes(req.body.audience)) {
    notification.audience = req.body.audience;
  }
  if (req.body.active !== undefined) notification.active = toBoolean(req.body.active, notification.active);
  if (!notification.title || !notification.message) {
    res.status(400);
    throw new Error('Enter both a notification title and message.');
  }
  await notification.save();
  await logAudit({
    performedBy: req.user._id,
    action: 'Announcement updated',
    targetType: 'Notification',
    targetId: notification._id.toString(),
    details: notification.title,
  });
  res.json({ message: 'Announcement updated.', notification: shapeAnnouncement(notification) });
});

const deleteAnnouncement = asyncHandler(async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    res.status(400);
    throw new Error('Invalid notification id.');
  }
  const notification = await Notification.findOneAndDelete({ _id: req.params.id, recipient: null });
  if (!notification) {
    res.status(404);
    throw new Error('Announcement not found.');
  }
  await logAudit({
    performedBy: req.user._id,
    action: 'Announcement deleted',
    targetType: 'Notification',
    targetId: notification._id.toString(),
    details: notification.title,
  });
  res.json({ message: 'Announcement deleted.' });
});

// -------------------- Applications & Assignment --------------------

const getAdminApplications = asyncHandler(async (req, res) => {
  const baseFilter = { status: { $ne: APPLICATION_STATUS.DRAFT } };
  const statusFilter = queryString(req.query.status);
  if (statusFilter && statusFilter !== 'all') {
    baseFilter.status = toApplicationCanonical(statusFilter) || statusFilter;
  }
  const result = await querySerializedApplications(req.user, baseFilter, req.query);
  res.json(result);
});

const getAdminApplication = asyncHandler(async (req, res) => {
  const application = await applicationPopulate(Application.findOne(applicationLookupQuery(req.params.id)))
    .populate({
      path: 'officerNotes.officer',
      select: 'name department',
      populate: { path: 'department', select: 'departmentName' },
    });
  if (!application) {
    res.status(404);
    throw new Error('Application not found.');
  }
  if ((application.officerNotes || []).length > 0) {
    await logAudit({
      performedBy: req.user._id,
      action: 'Internal notes viewed',
      targetType: 'Application',
      targetId: application._id.toString(),
      details: `Administrator viewed internal officer notes for ${application.applicationNumber}.`,
    });
  }
  res.json({ application: serializeApplication(application, { includePrivate: true }) });
});

const assignApplication = asyncHandler(async (req, res) => {
  const officerId = req.body.officerId;
  if (!mongoose.Types.ObjectId.isValid(officerId)) {
    res.status(400);
    throw new Error('Select a valid officer.');
  }
  const officer = await User.findById(officerId).populate('department', 'departmentName status');
  if (!officer || officer.role !== 'officer') {
    res.status(400);
    throw new Error('Selected user is not an officer.');
  }
  if (officer.accountStatus !== 'active') {
    res.status(400);
    throw new Error('Selected officer account is inactive.');
  }
  const officerDepartmentId = officer.department && (officer.department._id || officer.department);
  if (!officerDepartmentId || officer.department.status === 'inactive') {
    res.status(400);
    throw new Error('Selected officer has no valid active department assigned.');
  }

  const found = await Application.findOne(applicationLookupQuery(req.params.id))
    .populate('business', 'businessName owner');
  if (!found) {
    res.status(404);
    throw new Error('Application not found.');
  }
  if (found.status === APPLICATION_STATUS.DRAFT) {
    res.status(409);
    throw new Error('Draft applications cannot be assigned.');
  }
  if ([APPLICATION_STATUS.APPROVED, APPLICATION_STATUS.REJECTED].includes(found.status)) {
    res.status(409);
    throw new Error('A finalised application cannot be reassigned.');
  }

  let targetDepartmentId = null;
  if (req.body.departmentId !== undefined && req.body.departmentId !== null && req.body.departmentId !== '') {
    if (!mongoose.Types.ObjectId.isValid(req.body.departmentId)) {
      res.status(400);
      throw new Error('Select a valid department.');
    }
    const department = await Department.findById(req.body.departmentId);
    if (!department || department.status === 'inactive') {
      res.status(400);
      throw new Error('Selected department is not available.');
    }
    targetDepartmentId = department._id;
  }

  const effectiveDepartmentId = targetDepartmentId || found.department || null;
  if (effectiveDepartmentId) {
    if (!officerDepartmentId || officerDepartmentId.toString() !== effectiveDepartmentId.toString()) {
      res.status(400);
      throw new Error('Selected officer belongs to a different department than this application.');
    }
  } else if (officerDepartmentId) {
    targetDepartmentId = officerDepartmentId;
  } else {
    res.status(400);
    throw new Error('Selected officer has no department assigned.');
  }

  const application = await Application.findById(found._id);

  const currentAssignedId = application.assignedOfficer ? application.assignedOfficer.toString() : '';
  const currentDepartmentId = application.department ? application.department.toString() : '';
  const targetDepartmentValue = targetDepartmentId ? targetDepartmentId.toString() : currentDepartmentId;

  // Idempotency: when the selected officer and effective department already match the
  // stored assignment, return the current record without creating another timeline,
  // activity, notification or audit entry.
  if (currentAssignedId === officer._id.toString() && currentDepartmentId === targetDepartmentValue) {
    const populated = await applicationPopulate(Application.findById(application._id));
    return res.json({
      message: `Application is already assigned to ${officer.name}.`,
      application: serializeApplication(populated, { includePrivate: true }),
    });
  }

  // Atomic update guarded by an actual change ($or). This makes repeated and
  // concurrent identical assignment requests safe: only the first request that
  // observes a difference mutates the document and fires downstream events.
  const updateFilter = { _id: application._id, $or: [] };
  if (currentAssignedId !== officer._id.toString()) {
    updateFilter.$or.push({ assignedOfficer: { $ne: officer._id } });
  }
  if (targetDepartmentId && currentDepartmentId !== targetDepartmentId.toString()) {
    updateFilter.$or.push({ department: { $ne: targetDepartmentId } });
  }

  if (updateFilter.$or.length === 0) {
    const populated = await applicationPopulate(Application.findById(application._id));
    return res.json({
      message: `Application is already assigned to ${officer.name}.`,
      application: serializeApplication(populated, { includePrivate: true }),
    });
  }

  const now = new Date();
  const updateDoc = {
    $set: { assignedOfficer: officer._id },
    $push: {
      timeline: {
        label: `Assigned to ${officer.name}`,
        at: now,
        complete: true,
      },
      officerActivity: {
        at: now,
        officer: req.user._id,
        actor: req.user.name,
        action: 'Application assigned',
        detail: `Assigned to ${officer.name}`,
        visibility: 'officer',
      },
    },
  };
  if (targetDepartmentId) {
    updateDoc.$set.department = targetDepartmentId;
  }

  const updated = await Application.findOneAndUpdate(updateFilter, updateDoc, { returnDocument: 'after' });
  if (!updated) {
    // A concurrent request already applied the identical assignment.
    const populated = await applicationPopulate(Application.findById(application._id));
    return res.json({
      message: `Application is already assigned to ${officer.name}.`,
      application: serializeApplication(populated, { includePrivate: true }),
    });
  }

  const populated = await applicationPopulate(Application.findById(updated._id));

  await notifyAssignedOfficer(
    populated,
    'New application assigned',
    `Application ${populated.applicationNumber} (${populated.approvalName}) was assigned to you.`,
    'info',
  );
  await notifyBusiness(
    populated,
    'Application assigned to officer',
    `Your application ${populated.applicationNumber} was assigned to ${officer.name} for review.`,
    'info',
  );
  await logAudit({
    performedBy: req.user._id,
    action: 'Application assigned',
    targetType: 'Application',
    targetId: populated._id.toString(),
    details: `${populated.applicationNumber} assigned to ${officer.name}.`,
  });

  res.json({
    message: `Application assigned to ${officer.name}.`,
    application: serializeApplication(populated, { includePrivate: true }),
  });
});

// -------------------- Audit Logs, Reports, Dashboard --------------------

const getAuditLogs = asyncHandler(async (req, res) => {
  const query = {};
  const and = [];
  const dateRange = parseDateRangeQuery(req.query);
  if (dateRange.error) {
    res.status(400);
    throw new Error(dateRange.error);
  }
  if (dateRange.range) query.timestamp = dateRange.range;
  const source = queryString(req.query.source, 40);
  if (source && source !== 'all') {
    const roleMap = { Admin: 'admin', Officer: 'officer', Business: 'business' };
    const role = roleMap[source];
    if (role) {
      const userIds = await User.find({ role }).distinct('_id');
      and.push({ performedBy: { $in: userIds } });
    }
  }
  const search = queryString(req.query.search);
  if (search) {
    const terms = search.split(/\s+/).filter(Boolean).slice(0, 8);
    for (const term of terms) {
      const regex = new RegExp(escapeRegex(term), 'i');
      const actorIds = await User.find({ name: regex }).distinct('_id');
      and.push({ $or: [{ action: regex }, { details: regex }, { performedBy: { $in: actorIds } }] });
    }
  }
  if (and.length > 0) query.$and = and;

  const { page, limit, skip } = parsePagination(req.query, { defaultLimit: 100, maxLimit: 300 });
  const [logs, total] = await Promise.all([
    AuditLog.find(query)
      .populate('performedBy', 'name email role')
      .sort({ timestamp: -1 })
      .skip(skip)
      .limit(limit),
    AuditLog.countDocuments(query),
  ]);
  res.json({
    logs: logs.map(serializeAuditLog),
    total,
    page,
    pages: Math.max(1, Math.ceil(total / limit)),
  });
});

const getReports = asyncHandler(async (req, res) => {
  const dateRange = parseDateRangeQuery(req.query);
  if (dateRange.error) {
    res.status(400);
    throw new Error(dateRange.error);
  }
  const applicationQuery = { status: { $ne: APPLICATION_STATUS.DRAFT } };
  if (dateRange.range) applicationQuery.submittedAt = dateRange.range;

  const [applications, departments, users] = await Promise.all([
    Application.find(applicationQuery)
      .populate('department', 'departmentName')
      .select('status department submittedAt updatedAt'),
    Department.find({}).select('departmentName status'),
    User.find({}).select('role accountStatus'),
  ]);

  const statusCounts = applications.reduce((acc, app) => {
    acc[app.status] = (acc[app.status] || 0) + 1;
    return acc;
  }, {});

  const departmentRows = departments.map((department) => {
    const records = applications.filter((app) => (
      app.department && (app.department._id || app.department).toString() === department._id.toString()
    ));
    const approved = records.filter((app) => app.status === APPLICATION_STATUS.APPROVED).length;
    const rejected = records.filter((app) => app.status === APPLICATION_STATUS.REJECTED).length;
    return {
      name: department.departmentName,
      applications: records.length,
      approved,
      rejected,
      pending: records.length - approved - rejected,
      completion: records.length ? Math.round(((approved + rejected) / records.length) * 100) : 0,
    };
  });

  const anchor = dateRange.to ? new Date(dateRange.to) : new Date();
  const months = Array.from({ length: 6 }, (_, index) => new Date(anchor.getFullYear(), anchor.getMonth() - 5 + index, 1));
  const trends = months.map((month) => {
    const key = `${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, '0')}`;
    const submitted = applications.filter((app) => {
      if (!app.submittedAt) return false;
      const date = new Date(app.submittedAt);
      return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}` === key;
    });
    return {
      month: new Intl.DateTimeFormat('en', { month: 'short' }).format(month),
      Applications: submitted.length,
      Approved: submitted.filter((app) => app.status === APPLICATION_STATUS.APPROVED).length,
    };
  });

  res.json({
    summary: {
      totalApplications: applications.length,
      decided: (statusCounts[APPLICATION_STATUS.APPROVED] || 0) + (statusCounts[APPLICATION_STATUS.REJECTED] || 0),
      departments: departments.length,
      users: users.length,
    },
    statusCounts,
    departments: departmentRows,
    trends,
  });
});

const getDashboard = asyncHandler(async (req, res) => {
  const [applications, businesses, users, recentLogs] = await Promise.all([
    Application.find({ status: { $ne: APPLICATION_STATUS.DRAFT } }).select('status submittedAt updatedAt approvalName applicationNumber department'),
    Business.countDocuments({}),
    User.find({}).select('role accountStatus'),
    AuditLog.find({}).populate('performedBy', 'name role').sort({ timestamp: -1 }).limit(10),
  ]);

  const count = (status) => applications.filter((app) => app.status === status).length;
  res.json({
    stats: {
      users: users.length,
      officers: users.filter((user) => user.role === 'officer').length,
      businessOwners: users.filter((user) => user.role === 'business').length,
      businesses,
      applications: applications.length,
      submitted: count(APPLICATION_STATUS.SUBMITTED),
      underReview: count(APPLICATION_STATUS.UNDER_REVIEW),
      correctionRequired: count(APPLICATION_STATUS.CORRECTION_REQUIRED),
      approved: count(APPLICATION_STATUS.APPROVED),
      rejected: count(APPLICATION_STATUS.REJECTED),
    },
    recentActivity: recentLogs.map(serializeAuditLog),
  });
});

export {
  getUsers,
  createUser,
  updateUser,
  updateUserStatus,
  getDepartments,
  createDepartment,
  updateDepartment,
  deleteDepartment,
  getCategories,
  addCategory,
  deleteCategory,
  getWorkflows,
  createWorkflow,
  updateWorkflow,
  deleteWorkflow,
  getAdminSettings,
  updateAdminSettings,
  getAnnouncements,
  createAnnouncement,
  updateAnnouncement,
  deleteAnnouncement,
  getAdminApplications,
  getAdminApplication,
  assignApplication,
  getAuditLogs,
  getReports,
  getDashboard,
};
export default {
  getUsers,
  createUser,
  updateUser,
  updateUserStatus,
  getDepartments,
  createDepartment,
  updateDepartment,
  deleteDepartment,
  getCategories,
  addCategory,
  deleteCategory,
  getWorkflows,
  createWorkflow,
  updateWorkflow,
  deleteWorkflow,
  getAdminSettings,
  updateAdminSettings,
  getAnnouncements,
  createAnnouncement,
  updateAnnouncement,
  deleteAnnouncement,
  getAdminApplications,
  getAdminApplication,
  assignApplication,
  getAuditLogs,
  getReports,
  getDashboard,
};
