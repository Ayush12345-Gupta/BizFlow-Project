import mongoose from 'mongoose';

const complianceRecordSchema = new mongoose.Schema(
  {
    business: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Business',
      required: true,
      index: true,
    },
    businessName: {
      type: String,
      default: '',
    },
    approval: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ApprovalCatalogue',
      default: null,
    },
    approvalName: {
      type: String,
      required: true,
      trim: true,
    },
    departmentName: {
      type: String,
      trim: true,
      default: '',
    },
    issueDate: {
      type: Date,
      required: true,
    },
    expiryDate: {
      type: Date,
      required: true,
    },
    history: [
      {
        title: { type: String, required: true },
        date: { type: String, required: true },
        note: { type: String, default: '' },
        applicationId: { type: String, default: '' },
        applicationNumber: { type: String, default: '' },
        previousExpiryDate: { type: String, default: '' },
        newExpiryDate: { type: String, default: '' },
      },
    ],
    isDemoData: {
      type: Boolean,
      default: false,
    },
  },
  { timestamps: true },
);

complianceRecordSchema.index({ business: 1, expiryDate: 1 });
complianceRecordSchema.index({ business: 1, approval: 1 });
complianceRecordSchema.index({ expiryDate: 1 });

export default mongoose.model('ComplianceRecord', complianceRecordSchema);
