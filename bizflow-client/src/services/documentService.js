import api from './api.js';
import { DOC_STATUS_LABELS, VERIFICATION_STATUSES } from '../data/documentsDemoData.js';

export function getCurrentVersion(doc) {
  if (!doc) return null;
  return doc.versions?.find((version) => version.id === doc.currentVersionId)
    || doc.versions?.[doc.versions.length - 1]
    || null;
}

export function getStatusLabel(status) {
  return DOC_STATUS_LABELS[status] || 'Unknown';
}

export function getDocumentStats(documents = []) {
  const total = documents.length;
  const verified = documents.filter((doc) => doc.status === VERIFICATION_STATUSES.VERIFIED).length;
  const pending = documents.filter((doc) => doc.status === VERIFICATION_STATUSES.PENDING).length;
  const rejected = documents.filter((doc) => doc.status === VERIFICATION_STATUSES.REJECTED).length;
  const expiringSoon = documents.filter((doc) => doc.status === VERIFICATION_STATUSES.EXPIRING_SOON).length;
  return { total, verified, pending, rejected, expiringSoon };
}

export async function listDocuments(params = {}) {
  const { data } = await api.get('/documents', { params });
  return data.documents || [];
}

export async function uploadDocument({
  file,
  businessId,
  applicationId = '',
  documentType = 'Supporting Document',
  slotId = '',
  slotLabel = '',
  notes = '',
}) {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('businessId', businessId);
  if (applicationId) formData.append('applicationId', applicationId);
  formData.append('documentType', documentType);
  if (slotId) formData.append('slotId', slotId);
  if (slotLabel) formData.append('slotLabel', slotLabel);
  if (notes) formData.append('notes', notes);
  const { data } = await api.post('/documents', formData);
  return data.document;
}

export async function replaceDocument(id, { file, note = 'Replacement uploaded' }) {
  const formData = new FormData();
  formData.append('file', file);
  if (note) formData.append('note', note);
  const { data } = await api.put(`/documents/${id}/replace`, formData);
  return data.document;
}

export async function verifyDocument(id, { status, officerRemarks = '' }) {
  const { data } = await api.patch(`/documents/${id}/verify`, { status, officerRemarks });
  return data;
}

export async function deleteDocument(id) {
  const { data } = await api.delete(`/documents/${id}`);
  return data;
}

export async function fetchDocumentBlobUrl(id, versionId = null) {
  const params = versionId ? { versionId } : {};
  try {
    const response = await api.get(`/documents/${id}/download`, {
      params,
      responseType: 'blob',
    });
    return URL.createObjectURL(response.data);
  } catch (error) {
    const data = error?.response?.data;
    if (typeof Blob !== 'undefined' && data instanceof Blob) {
      try {
        const parsed = JSON.parse(await data.text());
        if (parsed?.message) error.response.data = parsed;
      } catch {
        // Keep the original error when the error body is not JSON.
      }
    }
    throw error;
  }
}

export async function downloadDocumentFile(id, filename, versionId = null) {
  const url = await fetchDocumentBlobUrl(id, versionId);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename || 'document';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

const documentService = {
  listDocuments,
  uploadDocument,
  replaceDocument,
  verifyDocument,
  deleteDocument,
  fetchDocumentBlobUrl,
  downloadDocumentFile,
  getCurrentVersion,
  getDocumentStats,
  getStatusLabel,
};

export default documentService;
