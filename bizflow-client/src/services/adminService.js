import api from './api.js';

export const ADMIN_ROLES = [
  { value: 'business', label: 'Business Owner' },
  { value: 'officer', label: 'Officer' },
  { value: 'admin', label: 'Administrator' },
];

export function formatAdminDate(value, timezone = 'Asia/Kolkata', includeTime = true) {
  if (!value || Number.isNaN(Date.parse(value))) return 'Date unavailable';
  const options = includeTime
    ? { dateStyle: 'medium', timeStyle: 'short', timeZone: timezone }
    : { dateStyle: 'medium', timeZone: timezone };
  return new Intl.DateTimeFormat(undefined, options).format(new Date(value));
}

// Users
export async function getUsers(params = {}) {
  const { data } = await api.get('/admin/users', { params });
  return data.users || [];
}
export async function createUser(payload) {
  const { data } = await api.post('/admin/users', payload);
  return data.user;
}
export async function updateUser(id, payload) {
  const { data } = await api.patch(`/admin/users/${id}`, payload);
  return data.user;
}
export async function updateUserStatus(id, status) {
  const { data } = await api.patch(`/admin/users/${id}/status`, { status });
  return data.user;
}

// Departments
export async function getDepartments(params = {}) {
  const { data } = await api.get('/admin/departments', { params });
  return data.departments || [];
}
export async function createDepartment(payload) {
  const { data } = await api.post('/admin/departments', payload);
  return data.department;
}
export async function updateDepartment(id, payload) {
  const { data } = await api.put(`/admin/departments/${id}`, payload);
  return data.department;
}
export async function deleteDepartment(id) {
  const { data } = await api.delete(`/admin/departments/${id}`);
  return data;
}

// Approval catalogue
export async function getApprovals() {
  const { data } = await api.get('/admin/approvals');
  return data.approvals || [];
}
export async function createApproval(payload) {
  const { data } = await api.post('/admin/approvals', payload);
  return data.approval;
}
export async function updateApproval(id, payload) {
  const { data } = await api.put(`/admin/approvals/${id}`, payload);
  return data.approval;
}
export async function deleteApproval(id) {
  const { data } = await api.delete(`/admin/approvals/${id}`);
  return data;
}

// Categories
export async function getCategories() {
  const { data } = await api.get('/admin/categories');
  return data.categories || [];
}
export async function addCategory(name) {
  const { data } = await api.post('/admin/categories', { name });
  return data.categories || [];
}
export async function deleteCategory(category) {
  const { data } = await api.delete(`/admin/categories/${encodeURIComponent(category)}`);
  return data.categories || [];
}

// Workflows
export async function getWorkflows() {
  const { data } = await api.get('/admin/workflows');
  return data.workflows || [];
}
export async function createWorkflow(payload) {
  const { data } = await api.post('/admin/workflows', payload);
  return data.workflow;
}
export async function updateWorkflow(id, payload) {
  const { data } = await api.put(`/admin/workflows/${id}`, payload);
  return data.workflow;
}
export async function deleteWorkflow(id) {
  const { data } = await api.delete(`/admin/workflows/${id}`);
  return data;
}

// Settings
export async function getSettings() {
  const { data } = await api.get('/admin/settings');
  return data.settings;
}
export async function updateSettings(payload) {
  const { data } = await api.put('/admin/settings', payload);
  return data.settings;
}

// Announcements
export async function getAnnouncements() {
  const { data } = await api.get('/admin/notifications');
  return data.notifications || [];
}
export async function createAnnouncement(payload) {
  const { data } = await api.post('/admin/notifications', payload);
  return data.notification;
}
export async function updateAnnouncement(id, payload) {
  const { data } = await api.patch(`/admin/notifications/${id}`, payload);
  return data.notification;
}
export async function deleteAnnouncement(id) {
  const { data } = await api.delete(`/admin/notifications/${id}`);
  return data;
}

// Applications & assignment
export async function getApplications(params = {}) {
  const { data } = await api.get('/admin/applications', { params });
  return data;
}
export async function getApplication(id) {
  const { data } = await api.get(`/admin/applications/${id}`);
  return data.application;
}
export async function assignApplication(id, payload) {
  const { data } = await api.patch(`/admin/applications/${id}/assign`, payload);
  return data.application;
}

// Audit logs, reports, dashboard
export async function getAuditLogs(params = {}) {
  const { data } = await api.get('/admin/audit-logs', { params });
  return data;
}
export async function getReports(params = {}) {
  const { data } = await api.get('/admin/reports', { params });
  return data;
}
export async function getDashboard() {
  const { data } = await api.get('/admin/dashboard');
  return data;
}

const adminService = {
  getUsers,
  createUser,
  updateUser,
  updateUserStatus,
  getDepartments,
  createDepartment,
  updateDepartment,
  deleteDepartment,
  getApprovals,
  createApproval,
  updateApproval,
  deleteApproval,
  getCategories,
  addCategory,
  deleteCategory,
  getWorkflows,
  createWorkflow,
  updateWorkflow,
  deleteWorkflow,
  getSettings,
  updateSettings,
  getAnnouncements,
  createAnnouncement,
  updateAnnouncement,
  deleteAnnouncement,
  getApplications,
  getApplication,
  assignApplication,
  getAuditLogs,
  getReports,
  getDashboard,
};

export default adminService;
