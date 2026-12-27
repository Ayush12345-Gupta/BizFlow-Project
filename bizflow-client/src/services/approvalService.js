import api from './api.js';

export async function listApprovals(params = {}) {
  const { data } = await api.get('/approvals', { params });
  return data.approvals || [];
}

export async function getApproval(id, params = {}) {
  const { data } = await api.get(`/approvals/${encodeURIComponent(id)}`, { params });
  return data.approval;
}

export async function listCategories() {
  const { data } = await api.get('/categories');
  return data.categories || [];
}

const approvalService = { listApprovals, getApproval, listCategories };

export default approvalService;
