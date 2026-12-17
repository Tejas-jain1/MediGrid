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
import { requireAuth } from '../middleware/auth.js';

const router = express.Router();

router.get('/demo-accounts', async (req, res, next) => {
  try {
    const status = getDataSourceStatus();
    if (!status.isDemoData || env.nodeEnv === 'production') {
      return res.json({ enabled: false, accounts: [] });
    }
    const data = await getAllData();
    const accounts = data.users
      .filter((u) => u.verificationStatus === 'APPROVED' || u.email.startsWith('pending.'))
      .map((u) => ({
        fullName: u.fullName,
        email: u.email,
        role: u.role,
        phcName: u.phcName,
        phcId: u.phcId,
        district: u.district,
        verificationStatus: u.verificationStatus,
      }));
    res.json({ enabled: true, accounts });
  } catch (err) {
    next(err);
  }
});

router.post('/register', async (req, res, next) => {
  try {
    const {
      fullName,
      email,
      mobile,
      password,
      confirmPassword,
      designation,
      phcName,
      phcId,
      district,
      state,
      role,
      staffId,
    } = req.body;

    if (!fullName || !email || !mobile || !password || !designation || !phcName || !phcId || !district) {
      return res.status(400).json({ error: 'All required registration fields must be filled.' });
    }
    if (password.length < 8) {
      return res.status(400).json({ error: 'Password must be at least 8 characters long.' });
    }
    if (confirmPassword !== undefined && password !== confirmPassword) {
      return res.status(400).json({ error: 'Passwords do not match.' });
    }

    // Security rule: public self-registration can NEVER self-grant District Admin privileges
    const requestedRole = role === 'PHC_ADMIN' ? 'PHC_ADMIN' : 'PHARMACIST';
    if (role === 'DISTRICT_ADMIN') {
      return res.status(403).json({
        error: 'District Admin accounts cannot be created via public self-registration.',
      });
    }

    const cleanEmail = email.trim().toLowerCase();
    const existing = await findUserByEmail(cleanEmail);
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }

    let createdUser;
    const { dataSource } = getDataSourceStatus();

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
        mobile,
        designation,
        role: requestedRole,
        phcId: phcId.trim(),
        phcName,
        district,
        state: state || 'Rajasthan',
        staffId: staffId || '',
        verificationStatus: 'PENDING',
      });
    } else {
      createdUser = await createUserProfile({
        fullName,
        email: cleanEmail,
        mobile,
        designation,
        role: requestedRole,
        phcId: phcId.trim(),
        phcName,
        district,
        state: state || 'Rajasthan',
        staffId: staffId || '',
        verificationStatus: 'PENDING',
        passwordHash: hashPassword(password),
      });
    }

    // Notify District Admins in the same district
    const allData = await getAllData();
    const districtAdmins = allData.users.filter(
      (u) =>
        u.role === 'DISTRICT_ADMIN' &&
        u.verificationStatus === 'APPROVED' &&
        u.district.toLowerCase() === district.trim().toLowerCase()
    );
    for (const admin of districtAdmins) {
      await createNotification({
        recipientUserId: admin.id,
        recipientPhcId: admin.phcId,
        senderPhcId: createdUser.phcId,
        title: 'New PHC User Registration Pending',
        message: `${createdUser.fullName} (${createdUser.phcName}) registered as ${createdUser.role} and awaits verification.`,
        notificationType: 'USER_APPROVAL_PENDING',
      });
    }

    await addAuditLog({
      actorUserId: createdUser.id,
      actorEmail: createdUser.email,
      actorRole: createdUser.role,
      phcId: createdUser.phcId,
      district: createdUser.district,
      action: 'USER_REGISTERED_PENDING',
      entityType: 'USER',
      entityId: createdUser.id,
    });

    res.status(201).json({
      ok: true,
      message:
        'Registration submitted. Your account is pending District Admin verification before you can access MediGrid.',
      user: sanitizeUser(createdUser),
    });
  } catch (err) {
    next(err);
  }
});

router.post('/login', async (req, res, next) => {
  try {
    const { email, password, rememberMe } = req.body;
    if (!email || !password) {
      return res.status(400).json({ error: 'Email address and password are required.' });
    }

    const cleanEmail = email.trim().toLowerCase();
    const { dataSource } = getDataSourceStatus();

    let token = null;
    let userProfile = null;

    if (dataSource === 'supabase' && hasSupabaseAuthConfig && getSupabaseClient()) {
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
      token = signSessionToken({ sub: found.id, role: found.role, phcId: found.phcId }, ttl);
    }

    if (userProfile.verificationStatus !== 'APPROVED') {
      const msg =
        userProfile.verificationStatus === 'PENDING'
          ? 'Your account is pending verification by your District Admin.'
          : userProfile.verificationStatus === 'SUSPENDED'
            ? 'Your account has been suspended. Contact your District Admin.'
            : 'Your registration was rejected by the District Admin.';
      return res.status(403).json({
        error: msg,
        verificationStatus: userProfile.verificationStatus,
      });
    }

    await addAuditLog({
      actorUserId: userProfile.id,
      actorEmail: userProfile.email,
      actorRole: userProfile.role,
      phcId: userProfile.phcId,
      district: userProfile.district,
      action: 'USER_LOGIN',
      entityType: 'SESSION',
      entityId: userProfile.id,
    });

    res.json({
      token,
      user: sanitizeUser(userProfile),
      dataSource,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/logout', requireAuth, async (req, res, next) => {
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

router.post('/forgot-password', async (req, res, next) => {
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
      ...(env.nodeEnv !== 'production' && demoResetToken ? { demoResetToken } : {}),
    });
  } catch (err) {
    next(err);
  }
});

router.post('/reset-password', async (req, res, next) => {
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

router.get('/me', requireAuth, (req, res) => {
  res.json({
    user: req.user,
    ...getDataSourceStatus(),
  });
});

export default router;
