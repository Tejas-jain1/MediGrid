import { getSupabaseClient } from '../db/supabase.js';
import { findUserById } from '../db/repository.js';
import { sanitizeUser } from '../utils/security.js';

export function normalizeRole(role) {
  const r = String(role || '').trim().toLowerCase();
  if (r === 'super_admin' || r === 'district_admin') return 'super_admin';
  if (r === 'phc_admin') return 'phc_admin';
  if (r === 'inventory_manager') return 'inventory_manager';
  if (r === 'phc_staff' || r === 'pharmacist') return 'phc_staff';
  return 'phc_staff';
}

function roleGroup(role) {
  const r = normalizeRole(role);
  if (r === 'inventory_manager' || r === 'phc_staff') return 'phc_staff_group';
  return r;
}

export function normalizeApprovalStatus(status) {
  const s = String(status || '').trim().toLowerCase();
  if (s === 'approved') return 'approved';
  if (s === 'rejected') return 'rejected';
  if (s === 'suspended') return 'suspended';
  return 'pending';
}

export function normalizeUserRecord(user) {
  if (!user) return null;
  const role = normalizeRole(user.role);
  const requestedRole = normalizeRole(user.requestedRole || user.role);
  const approvalStatus = normalizeApprovalStatus(user.approvalStatus || user.verificationStatus);
  return {
    ...user,
    role,
    requestedRole,
    approvalStatus,
    verificationStatus: approvalStatus.toUpperCase(),
  };
}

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
  const supabase = getSupabaseClient();
  if (!supabase) return null;
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data?.user) return null;
  const profile = await findUserById(data.user.id);
  return normalizeUserRecord(profile);
}

export async function authenticateUser(req, res, next) {
  try {
    const token = extractToken(req);
    if (!token) {
      return res.status(401).json({ error: 'Authentication required. Please sign in.' });
    }

    const user = await resolveUserFromToken(token);
    if (!user) {
      return res.status(401).json({ error: 'Invalid or expired session. Please sign in again.' });
    }

    req.user = sanitizeUser(user);
    req.authToken = token;
    next();
  } catch (err) {
    next(err);
  }
}

export function requireApprovedUser(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required. Please sign in.' });
  }
  const status = normalizeApprovalStatus(req.user.approvalStatus);
  if (status !== 'approved') {
    const statusMsg =
      status === 'pending'
        ? 'Your MediGrid registration is pending approval by the Super Admin.'
        : status === 'suspended'
          ? 'Your account has been suspended by the Super Admin.'
          : 'Your registration was rejected by the Super Admin.';
    return res.status(403).json({
      error: statusMsg,
      approvalStatus: status,
      verificationStatus: status.toUpperCase(),
      rejectionReason: req.user.rejectionReason || '',
    });
  }
  next();
}

export function requireAuth(req, res, next) {
  authenticateUser(req, res, (err) => {
    if (err) return next(err);
    requireApprovedUser(req, res, next);
  });
}

export function requireSuperAdmin(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  if (normalizeRole(req.user.role) !== 'super_admin') {
    return res.status(403).json({
      error: 'Access denied. Super Admin privileges are required.',
    });
  }
  next();
}

export function requireRole(...allowedRoles) {
  const normalizedGroups = new Set(allowedRoles.map(roleGroup));
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    const userGroup = roleGroup(req.user.role);
    if (!normalizedGroups.has(userGroup)) {
      return res.status(403).json({
        error: `Access denied. Required role: ${allowedRoles.join(' or ')}.`,
      });
    }
    next();
  };
}

export function canAccessPhc(user, phcId) {
  if (!user) return false;
  if (normalizeRole(user.role) === 'super_admin') return true;
  return user.phcId === phcId;
}

export function requirePhcAccess(paramOrBodyField = 'id') {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Authentication required.' });
    if (normalizeRole(req.user.role) === 'super_admin') return next();
    const targetPhcId =
      req.params?.[paramOrBodyField] ||
      req.body?.[paramOrBodyField] ||
      req.query?.[paramOrBodyField];
    if (targetPhcId && targetPhcId !== req.user.phcId) {
      return res.status(403).json({
        error: `Forbidden: You only have access to your assigned PHC (${req.user.phcId}).`,
      });
    }
    next();
  };
}
