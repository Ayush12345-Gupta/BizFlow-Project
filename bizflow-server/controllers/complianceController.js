import mongoose from 'mongoose';
import ComplianceRecord from '../models/ComplianceRecord.js';
import Business from '../models/Business.js';
import Application from '../models/Application.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { serializeComplianceRecord } from '../utils/serialize.js';

const getComplianceRecords = asyncHandler(async (req, res) => {
  const query = {};
  if (req.user.role === 'business') {
    const businessIds = await Business.find({ owner: req.user._id }).distinct('_id');
    query.business = { $in: businessIds };
  } else if (req.user.role === 'officer') {
    const businessIds = await Application.find({ assignedOfficer: req.user._id }).distinct('business');
    query.business = { $in: businessIds };
  }

  const records = await ComplianceRecord.find(query)
    .populate('business', 'businessName owner')
    .populate('approval', 'approvalName')
    .sort({ expiryDate: 1 });

  res.json({ complianceRecords: records.map(serializeComplianceRecord) });
});

const getComplianceRecord = asyncHandler(async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    res.status(400);
    throw new Error('Invalid compliance record id.');
  }
  const record = await ComplianceRecord.findById(req.params.id)
    .populate('business', 'businessName owner')
    .populate('approval', 'approvalName');
  if (!record) {
    res.status(404);
    throw new Error('Compliance record not found.');
  }
  if (req.user.role === 'business') {
    const ownerId = record.business?.owner?._id || record.business?.owner;
    if (!ownerId || ownerId.toString() !== req.user._id.toString()) {
      res.status(403);
      throw new Error('You do not have access to this compliance record.');
    }
  }
  if (req.user.role === 'officer') {
    const businessId = record.business?._id || record.business;
    const assigned = await Application.exists({
      assignedOfficer: req.user._id,
      business: businessId,
    });
    if (!assigned) {
      res.status(403);
      throw new Error('You do not have access to this compliance record.');
    }
  }
  res.json({ complianceRecord: serializeComplianceRecord(record) });
});

export { getComplianceRecords, getComplianceRecord };
export default { getComplianceRecords, getComplianceRecord };
