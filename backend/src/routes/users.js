import express from 'express';
import {
  getAllData,
  findUserById,
  updateUserProfile,
  recordUserApprovalAction,
  addAdminAuditLog,
  createNotification,
  addAuditLog,
  getDataSourceStatus,
} from '../db/repository.js';
import { getSupabaseClient } from '../db/supabase.js';
import { hasSupabaseAuthConfig } from '../config/env.js';
import { hashPassword, verifyPassword, sanitizeUser } from '../utils/security.js';
import {
  requireAuth,
  requireSuperAdmin,
  normalizeRole,
  normalizeUserRecord,
} from '../middleware/auth.js';

const router = express.Router();

router.use(requireAuth);

router.get('/profile', (req, res) => {
  res.json({ user: req.user });
});

router.patch('/profile', async (req, res, next) => {
  try {
    // Strictly whitelist safe self-editable fields: NEVER allow changing role or approvalStatus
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
    res.json({ user: sanitizeUser(normalizeUserRecord(updated)) });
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

// Super Admin Dashboard Summary & User Directory
router.get('/admin/summary', requireSuperAdmin, async (req, res, next) => {
  try {
    const data = await getAllData();
    const users = data.users.map((u) => sanitizeUser(normalizeUserRecord(u)));
    const userMap = new Map(users.map((u) => [u.id, u]));

    const counts = {
      totalUsers: users.length,
      pendingApprovals: users.filter((u) => u.approvalStatus === 'pending').length,
      approvedUsers: users.filter((u) => u.approvalStatus === 'approved').length,
      rejectedUsers: users.filter((u) => u.approvalStatus === 'rejected').length,
      suspendedUsers: users.filter((u) => u.approvalStatus === 'suspended').length,
      totalPhcs: data.phcs.length,
    };

    const adminAuditLogs = (data.adminAuditLogs || []).map((l) => ({
      ...l,
      adminEmail: userMap.get(l.adminUserId)?.email || l.adminUserId,
      targetEmail: userMap.get(l.targetUserId)?.email || l.targetUserId,
      targetName: userMap.get(l.targetUserId)?.fullName || '',
    }));

    res.json({
      counts,
      users,
      phcs: data.phcs.map((p) => ({
        id: p.id,
        name: p.name,
        district: p.district,
        state: p.state,
      })),
      adminAuditLogs,
    });
  } catch (err) {
    next(err);
  }
});

// Super Admin only: list all registered users across all PHCs
router.get('/', requireSuperAdmin, async (req, res, next) => {
  try {
    const data = await getAllData();
    const users = data.users.map((u) => sanitizeUser(normalizeUserRecord(u)));
    res.json({ users });
  } catch (err) {
    next(err);
  }
});

router.get('/pending', requireSuperAdmin, async (req, res, next) => {
  try {
    const data = await getAllData();
    const pending = data.users
      .map((u) => sanitizeUser(normalizeUserRecord(u)))
      .filter((u) => u.approvalStatus === 'pending');
    res.json({ users: pending });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/approve', requireSuperAdmin, async (req, res, next) => {
  try {
    const targetRaw = await findUserById(req.params.id);
    if (!targetRaw) return res.status(404).json({ error: 'User not found.' });
    const target = normalizeUserRecord(targetRaw);

    const data = await getAllData();
    const finalRole = req.body.role
      ? normalizeRole(req.body.role)
      : target.requestedRole || target.role || 'phc_staff';
    const finalPhcId = req.body.phcId !== undefined ? req.body.phcId : target.phcId;
    const matchedPhc = finalPhcId ? data.phcs.find((p) => p.id === finalPhcId) : null;

    if (finalRole !== 'super_admin' && !matchedPhc) {
      return res.status(400).json({ error: 'A valid assigned PHC is required for PHC roles.' });
    }

    const nowIso = new Date().toISOString();
    const updated = await updateUserProfile(target.id, {
      approvalStatus: 'approved',
      verificationStatus: 'APPROVED',
      role: finalRole,
      ...(matchedPhc
        ? {
            phcId: matchedPhc.id,
            phcName: matchedPhc.name,
            district: matchedPhc.district,
            state: matchedPhc.state,
          }
        : {}),
      approvedBy: req.user.id,
      approvedAt: nowIso,
      rejectionReason: '',
    });

    await recordUserApprovalAction({
      targetUserId: target.id,
      reviewerUserId: req.user.id,
      action: 'APPROVED',
      reason: req.body.reason || '',
    });

    await addAdminAuditLog({
      adminUserId: req.user.id,
      targetUserId: target.id,
      action: 'USER_APPROVED',
      details: {
        assignedRole: finalRole,
        assignedPhcId: matchedPhc?.id || null,
        reason: req.body.reason || '',
      },
    });

    await createNotification({
      recipientUserId: target.id,
      recipientPhcId: matchedPhc?.id || target.phcId,
      senderPhcId: req.user.phcId,
      title: 'MediGrid Account Approved',
      message: `Your registration was approved by Super Admin (${req.user.fullName}) as ${finalRole}. You now have access.`,
      notificationType: 'USER_APPROVED',
    });

    await addAuditLog({
      actorUserId: req.user.id,
      actorEmail: req.user.email,
      actorRole: req.user.role,
      phcId: matchedPhc?.id || target.phcId,
      district: matchedPhc?.district || target.district,
      action: 'USER_APPROVED',
      entityType: 'USER',
      entityId: target.id,
      details: { targetEmail: target.email, finalRole, phcId: matchedPhc?.id || null },
    });

    res.json({ ok: true, user: sanitizeUser(normalizeUserRecord(updated)) });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/reject', requireSuperAdmin, async (req, res, next) => {
  try {
    const targetRaw = await findUserById(req.params.id);
    if (!targetRaw) return res.status(404).json({ error: 'User not found.' });
    const target = normalizeUserRecord(targetRaw);

    if (target.id === req.user.id) {
      return res.status(400).json({ error: 'You cannot reject your own account.' });
    }

    const reason = String(req.body.reason || '').trim() || 'Rejected by Super Admin';
    const updated = await updateUserProfile(target.id, {
      approvalStatus: 'rejected',
      verificationStatus: 'REJECTED',
      rejectionReason: reason,
    });

    await recordUserApprovalAction({
      targetUserId: target.id,
      reviewerUserId: req.user.id,
      action: 'REJECTED',
      reason,
    });

    await addAdminAuditLog({
      adminUserId: req.user.id,
      targetUserId: target.id,
      action: 'USER_REJECTED',
      details: { reason },
    });

    await addAuditLog({
      actorUserId: req.user.id,
      actorEmail: req.user.email,
      actorRole: req.user.role,
      phcId: target.phcId,
      district: target.district,
      action: 'USER_REJECTED',
      entityType: 'USER',
      entityId: target.id,
      details: { targetEmail: target.email, reason },
    });

    res.json({ ok: true, user: sanitizeUser(normalizeUserRecord(updated)) });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/suspend', requireSuperAdmin, async (req, res, next) => {
  try {
    const targetRaw = await findUserById(req.params.id);
    if (!targetRaw) return res.status(404).json({ error: 'User not found.' });
    const target = normalizeUserRecord(targetRaw);

    if (target.id === req.user.id) {
      return res.status(400).json({ error: 'You cannot suspend your own account.' });
    }

    const reason = String(req.body.reason || '').trim() || 'Suspended by Super Admin';
    const updated = await updateUserProfile(target.id, {
      approvalStatus: 'suspended',
      verificationStatus: 'SUSPENDED',
      rejectionReason: reason,
    });

    await recordUserApprovalAction({
      targetUserId: target.id,
      reviewerUserId: req.user.id,
      action: 'SUSPENDED',
      reason,
    });

    await addAdminAuditLog({
      adminUserId: req.user.id,
      targetUserId: target.id,
      action: 'USER_SUSPENDED',
      details: { reason },
    });

    await addAuditLog({
      actorUserId: req.user.id,
      actorEmail: req.user.email,
      actorRole: req.user.role,
      phcId: target.phcId,
      district: target.district,
      action: 'USER_SUSPENDED',
      entityType: 'USER',
      entityId: target.id,
      details: { targetEmail: target.email, reason },
    });

    res.json({ ok: true, user: sanitizeUser(normalizeUserRecord(updated)) });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/reactivate', requireSuperAdmin, async (req, res, next) => {
  try {
    const targetRaw = await findUserById(req.params.id);
    if (!targetRaw) return res.status(404).json({ error: 'User not found.' });
    const target = normalizeUserRecord(targetRaw);

    const updated = await updateUserProfile(target.id, {
      approvalStatus: 'approved',
      verificationStatus: 'APPROVED',
      rejectionReason: '',
    });

    await recordUserApprovalAction({
      targetUserId: target.id,
      reviewerUserId: req.user.id,
      action: 'REACTIVATED',
      reason: req.body.reason || '',
    });

    await addAdminAuditLog({
      adminUserId: req.user.id,
      targetUserId: target.id,
      action: 'USER_REACTIVATED',
      details: { reason: req.body.reason || '' },
    });

    res.json({ ok: true, user: sanitizeUser(normalizeUserRecord(updated)) });
  } catch (err) {
    next(err);
  }
});

router.patch('/:id/assignment', requireSuperAdmin, async (req, res, next) => {
  try {
    const targetRaw = await findUserById(req.params.id);
    if (!targetRaw) return res.status(404).json({ error: 'User not found.' });
    const target = normalizeUserRecord(targetRaw);

    const data = await getAllData();
    const nextRole = req.body.role ? normalizeRole(req.body.role) : target.role;
    const nextPhcId = req.body.phcId !== undefined ? req.body.phcId : target.phcId;
    const matchedPhc = nextPhcId ? data.phcs.find((p) => p.id === nextPhcId) : null;

    if (nextRole !== 'super_admin' && !matchedPhc) {
      return res.status(400).json({ error: 'Valid PHC is required for PHC Admin / PHC Staff.' });
    }

    if (target.id === req.user.id && nextRole !== 'super_admin') {
      return res.status(400).json({ error: 'Super Admin cannot demote their own active session.' });
    }

    const updated = await updateUserProfile(target.id, {
      role: nextRole,
      ...(matchedPhc
        ? {
            phcId: matchedPhc.id,
            phcName: matchedPhc.name,
            district: matchedPhc.district,
            state: matchedPhc.state,
          }
        : {}),
    });

    await recordUserApprovalAction({
      targetUserId: target.id,
      reviewerUserId: req.user.id,
      action: 'ROLE_UPDATED',
      reason: `Role -> ${nextRole}, PHC -> ${matchedPhc?.id || 'Grid'}`,
    });

    await addAdminAuditLog({
      adminUserId: req.user.id,
      targetUserId: target.id,
      action: 'USER_ASSIGNMENT_UPDATED',
      details: { role: nextRole, phcId: matchedPhc?.id || null },
    });

    res.json({ ok: true, user: sanitizeUser(normalizeUserRecord(updated)) });
  } catch (err) {
    next(err);
  }
});

export default router;
