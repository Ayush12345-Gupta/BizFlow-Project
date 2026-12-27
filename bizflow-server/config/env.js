const SUPPORTED_NODE_ENVS = ['development', 'production', 'test'];
const SUPPORTED_SAME_SITE = ['strict', 'lax', 'none'];
const PLACEHOLDER_SECRET_PATTERN = /replace_with|change_me|changeme|example_secret|your_secret/i;

const DURATION_UNITS = {
  ms: 1,
  s: 1000,
  m: 60 * 1000,
  h: 60 * 60 * 1000,
  d: 24 * 60 * 60 * 1000,
  w: 7 * 24 * 60 * 60 * 1000,
};

export function parseDurationToMs(value, { fallback = 7 * 24 * 60 * 60 * 1000 } = {}) {
  if (value === undefined || value === null || String(value).trim() === '') return fallback;
  const raw = String(value).trim();
  if (/^\d+$/.test(raw)) return Number(raw) * 1000;
  const match = raw.match(/^(\d+)\s*(ms|s|m|h|d|w)$/i);
  if (!match) return fallback;
  const amount = Number(match[1]);
  const unit = DURATION_UNITS[match[2].toLowerCase()];
  if (!Number.isFinite(amount) || amount <= 0 || !unit) return fallback;
  return amount * unit;
}

export function isValidJwtExpiresIn(value) {
  if (value === undefined || value === null || String(value).trim() === '') return true;
  const raw = String(value).trim();
  if (/^\d+$/.test(raw)) return Number(raw) > 0;
  const match = raw.match(/^(\d+)\s*(ms|s|m|h|d|w)$/i);
  return Boolean(match && Number(match[1]) > 0);
}

export function getAllowedOrigins() {
  return (process.env.CLIENT_URL || 'http://localhost:5173')
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

export function parseTrustProxy(value, isProduction) {
  if (value === undefined || value === null || String(value).trim() === '') {
    return 0;
  }
  const raw = String(value).trim().toLowerCase();
  if (raw === 'true') return 1;
  if (raw === 'false') return 0;
  if (/^\d+$/.test(raw)) return Number(raw);
  return 0;
}

function parseOptionalPositiveInt(env, name, errors) {
  const raw = env[name];
  if (raw === undefined || raw === null || String(raw).trim() === '') return null;
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) {
    errors.push(`${name} must be a positive integer.`);
    return null;
  }
  return value;
}

export function validateEnv({ env = process.env } = {}) {
  const errors = [];
  const nodeEnv = String(env.NODE_ENV || 'development').trim().toLowerCase();
  if (!SUPPORTED_NODE_ENVS.includes(nodeEnv)) {
    errors.push('NODE_ENV must be one of: development, production, test.');
  }
  const isProduction = nodeEnv === 'production';

  const jwtSecret = env.JWT_SECRET;
  if (!jwtSecret || typeof jwtSecret !== 'string') {
    errors.push('JWT_SECRET is required.');
  } else {
    if (jwtSecret.length < 32) {
      errors.push('JWT_SECRET must be at least 32 characters long.');
    }
    if (isProduction && PLACEHOLDER_SECRET_PATTERN.test(jwtSecret)) {
      errors.push('JWT_SECRET must not use a placeholder value in production.');
    }
  }

  if (!isValidJwtExpiresIn(env.JWT_EXPIRES_IN)) {
    errors.push('JWT_EXPIRES_IN must be a positive number of seconds or a duration such as 7d, 12h, or 30m.');
  }

  const mongoUri = env.MONGO_URI;
  if (!mongoUri || typeof mongoUri !== 'string') {
    errors.push('MONGO_URI is required.');
  } else if (!/^mongodb(\+srv)?:\/\//i.test(mongoUri.trim())) {
    errors.push('MONGO_URI must start with mongodb:// or mongodb+srv://.');
  }

  const uploadDir = env.UPLOAD_DIR;
  if (uploadDir !== undefined && String(uploadDir).includes('\0')) {
    errors.push('UPLOAD_DIR contains an invalid character.');
  }

  const rawClientUrl = env.CLIENT_URL || 'http://localhost:5173';
  const origins = rawClientUrl
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  if (origins.length === 0) {
    errors.push('CLIENT_URL must contain at least one allowed frontend origin.');
  }
  for (const origin of origins) {
    let parsed;
    try {
      parsed = new URL(origin);
    } catch (error) {
      errors.push(`CLIENT_URL contains an invalid origin: ${origin}`);
      continue;
    }
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.origin !== origin) {
      errors.push(`CLIENT_URL must contain origins only (for example https://app.example.com): ${origin}`);
    }
    if (isProduction && parsed.protocol !== 'https:') {
      errors.push(`CLIENT_URL origins must use HTTPS in production: ${origin}`);
    }
  }

  const sameSite = String(env.COOKIE_SAMESITE || 'lax').trim().toLowerCase();
  if (!SUPPORTED_SAME_SITE.includes(sameSite)) {
    errors.push('COOKIE_SAMESITE must be one of: strict, lax, none.');
  }

  if (env.TRUST_PROXY !== undefined && String(env.TRUST_PROXY).trim() !== '') {
    const raw = String(env.TRUST_PROXY).trim().toLowerCase();
    if (!['true', 'false'].includes(raw) && !/^\d+$/.test(raw)) {
      errors.push('TRUST_PROXY must be true, false, or a non-negative integer hop count.');
    }
  }

  parseOptionalPositiveInt(env, 'MONGO_SERVER_SELECTION_TIMEOUT_MS', errors);
  parseOptionalPositiveInt(env, 'API_RATE_LIMIT_MAX', errors);
  parseOptionalPositiveInt(env, 'AUTH_RATE_LIMIT_MAX', errors);
  parseOptionalPositiveInt(env, 'NOTIFICATION_RETENTION_DAYS', errors);
  parseOptionalPositiveInt(env, 'AUDIT_LOG_RETENTION_DAYS', errors);

  if (errors.length > 0) {
    const error = new Error(`Invalid environment configuration:\n- ${errors.join('\n- ')}`);
    error.statusCode = 500;
    throw error;
  }

  return {
    nodeEnv,
    isProduction,
    jwtExpiresIn: env.JWT_EXPIRES_IN || '7d',
    cookieSameSite: sameSite,
    origins,
  };
}

export default validateEnv;
