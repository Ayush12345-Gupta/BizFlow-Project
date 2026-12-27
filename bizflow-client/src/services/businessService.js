import api from './api.js';

export async function listBusinesses(params = {}) {
  const { data } = await api.get('/businesses', { params });
  return data.businesses || [];
}

export async function getBusiness(id) {
  const { data } = await api.get(`/businesses/${id}`);
  return data.business;
}

export async function createBusiness(payload) {
  const { data } = await api.post('/businesses', payload);
  return data.business;
}

export async function updateBusiness(id, payload) {
  const { data } = await api.put(`/businesses/${id}`, payload);
  return data.business;
}

export async function deleteBusiness(id) {
  const { data } = await api.delete(`/businesses/${id}`);
  return data;
}

const businessService = {
  listBusinesses,
  getBusiness,
  createBusiness,
  updateBusiness,
  deleteBusiness,
};

export default businessService;
