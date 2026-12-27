import api from './api.js';

const ROLE_HOME_PATHS = {
  business: '/business',
  officer: '/officer',
  admin: '/admin',
};

const VALID_ROLES = Object.keys(ROLE_HOME_PATHS);

export function isValidAuthUser(user) {
  return Boolean(
    user
    && typeof user === 'object'
    && !Array.isArray(user)
    && VALID_ROLES.includes(user.role)
    && typeof user.id === 'string'
    && user.id.trim()
    && typeof user.name === 'string'
    && user.name.trim()
    && typeof user.email === 'string'
    && user.email.trim(),
  );
}

export function getRoleHomePath(user) {
  return ROLE_HOME_PATHS[user?.role] || '/login';
}

export function getRoleLabel(role) {
  const labels = {
    business: 'Business Owner',
    officer: 'Officer',
    admin: 'Administrator',
  };
  return labels[role] || 'BizFlow';
}

export async function loginUser({ email, password, remember }) {
  const payload = { email, password };
  if (remember !== undefined) payload.remember = Boolean(remember);
  const { data } = await api.post('/auth/login', payload);
  return data.user;
}

export async function registerUser({
  name,
  fullName,
  email,
  phone,
  password,
  role = 'business',
}) {
  const { data } = await api.post('/auth/register', {
    name: name || fullName,
    email,
    phone,
    password,
    role,
  });
  return data.user;
}

export async function fetchCurrentUser() {
  try {
    const { data } = await api.get('/auth/me');
    return data.user;
  } catch (error) {
    if (error?.response?.status === 401) return null;
    throw error;
  }
}

export async function logoutUser() {
  await api.post('/auth/logout');
}

export async function updateProfile(payload) {
  const { data } = await api.put('/auth/profile', payload);
  return data.user;
}

export async function changePassword(payload) {
  const { data } = await api.put('/auth/password', payload);
  return data;
}
