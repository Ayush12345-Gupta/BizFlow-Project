import mongoose from 'mongoose';
import Business from '../models/Business.js';
import Application from '../models/Application.js';
import ComplianceRecord from '../models/ComplianceRecord.js';
import Document from '../models/Document.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { serializeBusiness } from '../utils/serialize.js';
import { isValidPincode, isValidEmail, isValidPhone, escapeRegex, clampString, queryString } from '../utils/validators.js';
import { logAudit } from '../services/auditService.js';
import { getBusinessCategories } from './approvalController.js';

const BUSINESS_TYPES = [
  'Sole Proprietorship',
  'Partnership',
  'Limited Liability Partnership (LLP)',
  'Private Limited Company',
  'Public Limited Company',
  'Co-operative',
  'Other',
];

const BUSINESS_STATES = [
  'Maharashtra',
  'Gujarat',
  'Goa',
  'Karnataka',
  'Madhya Pradesh',
  'Rajasthan',
  'Tamil Nadu',
  'Telangana',
];

async function resolveConfiguredCategory(value) {
  const category = clampString(value, 100);
  if (!category) return null;
  const allowed = await getBusinessCategories();
  const match = (Array.isArray(allowed) ? allowed : []).find(
    (item) => String(item || '').trim().toLowerCase() === category.toLowerCase(),
  );
  return match ? String(match).trim() : null;
}

function parseBusinessBody(body = {}) {
  return {
    businessName: clampString(body.businessName, 150),
    category: clampString(body.category, 100),
    businessType: clampString(body.businessType, 100),
    description: clampString(body.description, 1000),
    address: clampString(body.fullAddress || body.address, 500),
    district: clampString(body.district, 100),
    city: clampString(body.city, 100),
    state: clampString(body.state, 100),
    pincode: clampString(body.pincode, 6),
    registrationNumber: clampString(body.registrationNumber, 100),
    contactDetails: {
      phone: clampString(body.contactDetails?.phone || body.phone, 25),
      email: clampString(body.contactDetails?.email || body.email, 254).toLowerCase(),
    },
  };
}

function validateBusiness(data) {
  const required = {
    businessName: 'Business name is required.',
    category: 'Business category is required.',
    businessType: 'Business type is required.',
    address: 'Full address is required.',
    district: 'District is required.',
    city: 'City is required.',
    state: 'State is required.',
    pincode: 'Pincode is required.',
    registrationNumber: 'Registration number is required.',
  };
  for (const [field, message] of Object.entries(required)) {
    if (!data[field]) return message;
  }
  if (!BUSINESS_TYPES.includes(data.businessType)) return 'Select a valid business type.';
  if (!BUSINESS_STATES.includes(data.state)) return 'Select a valid state.';
  if (!isValidPincode(data.pincode)) return 'Pincode must be 6 digits.';
  if (data.contactDetails?.email && !isValidEmail(data.contactDetails.email)) {
    return 'Enter a valid contact email address.';
  }
  if (data.contactDetails?.phone && !isValidPhone(data.contactDetails.phone)) {
    return 'Enter a valid contact phone number.';
  }
  return null;
}

export const getBusinesses = asyncHandler(async (req, res) => {
  const query = {};
  if (req.user.role === 'business') {
    query.owner = req.user._id;
  } else if (req.user.role === 'officer') {
    const businessIds = await Application.find({ assignedOfficer: req.user._id })
      .distinct('business');
    query._id = { $in: businessIds };
  }

  const category = queryString(req.query.category);
  if (category) query.category = category;
  const search = queryString(req.query.search);
  if (search) {
    query.businessName = new RegExp(escapeRegex(search), 'i');
  }

  const businesses = await Business.find(query)
    .populate('owner', 'name email phone role')
    .sort({ createdAt: -1 });

  res.json({ businesses: businesses.map(serializeBusiness) });
});

export const getBusinessById = asyncHandler(async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    res.status(400);
    throw new Error('Invalid business id.');
  }
  const business = await Business.findById(req.params.id).populate('owner', 'name email phone role');
  if (!business) {
    res.status(404);
    throw new Error('Business not found.');
  }
  if (req.user.role === 'business' && business.owner._id.toString() !== req.user._id.toString()) {
    res.status(403);
    throw new Error('You do not have access to this business.');
  }
  if (req.user.role === 'officer') {
    const assigned = await Application.exists({
      assignedOfficer: req.user._id,
      business: business._id,
    });
    if (!assigned) {
      res.status(403);
      throw new Error('You do not have access to this business.');
    }
  }
  res.json({ business: serializeBusiness(business) });
});

export const createBusiness = asyncHandler(async (req, res) => {
  const data = parseBusinessBody(req.body);
  const validationError = validateBusiness(data);
  if (validationError) {
    res.status(400);
    throw new Error(validationError);
  }
  const category = await resolveConfiguredCategory(data.category);
  if (!category) {
    res.status(400);
    throw new Error('Select a valid business category.');
  }
  data.category = category;

  const business = await Business.create({
    ...data,
    owner: req.user._id,
  });
  await business.populate('owner', 'name email phone role');

  await logAudit({
    performedBy: req.user._id,
    action: 'Business profile created',
    targetType: 'Business',
    targetId: business._id.toString(),
    details: `Created business profile "${business.businessName}".`,
  });

  res.status(201).json({ message: 'Business created successfully.', business: serializeBusiness(business) });
});

export const updateBusiness = asyncHandler(async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    res.status(400);
    throw new Error('Invalid business id.');
  }
  const business = await Business.findById(req.params.id);
  if (!business) {
    res.status(404);
    throw new Error('Business not found.');
  }
  if (req.user.role !== 'admin' && business.owner.toString() !== req.user._id.toString()) {
    res.status(403);
    throw new Error('You can only update your own businesses.');
  }

  const data = parseBusinessBody({ ...business.toObject(), ...req.body, fullAddress: req.body.fullAddress || req.body.address || business.address });
  const validationError = validateBusiness(data);
  if (validationError) {
    res.status(400);
    throw new Error(validationError);
  }
  const category = await resolveConfiguredCategory(data.category);
  if (!category) {
    res.status(400);
    throw new Error('Select a valid business category.');
  }
  data.category = category;

  Object.assign(business, data);
  await business.save();
  await business.populate('owner', 'name email phone role');

  await logAudit({
    performedBy: req.user._id,
    action: 'Business profile updated',
    targetType: 'Business',
    targetId: business._id.toString(),
    details: `Updated business profile "${business.businessName}".`,
  });

  res.json({ message: 'Business updated successfully.', business: serializeBusiness(business) });
});

export const deleteBusiness = asyncHandler(async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    res.status(400);
    throw new Error('Invalid business id.');
  }
  const business = await Business.findById(req.params.id);
  if (!business) {
    res.status(404);
    throw new Error('Business not found.');
  }
  if (req.user.role !== 'admin' && business.owner.toString() !== req.user._id.toString()) {
    res.status(403);
    throw new Error('You can only delete your own businesses.');
  }

  const [applicationCount, complianceCount, documentCount] = await Promise.all([
    Application.countDocuments({ business: business._id }),
    ComplianceRecord.countDocuments({ business: business._id }),
    Document.countDocuments({ business: business._id }),
  ]);
  if (applicationCount > 0 || complianceCount > 0 || documentCount > 0) {
    res.status(409);
    throw new Error('This business is linked to existing applications, compliance records or documents and cannot be deleted.');
  }

  await business.deleteOne();
  await logAudit({
    performedBy: req.user._id,
    action: 'Business profile deleted',
    targetType: 'Business',
    targetId: business._id.toString(),
    details: `Deleted business profile "${business.businessName}".`,
  });

  res.json({ message: 'Business deleted successfully.' });
});
