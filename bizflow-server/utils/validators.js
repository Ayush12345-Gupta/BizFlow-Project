export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isNonEmpty(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

export function isValidEmail(value) {
  return typeof value === 'string' && EMAIL_PATTERN.test(value.trim());
}

export function isValidPhone(value) {
  if (!isNonEmpty(value)) return false;
  const digits = String(value).replace(/\D/g, '');
  return /^\+?[0-9\s().-]{7,25}$/.test(value.trim()) && digits.length >= 7 && digits.length <= 15;
}

export function isValidPincode(value) {
  return /^\d{6}$/.test(String(value || '').trim());
}

export function parsePagination(query, { defaultLimit = 50, maxLimit = 100 } = {}) {
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const requestedLimit = Number.parseInt(query.limit, 10) || defaultLimit;
  const limit = Math.min(Math.max(1, requestedLimit), maxLimit);
  return { page, limit, skip: (page - 1) * limit };
}

export function parseDateRangeQuery(query = {}) {
  const fromRaw = queryString(query.dateFrom, 40);
  const toRaw = queryString(query.dateTo, 40);
  const range = {};
  if (fromRaw) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fromRaw)) {
      return { error: 'dateFrom must use YYYY-MM-DD format.' };
    }
    const from = new Date(`${fromRaw}T00:00:00.000Z`);
    if (Number.isNaN(from.getTime())) {
      return { error: 'dateFrom must be a valid date.' };
    }
    range.$gte = from;
  }
  if (toRaw) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(toRaw)) {
      return { error: 'dateTo must use YYYY-MM-DD format.' };
    }
    const to = new Date(`${toRaw}T23:59:59.999Z`);
    if (Number.isNaN(to.getTime())) {
      return { error: 'dateTo must be a valid date.' };
    }
    range.$lte = to;
  }
  if (range.$gte && range.$lte && range.$gte > range.$lte) {
    return { error: 'dateFrom must be before or equal to dateTo.' };
  }
  return {
    range: Object.keys(range).length > 0 ? range : null,
    from: range.$gte || null,
    to: range.$lte || null,
  };
}

export function queryString(value, maxLength = 200) {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLength);
}

export function clampString(value, maxLength = 1000) {
  if (value === undefined || value === null) return '';
  return String(value).trim().slice(0, maxLength);
}

export function toBoolean(value, fallback = false) {
  if (typeof value === 'boolean') return value;
  if (value === 'true' || value === '1' || value === 1) return true;
  if (value === 'false' || value === '0' || value === 0) return false;
  return fallback;
}

export function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
