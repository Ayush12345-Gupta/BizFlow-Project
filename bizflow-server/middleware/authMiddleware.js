import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { parseDurationToMs } from '../config/env.js';

export const COOKIE_NAME = 'bizflow_token';

function getCookieBaseOptions() {
  const sameSite = String(process.env.COOKIE_SAMESITE || 'lax').trim().toLowerCase();
  const secure = process.env.NODE_ENV === 'production' || sameSite === 'none';
  return {
    httpOnly: true,
    sameSite,
    secure,
    path: '/',
  };
}

export function getTokenVersion(user) {
  return Number.isInteger(user?.tokenVersion) ? user.tokenVersion : 0;
}

function tokenMatchesUser(decoded, user) {
  const decodedVersion = Number.isInteger(decoded?.tokenVersion) ? decoded.tokenVersion : 0;
  return decodedVersion === getTokenVersion(user);
}

export function signToken(user) {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error('JWT_SECRET is required to sign authentication tokens.');
  }
  return jwt.sign(
    {
      userId: user._id.toString(),
      role: user.role,
      tokenVersion: getTokenVersion(user),
    },
    secret,
    {
      algorithm: 'HS256',
      expiresIn: process.env.JWT_EXPIRES_IN || '7d',
    },
  );
}

export function setAuthCookie(res, token, { remember = true } = {}) {
  const options = getCookieBaseOptions();
  if (remember) {
    options.maxAge = parseDurationToMs(process.env.JWT_EXPIRES_IN || '7d');
  }
  res.cookie(COOKIE_NAME, token, options);
}

export function clearAuthCookie(res) {
  res.clearCookie(COOKIE_NAME, getCookieBaseOptions());
}

function extractToken(req) {
  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ')) {
    return header.slice(7).trim();
  }
  if (req.cookies && req.cookies[COOKIE_NAME]) {
    return req.cookies[COOKIE_NAME];
  }
  return null;
}

function verifyToken(token) {
  return jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
}

export const protect = asyncHandler(async (req, res, next) => {
  const token = extractToken(req);
  if (!token) {
    res.status(401);
    throw new Error('Not authorized. Please sign in.');
  }

  let decoded;
  try {
    decoded = verifyToken(token);
  } catch (error) {
    res.status(401);
    throw new Error('Session expired or invalid. Please sign in again.');
  }

  const user = await User.findById(decoded.userId)
    .select('+avatarDataUrl')
    .populate('department', 'departmentName');
  if (!user) {
    res.status(401);
    throw new Error('User account no longer exists.');
  }

  if (!tokenMatchesUser(decoded, user)) {
    res.status(401);
    throw new Error('Session is no longer valid. Please sign in again.');
  }

  if (user.accountStatus !== 'active') {
    res.status(403);
    throw new Error('Your account has been deactivated. Contact an administrator.');
  }

  req.user = user;
  return next();
});

export const optionalAuth = asyncHandler(async (req, res, next) => {
  const token = extractToken(req);
  if (!token) return next();
  try {
    const decoded = verifyToken(token);
    const user = await User.findById(decoded.userId)
      .select('+avatarDataUrl')
      .populate('department', 'departmentName');
    if (user && tokenMatchesUser(decoded, user) && user.accountStatus === 'active') req.user = user;
  } catch (error) {
    req.user = undefined;
  }
  return next();
});

export default protect;
