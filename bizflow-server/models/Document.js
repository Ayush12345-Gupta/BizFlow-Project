import mongoose from 'mongoose';
import { DOCUMENT_VERIFICATION_STATUSES } from '../utils/statusMaps.js';

const documentSchema = new mongoose.Schema(
  {
    application: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Application',
      default: null,
      index: true,
    },
    business: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Business',
      default: null,
      index: true,
    },
    uploadedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    originalName: {
      type: String,
      required: true,
      trim: true,
    },
    storedFileName: {
      type: String,
      required: true,
    },
    filePath: {
      type: String,
      required: true,
    },
    mimeType: {
      type: String,
      required: true,
    },
    fileSize: {
      type: Number,
      required: true,
    },
    documentType: {
      type: String,
      trim: true,
      default: 'Supporting Document',
    },
    slotId: {
      type: String,
      trim: true,
      default: '',
    },
    slotLabel: {
      type: String,
      trim: true,
      default: '',
    },
    verificationStatus: {
      type: String,
      enum: DOCUMENT_VERIFICATION_STATUSES,
      default: 'pending',
      index: true,
    },
    officerRemarks: {
      type: String,
      trim: true,
      default: '',
    },
    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    reviewedAt: {
      type: Date,
      default: null,
    },
    notes: {
      type: String,
      trim: true,
      default: '',
    },
    source: {
      type: String,
      enum: ['application', 'manual', 'seed'],
      default: 'manual',
    },
    versions: [
      {
        versionId: { type: String, required: true },
        versionNo: { type: Number, required: true },
        originalName: { type: String, required: true },
        storedFileName: { type: String, required: true },
        filePath: { type: String, required: true },
        mimeType: { type: String, required: true },
        fileSize: { type: Number, required: true },
        uploadedAt: { type: Date, default: Date.now },
        note: { type: String, default: '' },
      },
    ],
    currentVersionId: {
      type: String,
      default: null,
    },
  },
  { timestamps: true },
);

documentSchema.index({ application: 1, verificationStatus: 1 });
documentSchema.index({ business: 1, createdAt: -1 });
documentSchema.index({ uploadedBy: 1, createdAt: -1 });

export default mongoose.model('Document', documentSchema);
