import fs from 'node:fs';
import mongoose from 'mongoose';
import Document from '../models/Document.js';
import Application from '../models/Application.js';
import Business from '../models/Business.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { serializeDocument, serializeApplication } from '../utils/serialize.js';
import { escapeRegex, clampString, queryString } from '../utils/validators.js';
import { DOCUMENT_VERIFICATION_STATUSES } from '../utils/statusMaps.js';
import { ALLOWED_DOWNLOAD_MIME_TYPES } from '../middleware/uploadMiddleware.js';
import {
  buildDocumentFromFile,
  replaceDocumentVersion,
  safeUploadPath,
  removeAllFilesForDocument,
} from '../services/documentService.js';
import { applicationPopulate, applicationLookupQuery, notifyBusiness, notifyAssignedOfficer } from '../services/applicationService.js';
import { createNotification } from '../services/notificationService.js';
import { logAudit } from '../services/auditService.js';
import { conciseUserRemark } from '../utils/activityText.js';

const VERIFICATION_STATUSES = ['verified', 'rejected', 'requires_correction'];

function documentPopulate(query) {
  return query
    .populate({
      path: 'application',
      select: 'applicationNumber business submittedBy assignedOfficer status approvalName',
      populate: [
        { path: 'business', select: 'businessName owner' },
        { path: 'assignedOfficer', select: 'name role' },
      ],
    })
    .populate({
      path: 'business',
      select: 'businessName owner',
      populate: { path: 'owner', select: 'name email' },
    })
    .populate('uploadedBy', 'name role')
    .populate('reviewedBy', 'name role');
}

async function loadDocument(id) {
  if (!mongoose.Types.ObjectId.isValid(id)) return null;
  return documentPopulate(Document.findById(id));
}

function referenceId(value) {
  if (!value) return '';
  if (typeof value === 'object' && value._id) return value._id.toString();
  return value.toString();
}

function canAccessDocument(doc, user) {
  if (!doc || !user) return false;
  if (user.role === 'admin') return true;
  const userId = user._id.toString();
  const application = doc.application && typeof doc.application === 'object' ? doc.application : null;

  if (user.role === 'officer') {
    return Boolean(application && referenceId(application.assignedOfficer) === userId);
  }

  if (application) {
    if (referenceId(application.submittedBy) === userId) return true;
    const applicationBusinessOwner = referenceId(application.business?.owner);
    if (applicationBusinessOwner) return applicationBusinessOwner === userId;
    return referenceId(doc.business?.owner) === userId;
  }

  return referenceId(doc.uploadedBy) === userId
    || referenceId(doc.business?.owner) === userId;
}

const getDocuments = asyncHandler(async (req, res) => {
  const query = {};

  if (req.user.role === 'business') {
    const businessIds = await Business.find({ owner: req.user._id }).distinct('_id');
    const applicationIds = await Application.find({ submittedBy: req.user._id }).distinct('_id');
    query.$and = [{
      $or: [
        { uploadedBy: req.user._id },
        { business: { $in: businessIds } },
        { application: { $in: applicationIds } },
      ],
    }];
  } else if (req.user.role === 'officer') {
    const applicationIds = await Application.find({
      assignedOfficer: req.user._id,
      status: { $ne: 'Draft' },
    }).distinct('_id');
    query.application = { $in: applicationIds };
  }

  const and = query.$and || [];
  const statusFilter = queryString(req.query.status);
  const typeFilter = queryString(req.query.type);
  const businessFilter = queryString(req.query.businessId);
  const applicationFilter = queryString(req.query.applicationId);
  const searchFilter = queryString(req.query.search);

  if (statusFilter && statusFilter !== 'all') {
    if (!DOCUMENT_VERIFICATION_STATUSES.includes(statusFilter)) {
      res.status(400);
      throw new Error('Select a valid document status filter.');
    }
    and.push({ verificationStatus: statusFilter });
  }
  if (typeFilter && typeFilter !== 'all') {
    and.push({ documentType: typeFilter });
  }
  if (businessFilter && businessFilter !== 'all' && mongoose.Types.ObjectId.isValid(businessFilter)) {
    and.push({ business: businessFilter });
  }
  if (applicationFilter && applicationFilter !== 'all') {
    const application = await Application.findOne(applicationLookupQuery(applicationFilter)).select('_id');
    if (application) and.push({ application: application._id });
    else and.push({ application: null, _id: null });
  }
  if (searchFilter) {
    and.push({ originalName: new RegExp(escapeRegex(searchFilter), 'i') });
  }
  if (and.length > 0) query.$and = and;

  const documents = await documentPopulate(
    Document.find(query).sort({ createdAt: -1 }),
  );

  res.json({ documents: documents.map(serializeDocument) });
});

const uploadManualDocument = asyncHandler(async (req, res) => {
  if (!req.file) {
    res.status(400);
    throw new Error('Choose a file to upload.');
  }

  const businessId = req.body.businessId;
  if (!mongoose.Types.ObjectId.isValid(businessId)) {
    res.status(400);
    throw new Error('Select an associated business.');
  }
  const business = await Business.findById(businessId);
  if (!business) {
    res.status(404);
    throw new Error('Business not found.');
  }
  if (req.user.role !== 'admin' && business.owner.toString() !== req.user._id.toString()) {
    res.status(403);
    throw new Error('You can only upload documents for your own business.');
  }

  let application = null;
  if (req.body.applicationId) {
    application = await Application.findOne(applicationLookupQuery(req.body.applicationId));
    if (!application) {
      res.status(404);
      throw new Error('Linked application not found.');
    }
    if (req.user.role !== 'admin' && application.submittedBy.toString() !== req.user._id.toString()) {
      res.status(403);
      throw new Error('You can only link documents to your own applications.');
    }
    const applicationBusinessId = application.business?._id || application.business;
    if (!applicationBusinessId || applicationBusinessId.toString() !== business._id.toString()) {
      res.status(403);
      throw new Error('The selected application does not belong to this business.');
    }
  }

  const doc = await Document.create(buildDocumentFromFile({
    file: req.file,
    application,
    business: business._id,
    uploadedBy: req.user._id,
    documentType: clampString(req.body.documentType, 100) || 'Supporting Document',
    slotId: clampString(req.body.slotId, 200),
    slotLabel: clampString(req.body.slotLabel, 300),
    notes: clampString(req.body.notes, 500),
    source: 'manual',
  }));
  req.uploadCommitted = true;

  if (application) {
    await Application.findByIdAndUpdate(application._id, { $addToSet: { documents: doc._id } });
  }

  await logAudit({
    performedBy: req.user._id,
    action: 'Document uploaded',
    targetType: 'Document',
    targetId: doc._id.toString(),
    details: `Uploaded "${doc.originalName}" for ${business.businessName}.`,
  });

  const populated = await loadDocument(doc._id);
  res.status(201).json({ message: 'Document uploaded successfully.', document: serializeDocument(populated) });
});

const getDocument = asyncHandler(async (req, res) => {
  const doc = await loadDocument(req.params.id);
  if (!doc) {
    res.status(404);
    throw new Error('Document not found.');
  }
  if (!canAccessDocument(doc, req.user)) {
    res.status(403);
    throw new Error('You do not have access to this document.');
  }
  res.json({ document: serializeDocument(doc) });
});

const downloadDocument = asyncHandler(async (req, res) => {
  const doc = await loadDocument(req.params.id);
  if (!doc) {
    res.status(404);
    throw new Error('Document not found.');
  }
  if (!canAccessDocument(doc, req.user)) {
    res.status(403);
    throw new Error('You do not have access to this document.');
  }

  let filePath = doc.filePath;
  let mimeType = doc.mimeType;
  let originalName = doc.originalName;

  const versionId = queryString(req.query.versionId);
  if (versionId) {
    const version = (doc.versions || []).find((item) => item.versionId === versionId);
    if (!version) {
      res.status(404);
      throw new Error('Document version not found.');
    }
    filePath = version.filePath;
    mimeType = version.mimeType;
    originalName = version.originalName;
  }

  const resolved = safeUploadPath(filePath);
  if (!resolved || !fs.existsSync(resolved)) {
    res.status(404);
    throw new Error('Document file is not available on the server.');
  }

  const safeMimeType = ALLOWED_DOWNLOAD_MIME_TYPES.includes(mimeType)
    ? mimeType
    : 'application/octet-stream';
  const wantsAttachment = queryString(req.query.download) === '1' || safeMimeType === 'application/octet-stream';
  const disposition = wantsAttachment ? 'attachment' : 'inline';
  const safeName = String(originalName || 'document').replace(/[\r\n"\\]/g, '_') || 'document';
  res.setHeader('Content-Type', safeMimeType);
  res.setHeader('Content-Disposition', `${disposition}; filename*=UTF-8''${encodeURIComponent(safeName)}`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  res.setHeader('Cache-Control', 'private, no-store');
  fs.createReadStream(resolved).pipe(res);
});

const replaceDocument = asyncHandler(async (req, res) => {
  const doc = await loadDocument(req.params.id);
  if (!doc) {
    res.status(404);
    throw new Error('Document not found.');
  }
  if (!req.file) {
    res.status(400);
    throw new Error('Choose a replacement file.');
  }
  if (!canAccessDocument(doc, req.user)) {
    res.status(403);
    throw new Error('You do not have access to this document.');
  }
  if (req.user.role === 'business') {
    const appStatus = doc.application?.status;
    if (appStatus && !['Draft', 'Correction Required'].includes(appStatus)) {
      res.status(409);
      throw new Error('This document can no longer be replaced because its application is under review or finalised.');
    }
  }

  const unpopulated = await Document.findById(doc._id);
  await replaceDocumentVersion(unpopulated, {
    file: req.file,
    note: clampString(req.body.note, 200) || 'Replacement uploaded',
  });
  req.uploadCommitted = true;

  if (unpopulated.application) {
    const application = await Application.findById(unpopulated.application).populate('business', 'businessName owner');
    if (application) {
      application.timeline.push({
        label: `Document replaced: ${req.file.originalname}`,
        at: new Date(),
        complete: true,
      });
      await application.save();
      await notifyAssignedOfficer(
        application,
        'Corrected document uploaded',
        `"${req.file.originalname}" was uploaded as a replacement for application ${application.applicationNumber}.`,
        'info',
      );
    }
  }

  await logAudit({
    performedBy: req.user._id,
    action: 'Document replaced',
    targetType: 'Document',
    targetId: doc._id.toString(),
    details: `Uploaded new version of "${doc.originalName}".`,
  });

  const populated = await loadDocument(doc._id);
  res.json({ message: 'Document replaced with a new version.', document: serializeDocument(populated) });
});

const verifyDocument = asyncHandler(async (req, res) => {
  const status = req.body.status || req.body.verificationStatus;
  if (!VERIFICATION_STATUSES.includes(status)) {
    res.status(400);
    throw new Error('Select a valid document verification status.');
  }
  const rawRemarks = clampString(req.body.officerRemarks || req.body.remarks, 1000);
  const remarks = conciseUserRemark(rawRemarks, 200);

  const doc = await loadDocument(req.params.id);
  if (!doc) {
    res.status(404);
    throw new Error('Document not found.');
  }
  if (req.expectedApplicationId) {
    const linkedApplication = doc.application && typeof doc.application === 'object' ? doc.application : null;
    const linkedId = linkedApplication?._id || linkedApplication;
    const matches = Boolean(
      linkedApplication
      && (
        linkedId?.toString() === String(req.expectedApplicationId)
        || (linkedApplication.applicationNumber && linkedApplication.applicationNumber.toString() === String(req.expectedApplicationId))
      ),
    );
    if (!matches) {
      res.status(400);
      throw new Error('Document does not belong to the specified application.');
    }
  }
  if (req.user.role === 'officer') {
    const application = doc.application && typeof doc.application === 'object' ? doc.application : null;
    const assigned = application?.assignedOfficer && (application.assignedOfficer._id || application.assignedOfficer);
    if (!assigned || assigned.toString() !== req.user._id.toString()) {
      res.status(403);
      throw new Error('You can only verify documents for applications assigned to you.');
    }
  }

  const labels = {
    verified: 'Verified',
    rejected: 'Rejected',
    requires_correction: 'Requires correction',
  };

  const unpopulated = await Document.findById(doc._id);
  unpopulated.verificationStatus = status;
  unpopulated.officerRemarks = rawRemarks;
  unpopulated.reviewedBy = req.user._id;
  unpopulated.reviewedAt = new Date();
  await unpopulated.save();

  let populatedApplication = null;
  if (unpopulated.application) {
    const application = await applicationPopulate(Application.findById(unpopulated.application));
    if (application) {
      const now = new Date();
      application.timeline.push({
        label: `Document ${labels[status].toLowerCase()}: ${doc.originalName}`,
        at: now,
        complete: true,
      });
      application.officerActivity.push({
        at: now,
        officer: req.user._id,
        actor: req.user.name,
        action: `Document ${labels[status]}`,
        detail: `${doc.originalName} · ${application.applicationNumber}${remarks ? ` · ${remarks}` : ''}`,
        visibility: 'officer',
      });
      if (remarks || status !== 'verified') {
        application.officerRemarks.push({
          at: now,
          officer: req.user._id,
          officerName: req.user.name,
          text: `Document "${doc.originalName}" marked ${labels[status].toLowerCase()}.${remarks ? ` ${remarks}` : ''}`,
        });
      }
      await application.save();
      await notifyBusiness(
        application,
        'Document verification updated',
        `"${doc.originalName}" was marked ${labels[status].toLowerCase()} for application ${application.applicationNumber}.${remarks ? ` Remarks: ${remarks}` : ''}`,
        status === 'verified' ? 'success' : status === 'rejected' ? 'error' : 'warning',
      );
      populatedApplication = serializeApplication(application, { includePrivate: true });
    }
  }

  await logAudit({
    performedBy: req.user._id,
    action: `Document marked ${labels[status].toLowerCase()}`,
    targetType: 'Document',
    targetId: doc._id.toString(),
    details: `"${doc.originalName}"${remarks ? ` — ${remarks}` : ''}`,
  });

  const updated = await loadDocument(doc._id);
  res.json({
    message: `Document marked ${labels[status].toLowerCase()}.`,
    document: serializeDocument(updated),
    application: populatedApplication,
  });
});

const deleteDocument = asyncHandler(async (req, res) => {
  const doc = await loadDocument(req.params.id);
  if (!doc) {
    res.status(404);
    throw new Error('Document not found.');
  }
  if (!canAccessDocument(doc, req.user)) {
    res.status(403);
    throw new Error('You do not have access to this document.');
  }
  if (req.user.role === 'business') {
    const appStatus = doc.application?.status;
    if (appStatus && !['Draft', 'Correction Required'].includes(appStatus)) {
      res.status(409);
      throw new Error('Documents on submitted applications cannot be deleted by business owners.');
    }
  }

  const unpopulated = await Document.findById(doc._id);
  if (unpopulated.application) {
    await Application.findByIdAndUpdate(unpopulated.application, {
      $pull: { documents: unpopulated._id },
    });
  }
  await removeAllFilesForDocument(unpopulated);
  await unpopulated.deleteOne();

  await logAudit({
    performedBy: req.user._id,
    action: 'Document deleted',
    targetType: 'Document',
    targetId: doc._id.toString(),
    details: `Deleted "${doc.originalName}".`,
  });

  res.json({ message: 'Document deleted.' });
});

export {
  getDocuments,
  uploadManualDocument,
  getDocument,
  downloadDocument,
  replaceDocument,
  verifyDocument,
  deleteDocument,
};
export default {
  getDocuments,
  uploadManualDocument,
  getDocument,
  downloadDocument,
  replaceDocument,
  verifyDocument,
  deleteDocument,
};
