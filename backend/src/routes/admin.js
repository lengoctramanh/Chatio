import { Router } from 'express';
import {
  requireAuth,
  requireRole,
  requireCsrf,
} from '../middleware/auth.js';

import { requireJsonBody } from '../middleware/sameOrigin.js';
import { countRemainingRecoveryCodes } from '../services/adminRecovery.js';
import { listUsersForAdmin } from '../models/user.js';
import { withTransaction } from '../db/pool.js';
import { writeAudit } from '../lib/audit.js';
import { sendError } from '../lib/httpError.js';
import { revokeAllUserSessions } from '../lib/sessions.js';
import { invalidateResetTokens } from '../services/passwordRecovery.js';
import { disconnectRevokedUserSockets } from '../realtime/socketServer.js';
import { isUuid } from '../services/chatErrors.js';
import {
  hashPassword,
  validateNewPassword,
} from '../lib/passwords.js';

export const adminRouter = Router();

adminRouter.use(requireAuth, requireRole('admin'));

adminRouter.get('/ping', (req, res) => {
  res.json({
    status: 'ok',
    admin: req.user.username,
  });
});

adminRouter.get('/recovery-codes/status', async (req, res) => {
  const remaining = await countRemainingRecoveryCodes(req.user.id);

  res.set('Cache-Control', 'no-store');

  return res.json({
    remaining,
    needsSetup: remaining === 0,
    warning: remaining <= 2
      ? 'Số mã khôi phục còn ít hoặc chưa được thiết lập. Vui lòng tạo bộ mã mới.'
      : null,
  });
});

adminRouter.get('/users', async (req, res) => {
  const users = await listUsersForAdmin();

  res.set('Cache-Control', 'no-store');

  return res.json({ users });
});

adminRouter.patch(
  '/users/:id/status',
  requireCsrf,
  requireJsonBody,
  async (req, res) => {
    const { id } = req.params;
    const { status } = req.body ?? {};

    if (
      !isUuid(id) ||
      !['active', 'locked'].includes(status)
    ) {
      return sendError(
        res, 400, 'VALIDATION_ERROR',
        'ID hoặc trạng thái không hợp lệ'
      );
    }

    const user = await withTransaction(async (client) => {
      const { rows } = await client.query(
        `UPDATE users
         SET status = $2, updated_at = now()
         WHERE id = $1 AND global_role = 'user'
         RETURNING id, username, status`,
        [id, status]
      );

      if (!rows.length) return null;

      if (status === 'locked') {
        await revokeAllUserSessions(id, client);
        await invalidateResetTokens(id, client);
      }

      await writeAudit({
        actorUserId: req.user.id,
        eventType: status === 'locked'
          ? 'ACCOUNT_LOCK'
          : 'ACCOUNT_UNLOCK',
        outcome: 'success',
        ip: req.ip,
        metadata: { targetUserId: id },
      }, client);

      return rows[0];
    });

    if (!user) {
      return sendError(
        res, 404, 'USER_NOT_FOUND',
        'Không tìm thấy tài khoản người dùng'
      );
    }

    if (status === 'locked') {
      try {
        await disconnectRevokedUserSockets(req.app, id);
      } catch {
        console.error('Không thể ngắt socket của tài khoản');
      }
    }

    return res.json({ user });
  }
);

adminRouter.post(
  '/users/:id/reset-password',
  requireCsrf,
  requireJsonBody,
  async (req, res) => {
    const { id } = req.params;
    const { newPassword } = req.body ?? {};

    if (!isUuid(id)) {
      return sendError(
        res, 400, 'VALIDATION_ERROR',
        'ID không hợp lệ'
      );
    }

    const passwordError = validateNewPassword(newPassword);

    if (passwordError) {
      return sendError(
        res, 400, 'VALIDATION_ERROR',
        passwordError
      );
    }

    const passwordHash = await hashPassword(newPassword);

    const changed = await withTransaction(async (client) => {
      const { rowCount } = await client.query(
        `UPDATE users
         SET password_hash = $2,
             must_change_password = TRUE,
             updated_at = now()
         WHERE id = $1 AND global_role = 'user'`,
        [id, passwordHash]
      );

      if (!rowCount) return false;

      await revokeAllUserSessions(id, client);
      await invalidateResetTokens(id, client);

      await writeAudit({
        actorUserId: req.user.id,
        eventType: 'ADMIN_PASSWORD_RESET',
        outcome: 'success',
        ip: req.ip,
        metadata: { targetUserId: id },
      }, client);

      return true;
    });

    if (!changed) {
      return sendError(
        res, 404, 'USER_NOT_FOUND',
        'Không tìm thấy tài khoản người dùng'
      );
    }

    try {
      await disconnectRevokedUserSockets(req.app, id);
    } catch {
      console.error('Không thể ngắt socket của tài khoản');
    }

    return res.json({
      message: 'Đã cấp lại mật khẩu tạm thành công',
    });
  }
);

adminRouter.post(
  '/users/:id/revoke-sessions',
  requireCsrf,
  async (req, res) => {
    const { id } = req.params;

    if (!isUuid(id)) {
      return sendError(
        res, 400, 'VALIDATION_ERROR',
        'ID không hợp lệ'
      );
    }

    const revoked = await withTransaction(async (client) => {
      const { rowCount } = await client.query(
        `SELECT id FROM users
         WHERE id = $1 AND global_role = 'user'
         FOR UPDATE`,
        [id]
      );

      if (!rowCount) return null;

      const count = await revokeAllUserSessions(id, client);

      await writeAudit({
        actorUserId: req.user.id,
        eventType: 'SESSIONS_REVOKED',
        outcome: 'success',
        ip: req.ip,
        metadata: { targetUserId: id },
      }, client);

      return count;
    });

    if (revoked === null) {
      return sendError(
        res, 404, 'USER_NOT_FOUND',
        'Không tìm thấy tài khoản người dùng'
      );
    }

    try {
      await disconnectRevokedUserSockets(req.app, id);
    } catch {
      console.error('Không thể ngắt socket');
    }

    return res.json({
      revoked,
      message: 'Đã thu hồi các phiên đăng nhập',
    });
  }
);