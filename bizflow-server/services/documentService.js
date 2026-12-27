import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import Document from '../models/Document.js';
import Application from '../models/Application.js';
import { UPLOADS_DIR } from '../middleware/uploadMiddleware.js';

export function createVersionId() {
  return `VER-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
}

export function safeUploadPath(filePath) {
  const raw = String(filePath || '');
  if (!raw || raw.includes('\0')) return null;
  if (raw !== path.basename(raw)) return null;
  if (raw === '.' || raw === '..') return null;
  const resolved = path.resolve(UPLOADS_DIR, raw);
  const relative = path.relative(UPLOADS_DIR, resolved);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative) || relative.includes(path.sep)) {
    return null;
  }
  return resolved;
}

export function buildDocumentFromFile({
  file,
  application = null,
  business = null,
  uploadedBy,
  documentType = 'Supporting Document',
  slotId = '',
  slotLabel = '',
  notes = '',
  source = 'manual',
}) {
  const versionId = createVersionId();
  const uploadedAt = new Date();
  return {
    application: application?._id || null,
    business: business || application?.business?._id || application?.business || null,
    uploadedBy,
    originalName: file.originalname,
    storedFileName: file.filename,
    filePath: file.filename,
    mimeType: file.mimetype,
    fileSize: file.size,
    documentType,
    slotId,
    slotLabel,
    verificationStatus: 'pending',
    notes,
    source,
    versions: [
      {
        versionId,
        versionNo: 1,
        originalName: file.originalname,
        storedFileName: file.filename,
        filePath: file.filename,
        mimeType: file.mimetype,
        fileSize: file.size,
        uploadedAt,
        note: 'Initial upload',
      },
    ],
    currentVersionId: versionId,
  };
}

export async function createApplicationDocument({
  file,
  application,
  businessId,
  uploadedBy,
  documentType,
  slotId,
  slotLabel,
  notes,
  source,
}) {
  const doc = await Document.create(buildDocumentFromFile({
    file,
    application,
    business: businessId,
    uploadedBy,
    documentType,
    slotId,
    slotLabel,
    notes,
    source,
  }));
  if (application) {
    await Application.findByIdAndUpdate(application._id, { $addToSet: { documents: doc._id } });
  }
  return doc;
}

export async function removeDocumentFile(filePath) {
  const resolved = safeUploadPath(filePath);
  if (!resolved) return;
  try {
    await fs.unlink(resolved);
  } catch (error) {
    if (error.code !== 'ENOENT') console.error('Unable to remove file:', error.message);
  }
}

export async function removeAllFilesForDocument(document) {
  const paths = new Set((document.versions || []).map((version) => version.filePath).filter(Boolean));
  paths.add(document.filePath);
  await Promise.all([...paths].map(removeDocumentFile));
}

export async function replaceDocumentVersion(document, { file, note = 'Replacement uploaded' }) {
  const nextVersionNo = (document.versions?.length || 1) + 1;
  const versionId = createVersionId();
  const uploadedAt = new Date();
  document.versions.push({
    versionId,
    versionNo: nextVersionNo,
    originalName: file.originalname,
    storedFileName: file.filename,
    filePath: file.filename,
    mimeType: file.mimetype,
    fileSize: file.size,
    uploadedAt,
    note,
  });
  document.originalName = file.originalname;
  document.storedFileName = file.filename;
  document.filePath = file.filename;
  document.mimeType = file.mimetype;
  document.fileSize = file.size;
  document.currentVersionId = versionId;
  document.verificationStatus = 'pending';
  document.officerRemarks = '';
  document.reviewedBy = null;
  document.reviewedAt = null;
  await document.save();
  return document;
}
