import express from 'express';
import { env, hasSupabaseAuthConfig } from '../config/env.js';
import { getSupabaseClient } from '../db/supabase.js';
import {
  getAllData,
  findUserByEmail,
  findUserById,
  createUserProfile,
  updateUserProfile,
  createNotification,
  addAuditLog,
  getDataSourceStatus,
} from '../db/repository.js';
import {
  hashPassword,
  verifyPassword,
  signSessionToken,
  verifySessionToken,
  sanitizeUser,
} from '../utils/security.js';
import {
  authenticateUser,
  requireApprovedUser,
  normalizeRole,
  normalizeApprovalStatus,
  normalizeUserRecord,
} from '../middleware/auth.js';
import { authLimiter } from '../middleware/rateLimiter.js';
import { validateBody } from '../middleware/validate.js';
import {
  registerSchema,
  loginSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
} from '../validators/schemas.js';

const router = express.Router();

router.get('/demo-accounts', async (req, res, next) => {
  try {
    const status = getDataSourceStatus();
    // Only expose demo accounts when running in Demo Auth mode (never when Supabase Auth is active)
    if (!status.isDemoData || hasSupabaseAuthConfig) {
      return res.json({ enabled: false, authMode: 'supabase_auth', accounts: [] });
    }
    const data = await getAllData();
    const accounts = data.users
      .map(normalizeUserRecord)
      .filter((u) => u.approvalStatus === 'approved' || u.email.startsWith('pending.'))
      .map((u) => ({
        fullName: u.fullName,
        email: u.email,
        role: u.role,
        phcName: u.phcName,
        phcId: u.phcId,
        district: u.district,
        approvalStatus: u.approvalStatus,
      }));
    res.json({ enabled: true, authMode: 'demo_auth', accounts });
  } catch (err) {
    next(err);
  }
});

router.post('/register', authLimiter, validateBody(registerSchema), async (req, res, next) => {
  try {
    const {
      fullName,
      email,
      mobile,
      contactNumber,
      password,
      confirmPassword,
      designation,
      phcName,
      phcId,
      district,
      state,
      role,
      requestedRole: reqRoleInput,
      staffId,
    } = req.body;

    const cleanEmail = String(email || '').trim().toLowerCase();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    if (!fullName || !cleanEmail || !password || !phcId) {
      return res.status(400).json({
        error: 'Full Name, Email Address, Password, and PHC selection are required.',
      });
    }
    if (!emailRegex.test(cleanEmail)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    if (String(password).length < 8) {
      return res.status(400).json({ error: 'Password must be at least 8 characters long.' });
    }
    if (confirmPassword !== undefined && password !== confirmPassword) {
      return res.status(400).json({ error: 'Password and Confirm Password do not match.' });
    }

    // Security rule: public self-registration can NEVER grant super_admin / district_admin
    const rawRequested = String(reqRoleInput || role || 'phc_staff').trim().toLowerCase();
    if (rawRequested === 'super_admin' || rawRequested === 'district_admin') {
      return res.status(403).json({
        error: 'Super Admin accounts cannot be created via public self-registration.',
      });
    }
    const requestedRole = rawRequested === 'phc_admin' ? 'phc_admin' : 'phc_staff';

    const existing = await findUserByEmail(cleanEmail);
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }

    const allData = await getAllData();
    const matchedPhc = allData.phcs.find((p) => p.id === String(phcId).trim());
    if (!matchedPhc) {
      return res.status(400).json({ error: 'Please select a valid PHC / Healthcare Centre.' });
    }

    const phone = String(contactNumber || mobile || '').trim();
    const { dataSource } = getDataSourceStatus();

    let createdUser;
    if (dataSource === 'supabase' && hasSupabaseAuthConfig && getSupabaseClient()) {
      const supabase = getSupabaseClient();
      const { data: authData, error: authErr } = await supabase.auth.admin.createUser({
        email: cleanEmail,
        password,
        email_confirm: true,
      });
      if (authErr) throw authErr;
      createdUser = await createUserProfile({
        id: authData.user.id,
        fullName,
        email: cleanEmail,
        mobile: phone,
        designation: designation || (requestedRole === 'phc_admin' ? 'PHC Admin' : 'PHC Pharmacist'),
        role: 'phc_staff', // Safe baseline role until Super Admin approves
        requestedRole,
        phcId: matchedPhc.id,
        phcName: phcName || matchedPhc.name,
        district: district || matchedPhc.district,
        state: state || matchedPhc.state || 'Rajasthan',
        staffId: staffId || '',
        approvalStatus: 'pending',
      });
    } else {
      createdUser = await createUserProfile({
        fullName,
        email: cleanEmail,
        mobile: phone,
        designation: designation || (requestedRole === 'phc_admin' ? 'PHC Admin' : 'PHC Pharmacist'),
        role: 'phc_staff',
        requestedRole,
        phcId: matchedPhc.id,
        phcName: phcName || matchedPhc.name,
        district: district || matchedPhc.district,
        state: state || matchedPhc.state || 'Rajasthan',
        staffId: staffId || '',
        approvalStatus: 'pending',
        passwordHash: hashPassword(password),
      });
    }

    // Notify all approved Super Admins
    const superAdmins = allData.users
      .map(normalizeUserRecord)
      .filter((u) => u.role === 'super_admin' && u.approvalStatus === 'approved');
    for (const admin of superAdmins) {
      await createNotification({
        recipientUserId: admin.id,
        recipientPhcId: admin.phcId || matchedPhc.id,
        senderPhcId: matchedPhc.id,
        title: 'New PHC Registration Pending Approval',
        message: `${createdUser.fullName} (${matchedPhc.name}) registered requesting ${requestedRole} access and awaits Super Admin approval.`,
        notificationType: 'USER_APPROVAL_PENDING',
      });
    }

    await addAuditLog({
      actorUserId: createdUser.id,
      actorEmail: createdUser.email,
      actorRole: createdUser.requestedRole,
      phcId: matchedPhc.id,
      district: matchedPhc.district,
      action: 'USER_REGISTERED_PENDING',
      entityType: 'USER',
      entityId: createdUser.id,
    });

    res.status(201).json({
      ok: true,
      message:
        'Your MediGrid account has been created successfully. Your registration is pending approval by the Super Admin. You will receive access after your account has been verified.',
      user: sanitizeUser(normalizeUserRecord(createdUser)),
    });
  } catch (err) {
    next(err);
  }
});

router.post('/login', authLimiter, validateBody(loginSchema), async (req, res, next) => {
  try {
    const { email, password, rememberMe } = req.body;
    if (!email || !password) {
      return res.status(400).json({ error: 'Email address and password are required.' });
    }

    const cleanEmail = email.trim().toLowerCase();
    const { dataSource } = getDataSourceStatus();

    let token = null;
    let userProfile = null;

    // Strictly use Supabase Auth when Supabase Auth is configured (no demo fallback on auth failure)
    if (hasSupabaseAuthConfig && getSupabaseClient()) {
      const supabase = getSupabaseClient();
      const { data: authRes, error: authErr } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password,
      });
      if (authErr || !authRes?.session) {
        return res.status(401).json({ error: 'Invalid email address or password.' });
      }
      userProfile = await findUserById(authRes.user.id);
      if (!userProfile) {
        return res.status(404).json({ error: 'User profile not found.' });
      }
      token = authRes.session.access_token;
    } else {
      const found = await findUserByEmail(cleanEmail);
      if (!found || !verifyPassword(password, found.passwordHash)) {
        return res.status(401).json({ error: 'Invalid email address or password.' });
      }
      userProfile = found;
      const ttl = rememberMe ? 60 * 60 * 24 * 14 : 60 * 60 * 12;
      token = signSessionToken(
        { sub: found.id, role: normalizeRole(found.role), phcId: found.phcId },
        ttl
      );
    }

    const normalized = normalizeUserRecord(userProfile);
    const status = normalizeApprovalStatus(normalized.approvalStatus);

    if (status !== 'approved') {
      const msg =
        status === 'pending'
          ? 'Your MediGrid registration is pending approval by the Super Admin.'
          : status === 'suspended'
            ? 'Your account has been suspended by the Super Admin.'
            : 'Your registration was rejected by the Super Admin.';
      return res.status(403).json({
        error: msg,
        approvalStatus: status,
        verificationStatus: status.toUpperCase(),
        rejectionReason: normalized.rejectionReason || '',
        email: normalized.email,
      });
    }

    await addAuditLog({
      actorUserId: normalized.id,
      actorEmail: normalized.email,
      actorRole: normalized.role,
      phcId: normalized.phcId,
      district: normalized.district,
      action: 'USER_LOGIN',
      entityType: 'SESSION',
      entityId: normalized.id,
    });

    res.json({
      token,
      user: sanitizeUser(normalized),
      dataSource,
      authMode: hasSupabaseAuthConfig ? 'supabase_auth' : 'demo_auth',
    });
  } catch (err) {
    next(err);
  }
});

router.post('/logout', authenticateUser, async (req, res, next) => {
  try {
    await addAuditLog({
      actorUserId: req.user.id,
      actorEmail: req.user.email,
      actorRole: req.user.role,
      phcId: req.user.phcId,
      district: req.user.district,
      action: 'USER_LOGOUT',
      entityType: 'SESSION',
      entityId: req.user.id,
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.post('/forgot-password', authLimiter, validateBody(forgotPasswordSchema), async (req, res, next) => {
  try {
    const { email } = req.body;
    if (!email) return res.status(400).json({ error: 'Email address is required.' });

    const cleanEmail = email.trim().toLowerCase();
    const { dataSource } = getDataSourceStatus();

    if (dataSource === 'supabase' && hasSupabaseAuthConfig && getSupabaseClient()) {
      const { error } = await getSupabaseClient().auth.resetPasswordForEmail(cleanEmail, {
        redirectTo: `${env.frontendOrigin}/reset-password`,
      });
      if (error) throw error;
      return res.json({
        ok: true,
        message: 'If an account matches this email, a password reset link has been sent.',
      });
    }

    const found = await findUserByEmail(cleanEmail);
    let demoResetToken = null;
    if (found) {
      demoResetToken = signSessionToken({ sub: found.id, purpose: 'password_reset' }, 900);
    }

    res.json({
      ok: true,
      message: 'If an account matches this email, a password reset link has been generated.',
      ...(demoResetToken ? { demoResetToken } : {}),
    });
  } catch (err) {
    next(err);
  }
});

router.post('/reset-password', authLimiter, validateBody(resetPasswordSchema), async (req, res, next) => {
  try {
    const { token, newPassword, confirmPassword } = req.body;
    if (!token || !newPassword) {
      return res.status(400).json({ error: 'Reset token and new password are required.' });
    }
    if (newPassword.length < 8) {
      return res.status(400).json({ error: 'Password must be at least 8 characters long.' });
    }
    if (confirmPassword !== undefined && newPassword !== confirmPassword) {
      return res.status(400).json({ error: 'Passwords do not match.' });
    }

    const { dataSource } = getDataSourceStatus();
    if (dataSource === 'supabase' && hasSupabaseAuthConfig && getSupabaseClient()) {
      const supabase = getSupabaseClient();
      const { data: userRes, error: userErr } = await supabase.auth.getUser(token);
      if (userErr || !userRes?.user) {
        return res.status(400).json({ error: 'Invalid or expired reset token.' });
      }
      const { error: updErr } = await supabase.auth.admin.updateUserById(userRes.user.id, {
        password: newPassword,
      });
      if (updErr) throw updErr;
      return res.json({ ok: true, message: 'Password updated successfully. You may now sign in.' });
    }

    const payload = verifySessionToken(token);
    if (!payload || payload.purpose !== 'password_reset' || !payload.sub) {
      return res.status(400).json({ error: 'Invalid or expired password reset token.' });
    }

    const user = await findUserById(payload.sub);
    if (!user) return res.status(404).json({ error: 'Account not found.' });

    await updateUserProfile(user.id, { passwordHash: hashPassword(newPassword) });
    await addAuditLog({
      actorUserId: user.id,
      actorEmail: user.email,
      actorRole: user.role,
      phcId: user.phcId,
      district: user.district,
      action: 'PASSWORD_RESET',
      entityType: 'USER',
      entityId: user.id,
    });

    res.json({ ok: true, message: 'Password updated successfully. You may now sign in.' });
  } catch (err) {
    next(err);
  }
});

router.get('/me', authenticateUser, requireApprovedUser, (req, res) => {
  const status = getDataSourceStatus();
  res.json({
    user: req.user,
    ...status,
    authMode: hasSupabaseAuthConfig ? 'supabase_auth' : 'demo_auth',
  });
});

export default router;
