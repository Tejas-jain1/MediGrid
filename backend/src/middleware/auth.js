import { hasSupabaseAuthConfig } from '../config/env.js';
import { getSupabaseClient } from '../db/supabase.js';
import { findUserById } from '../db/repository.js';
import { sanitizeUser, verifySessionToken } from '../utils/security.js';

export function extractToken(req) {
  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  if (req.query && typeof req.query.token === 'string' && req.query.token.trim()) {
    return req.query.token.trim();
  }
  return null;
}

export async function resolveUserFromToken(token) {
  if (!token) return null;

  // 1. Try Supabase Auth JWT if configured
  if (hasSupabaseAuthConfig && getSupabaseClient()) {
    try {
      const { data, error } = await getSupabaseClient().auth.getUser(token);
      if (!error && data?.user) {
        const profile = await findUserById(data.user.id);
        if (profile) return profile;
      }
    } catch {
      // fall through to local session verification if token is local
    }
  }

  // 2. Verify HMAC-signed MediGrid session token
  const payload = verifySessionToken(token);
  if (!payload?.sub) return null;
  const user = await findUserById(payload.sub);
  return user || null;
}

export async function requireAuth(req, res, next) {
  try {
    const token = extractToken(req);
    if (!token) {
      return res.status(401).json({ error: 'Authentication required. Please sign in.' });
    }

    const user = await resolveUserFromToken(token);
    if (!user) {
      return res.status(401).json({ error: 'Invalid or expired session. Please sign in again.' });
    }

    if (user.verificationStatus !== 'APPROVED') {
      const statusMsg =
        user.verificationStatus === 'PENDING'
          ? 'Your account is pending District Admin verification.'
          : user.verificationStatus === 'SUSPENDED'
            ? 'Your account has been suspended by a District Admin.'
            : 'Your registration was rejected by a District Admin.';
      return res.status(403).json({
        error: statusMsg,
        verificationStatus: user.verificationStatus,
      });
    }

    req.user = sanitizeUser(user);
    req.authToken = token;
    next();
  } catch (err) {
    next(err);
  }
}

export function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        error: `Access denied. Required role: ${allowedRoles.join(' or ')}.`,
      });
    }
    next();
  };
}

export function canAccessPhc(user, phcId, phcDistrict = null) {
  if (!user) return false;
  if (user.role === 'DISTRICT_ADMIN') {
    return phcDistrict ? phcDistrict.toLowerCase() === user.district.toLowerCase() : false;
  }
  return user.phcId === phcId;
}
