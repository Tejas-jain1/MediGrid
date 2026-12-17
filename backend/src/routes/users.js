import express from 'express';
import {
  getAllData,
  findUserById,
  updateUserProfile,
  recordUserApprovalAction,
  createNotification,
  addAuditLog,
  getDataSourceStatus,
} from '../db/repository.js';
import { getSupabaseClient } from '../db/supabase.js';
import { hasSupabaseAuthConfig } from '../config/env.js';
import { hashPassword, verifyPassword, sanitizeUser } from '../utils/security.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

const router = express.Router();

router.use(requireAuth);

router.get('/profile', (req, res) => {
  res.json({ user: req.user });
});

router.patch('/profile', async (req, res, next) => {
  try {
    // Only allow safe self-editable profile fields (never role, phcId, district, or verificationStatus)
    const allowed = {};
    if (req.body.fullName !== undefined) allowed.fullName = String(req.body.fullName).trim();
    if (req.body.mobile !== undefined) allowed.mobile = String(req.body.mobile).trim();
    if (req.body.designation !== undefined) allowed.designation = String(req.body.designation).trim();
    if (req.body.staffId !== undefined) allowed.staffId = String(req.body.staffId).trim();

    const updated = await updateUserProfile(req.user.id, allowed);
    await addAuditLog({
      actorUserId: req.user.id,
      actorEmail: req.user.email,
      actorRole: req.user.role,
      phcId: req.user.phcId,
      district: req.user.district,
      action: 'PROFILE_UPDATED',
      entityType: 'USER',
      entityId: req.user.id,
    });
    res.json({ user: sanitizeUser(updated) });
  } catch (err) {
    next(err);
  }
});

router.post('/change-password', async (req, res, next) => {
  try {
    const { currentPassword, newPassword, confirmPassword } = req.body;
    if (!currentPassword || !newPassword) {
      return res.status(400).json({ error: 'Current password and new password are required.' });
    }
    if (newPassword.length < 8) {
      return res.status(400).json({ error: 'New password must be at least 8 characters long.' });
    }
    if (confirmPassword !== undefined && newPassword !== confirmPassword) {
      return res.status(400).json({ error: 'New passwords do not match.' });
    }

    const { dataSource } = getDataSourceStatus();
    if (dataSource === 'supabase' && hasSupabaseAuthConfig && getSupabaseClient()) {
      const supabase = getSupabaseClient();
      const { error: checkErr } = await supabase.auth.signInWithPassword({
        email: req.user.email,
        password: currentPassword,
      });
      if (checkErr) return res.status(401).json({ error: 'Current password is incorrect.' });
      const { error: updErr } = await supabase.auth.admin.updateUserById(req.user.id, {
        password: newPassword,
      });
      if (updErr) throw updErr;
    } else {
      const fullUser = await findUserById(req.user.id);
      if (!fullUser || !verifyPassword(currentPassword, fullUser.passwordHash)) {
        return res.status(401).json({ error: 'Current password is incorrect.' });
      }
      await updateUserProfile(req.user.id, { passwordHash: hashPassword(newPassword) });
    }

    await addAuditLog({
      actorUserId: req.user.id,
      actorEmail: req.user.email,
      actorRole: req.user.role,
      phcId: req.user.phcId,
      district: req.user.district,
      action: 'PASSWORD_CHANGED',
      entityType: 'USER',
      entityId: req.user.id,
    });

    res.json({ ok: true, message: 'Password updated successfully.' });
  } catch (err) {
    next(err);
  }
});

// List users: District Admin (own district) or PHC Admin (own PHC staff)
router.get('/', requireRole('DISTRICT_ADMIN', 'PHC_ADMIN'), async (req, res, next) => {
  try {
    const data = await getAllData();
    let users = data.users.map(sanitizeUser);

    if (req.user.role === 'DISTRICT_ADMIN') {
      users = users.filter(
        (u) => u.district.toLowerCase() === req.user.district.toLowerCase()
      );
    } else {
      users = users.filter((u) => u.phcId === req.user.phcId);
    }

    res.json({ users });
  } catch (err) {
    next(err);
  }
});

router.get('/pending', requireRole('DISTRICT_ADMIN'), async (req, res, next) => {
  try {
    const data = await getAllData();
    const pending = data.users
      .filter(
        (u) =>
          u.verificationStatus === 'PENDING' &&
          u.district.toLowerCase() === req.user.district.toLowerCase()
      )
      .map(sanitizeUser);
    res.json({ users: pending });
  } catch (err) {
    next(err);
  }
});

async function handleModerationAction(req, res, next, targetStatus, actionName) {
  try {
    const target = await findUserById(req.params.id);
    if (!target) return res.status(404).json({ error: 'User not found.' });

    if (target.district.toLowerCase() !== req.user.district.toLowerCase()) {
      return res.status(403).json({
        error: `District Admin for ${req.user.district} cannot manage users in ${target.district}.`,
      });
    }

    if (target.id === req.user.id && targetStatus === 'SUSPENDED') {
      return res.status(400).json({ error: 'You cannot suspend your own account.' });
    }

    const updated = await updateUserProfile(target.id, { verificationStatus: targetStatus });
    await recordUserApprovalAction({
      targetUserId: target.id,
      reviewerUserId: req.user.id,
      action: actionName,
      reason: req.body.reason || '',
    });

    await createNotification({
      recipientUserId: target.id,
      recipientPhcId: target.phcId,
      senderPhcId: req.user.phcId,
      title: `Account ${actionName}`,
      message: `Your MediGrid account status was updated to ${targetStatus} by District Admin (${req.user.fullName}).`,
      notificationType: `USER_${actionName}`,
    });

    await addAuditLog({
      actorUserId: req.user.id,
      actorEmail: req.user.email,
      actorRole: req.user.role,
      phcId: req.user.phcId,
      district: req.user.district,
      action: `USER_${actionName}`,
      entityType: 'USER',
      entityId: target.id,
      details: { targetEmail: target.email, reason: req.body.reason || '' },
    });

    res.json({ ok: true, user: sanitizeUser(updated) });
  } catch (err) {
    next(err);
  }
}

router.post('/:id/approve', requireRole('DISTRICT_ADMIN'), (req, res, next) =>
  handleModerationAction(req, res, next, 'APPROVED', 'APPROVED')
);
router.post('/:id/reject', requireRole('DISTRICT_ADMIN'), (req, res, next) =>
  handleModerationAction(req, res, next, 'REJECTED', 'REJECTED')
);
router.post('/:id/suspend', requireRole('DISTRICT_ADMIN'), (req, res, next) =>
  handleModerationAction(req, res, next, 'SUSPENDED', 'SUSPENDED')
);
router.post('/:id/reactivate', requireRole('DISTRICT_ADMIN'), (req, res, next) =>
  handleModerationAction(req, res, next, 'APPROVED', 'REACTIVATED')
);

export default router;
