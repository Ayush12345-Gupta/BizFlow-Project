import mongoose from 'mongoose';

const approvalCatalogueSchema = new mongoose.Schema(
  {
    approvalName: {
      type: String,
      required: [true, 'Approval name is required'],
      unique: true,
      trim: true,
      maxlength: 180,
    },
    description: {
      type: String,
      trim: true,
      default: '',
      maxlength: 1500,
    },
    shortDescription: {
      type: String,
      trim: true,
      default: '',
      maxlength: 300,
    },
    eligibility: {
      type: String,
      trim: true,
      default: '',
      maxlength: 1200,
    },
    businessCategory: {
      type: [{ type: String, trim: true }],
      required: true,
      validate: {
        validator: (value) => Array.isArray(value) && value.length > 0,
        message: 'At least one business category is required',
      },
    },
    department: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Department',
      required: true,
      index: true,
    },
    requiredDocuments: {
      type: [{ type: String, trim: true }],
      required: true,
      validate: {
        validator: (value) => Array.isArray(value) && value.length > 0,
        message: 'At least one required document is required',
      },
    },
    estimatedProcessingDays: {
      type: Number,
      default: 0,
      min: 0,
    },
    renewalInformation: {
      type: String,
      trim: true,
      default: '',
    },
    status: {
      type: String,
      enum: ['potential', 'verify', 'information', 'inactive'],
      default: 'potential',
      index: true,
    },
    isDemoData: {
      type: Boolean,
      default: false,
    },
  },
  { timestamps: true },
);

approvalCatalogueSchema.index({ businessCategory: 1 });

export default mongoose.model('ApprovalCatalogue', approvalCatalogueSchema);
