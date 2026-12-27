import User from '../models/User.js';
import Department from '../models/Department.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { signToken, setAuthCookie, clearAuthCookie } from '../middleware/authMiddleware.js';
import { serializeUser } from '../utils/serialize.js';
import { isValidEmail, clampString, toBoolean } from '../utils/validators.js';
import { logAudit } from '../services/auditService.js';

function validatePhone(phone) {
  if (!phone) return true;
  const digits = String(phone).replace(/\D/g, '');
  return /^[+0-9\s().-]+$/.test(phone) && digits.length >= 7 && digits.length <= 15;
}

const PUBLIC_REGISTRATION_ROLE = 'business';
const PRIVILEGED_REGISTRATION_ROLES = ['officer', 'admin'];

export const register = asyncHandler(async (req, res) => {
  const name = clampString(req.body.name || req.body.fullName, 100);
  const email = clampString(req.body.email, 254).toLowerCase();
  const phone = clampString(req.body.phone, 25);
  const password = typeof req.body.password === 'string' ? req.body.password : '';
  const requestedRole = clampString(req.body.role, 30).toLowerCase() || PUBLIC_REGISTRATION_ROLE;

  if (PRIVILEGED_REGISTRATION_ROLES.includes(requestedRole)) {
    res.status(403);
    throw new Error('Public registration is limited to Business Owner accounts. Officer and Administrator accounts are created by an administrator.');
  }

  const errors = {};
  if (!name || name.length < 2) errors.name = 'Enter your full name.';
  if (!email) errors.email = 'Email is required.';
  else if (!isValidEmail(email)) errors.email = 'Enter a valid email address.';
  if (phone && !validatePhone(phone)) errors.phone = 'Enter a valid phone number.';
  if (!password) errors.password = 'Password is required.';
  if (requestedRole !== PUBLIC_REGISTRATION_ROLE) errors.role = 'Select a valid account role.';
  if (Object.keys(errors).length > 0) {
    res.status(400);
    throw new Error(Object.values(errors)[0]);
  }

  const existing = await User.findOne({ email });
  if (existing) {
    res.status(400);
    throw new Error('An account with this email address already exists.');
  }

  const user = await User.create({
    name,
    email,
    phone,
    password,
    role: PUBLIC_REGISTRATION_ROLE,
    accountStatus: 'active',
  });

  await user.populate('department', 'departmentName');
  await logAudit({
    performedBy: user._id,
    action: 'Business owner registered',
    targetType: 'User',
    targetId: user._id.toString(),
    details: `${name} (${email}) registered as ${PUBLIC_REGISTRATION_ROLE}.`,
  });

  res.status(201).json({
    message: 'Registration successful! Please log in.',
    user: serializeUser(user),
  });
});

export const login = asyncHandler(async (req, res) => {
  const email = clampString(req.body.email, 254).toLowerCase();
  const password = typeof req.body.password === 'string' ? req.body.password : '';

  if (!email || !password) {
    res.status(400);
    throw new Error('Email and password are required.');
  }
  if (!isValidEmail(email)) {
    res.status(400);
    throw new Error('Enter a valid email address.');
  }

  const user = await User.findOne({ email })
    .select('+password +avatarDataUrl')
    .populate('department', 'departmentName');
  if (!user || !(await user.comparePassword(password))) {
    res.status(401);
    throw new Error('Invalid email or password.');
  }

  if (user.accountStatus !== 'active') {
    res.status(403);
    throw new Error('Your account has been deactivated. Contact an administrator.');
  }

  setAuthCookie(res, signToken(user), {
    remember: req.body.remember === undefined ? true : toBoolean(req.body.remember, false),
  });

  const safeUser = user.toObject();
  delete safeUser.password;
  if (!safeUser.avatarDataUrl) safeUser.avatarDataUrl = '';

  res.json({
    message: 'Signed in successfully.',
    user: serializeUser({ ...safeUser, department: user.department }),
  });
});

export const logout = asyncHandler(async (req, res) => {
  if (req.user) {
    await User.findByIdAndUpdate(req.user._id, { $inc: { tokenVersion: 1 } });
  }
  clearAuthCookie(res);
  res.json({ message: 'Signed out successfully.' });
});

export const getMe = asyncHandler(async (req, res) => {
  res.json({ user: serializeUser(req.user) });
});

export const updateProfile = asyncHandler(async (req, res) => {
  const user = req.user;
  const name = req.body.name !== undefined ? clampString(req.body.name, 100) : user.name;
  const phone = req.body.phone !== undefined ? clampString(req.body.phone, 25) : user.phone;
  const designation = req.body.designation !== undefined ? clampString(req.body.designation, 100) : user.designation;
  const avatarDataUrl = req.body.avatarDataUrl !== undefined ? String(req.body.avatarDataUrl || '') : (user.avatarDataUrl || '');
  const previousDepartmentId = user.department && typeof user.department === 'object'
    ? user.department._id?.toString()
    : user.department?.toString();

  if (!name || name.length < 2) {
    res.status(400);
    throw new Error('Enter your full name.');
  }
  if (phone && !validatePhone(phone)) {
    res.status(400);
    throw new Error('Enter a valid phone number containing 7 to 15 digits.');
  }
  if (avatarDataUrl && (!avatarDataUrl.startsWith('data:image/') || avatarDataUrl.length > 2_500_000)) {
    res.status(400);
    throw new Error('Profile photo must be a JPG or PNG under 1.5 MB.');
  }

  user.name = name;
  user.phone = phone;
  user.designation = designation;
  user.avatarDataUrl = avatarDataUrl;

  let nextDepartmentId = null;
  if (req.body.department && ['officer', 'admin'].includes(user.role)) {
    const departmentName = clampString(req.body.department, 150);
    if (departmentName) {
      const department = await Department.findOne({
        departmentName: new RegExp(`^${departmentName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'),
        status: 'active',
      });
      if (!department) {
        res.status(400);
        throw new Error('Selected department is not available.');
      }
      user.department = department._id;
      nextDepartmentId = department._id.toString();
    }
  }

  await user.save();
  if (user.role === 'officer' && nextDepartmentId) {
    if (previousDepartmentId && previousDepartmentId !== nextDepartmentId) {
      await Department.findByIdAndUpdate(previousDepartmentId, { $pull: { assignedOfficers: user._id } });
    }
    await Department.findByIdAndUpdate(nextDepartmentId, { $addToSet: { assignedOfficers: user._id } });
  }
  await user.populate('department', 'departmentName');
  await logAudit({
    performedBy: user._id,
    action: 'Profile updated',
    targetType: 'User',
    targetId: user._id.toString(),
    details: `${user.name} updated profile details.`,
  });

  res.json({ message: 'Profile updated successfully.', user: serializeUser(user) });
});

export const changePassword = asyncHandler(async (req, res) => {
  const currentPassword = typeof req.body.currentPassword === 'string' ? req.body.currentPassword : '';
  const newPassword = typeof req.body.newPassword === 'string' ? req.body.newPassword : '';

  if (!currentPassword || !newPassword) {
    res.status(400);
    throw new Error('Current and new passwords are required.');
  }

  const user = await User.findById(req.user._id).select('+password');
  if (!user || !(await user.comparePassword(currentPassword))) {
    res.status(400);
    throw new Error('Current password is incorrect.');
  }

  user.password = newPassword;
  user.tokenVersion = (user.tokenVersion || 0) + 1;
  await user.save();
  setAuthCookie(res, signToken(user));
  await logAudit({
    performedBy: user._id,
    action: 'Password changed',
    targetType: 'User',
    targetId: user._id.toString(),
    details: `${user.name} changed their password.`,
  });

  res.json({ message: 'Password changed successfully.' });
});
