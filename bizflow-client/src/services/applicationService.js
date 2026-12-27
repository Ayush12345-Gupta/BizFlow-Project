import api from './api.js';

export async function listApplications(params = {}) {
  const { data } = await api.get('/applications', { params });
  return data;
}

export async function getApplicationSummary() {
  const { data } = await api.get('/applications/summary');
  return data;
}

export async function getApplication(id) {
  const { data } = await api.get(`/applications/${id}`);
  return data.application;
}

export async function createApplication(payload) {
  const { data } = await api.post('/applications', payload);
  return data.application;
}

export async function updateApplication(id, payload) {
  const { data } = await api.put(`/applications/${id}`, payload);
  return data.application;
}

export async function submitApplication(id) {
  const { data } = await api.post(`/applications/${id}/submit`);
  return data.application;
}

export async function deleteApplication(id) {
  const { data } = await api.delete(`/applications/${id}`);
  return data;
}

export async function uploadApplicationDocuments(applicationId, formData) {
  const { data } = await api.post(`/applications/${applicationId}/documents`, formData);
  return data;
}

const applicationService = {
  listApplications,
  getApplicationSummary,
  getApplication,
  createApplication,
  updateApplication,
  submitApplication,
  deleteApplication,
  uploadApplicationDocuments,
};

export default applicationService;
