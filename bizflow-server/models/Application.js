import mongoose from 'mongoose';
import { APPLICATION_STATUS } from '../utils/statusMaps.js';

const applicationSchema = new mongoose.Schema(
  {
    applicationNumber: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      index: true,
    },
    business: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Business',
      required: true,
      index: true,
    },
    submittedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    approval: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ApprovalCatalogue',
      required: true,
    },
    approvalName: {
      type: String,
      required: true,
      trim: true,
    },
    department: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Department',
      default: null,
      index: true,
    },
    assignedOfficer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    applicationDetails: {
      applicant: {
        fullName: { type: String, trim: true, default: '' },
        email: { type: String, trim: true, lowercase: true, default: '' },
        phone: { type: String, trim: true, default: '' },
        designation: { type: String, trim: true, default: '' },
        idType: { type: String, trim: true, default: '' },
        idNumber: { type: String, trim: true, default: '' },
        correspondenceAddress: { type: String, trim: true, default: '' },
      },
      formValues: {
        type: mongoose.Schema.Types.Mixed,
        default: {},
      },
      complianceRecordId: {
        type: String,
        default: '',
      },
    },
    documents: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Document',
      },
    ],
    status: {
      type: String,
      enum: Object.values(APPLICATION_STATUS),
      default: APPLICATION_STATUS.DRAFT,
      index: true,
    },
    officerRemarks: [
      {
        at: { type: Date, default: Date.now },
        officer: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        officerName: { type: String, default: '' },
        text: { type: String, trim: true, default: '' },
      },
    ],
    correctionRequests: [
      {
        requestedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        requestedAt: { type: Date, default: Date.now },
        message: { type: String, trim: true, default: '' },
        status: {
          type: String,
          enum: ['open', 'resolved'],
          default: 'open',
        },
        resolvedAt: { type: Date, default: null },
      },
    ],
    statusHistory: [
      {
        status: {
          type: String,
          enum: Object.values(APPLICATION_STATUS),
          required: true,
        },
        at: { type: Date, default: Date.now },
        note: { type: String, trim: true, default: '' },
        changedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
      },
    ],
    timeline: [
      {
        label: { type: String, required: true },
        at: { type: Date, default: Date.now },
        complete: { type: Boolean, default: true },
      },
    ],
    officerNotes: [
      {
        at: { type: Date, default: Date.now },
        officer: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        officerName: { type: String, default: '' },
        officerDepartment: { type: String, trim: true, default: '' },
        text: { type: String, trim: true, default: '' },
      },
    ],
    officerActivity: [
      {
        at: { type: Date, default: Date.now },
        officer: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        actor: { type: String, default: '' },
        action: { type: String, default: '' },
        detail: { type: String, default: '' },
        visibility: { type: String, enum: ['officer'], default: 'officer' },
      },
    ],
    complianceRecord: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ComplianceRecord',
      default: null,
    },
    submittedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true },
);

applicationSchema.index({ status: 1, submittedAt: -1 });
applicationSchema.index({ assignedOfficer: 1, status: 1, updatedAt: -1 });
applicationSchema.index({ submittedBy: 1, status: 1, updatedAt: -1 });
applicationSchema.index({ business: 1, status: 1, updatedAt: -1 });
applicationSchema.index({ department: 1, status: 1 });
applicationSchema.index({ approval: 1 });

export default mongoose.model('Application', applicationSchema);
