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
import { listAuditLogs } from '../services/auditLog.js';
import { ChatError } from '../services/chatErrors.js';
import { sendError } from '../lib/httpError.js';
import { revokeAllUserSessions } from '../lib/sessions.js';
import { invalidateResetTokens } from '../services/passwordRecovery.js';
import { disconnectRevokedUserSockets } from '../realtime/socketServer.js';
import { isUuid } from '../services/chatErrors.js';
import { normalizeCorporateEmail } from '../lib/emailAddress.js';
import { mailer } from '../services/mailer.js';
import {
  hashPassword,
  validateNewPassword,
} from '../lib/passwords.js';

export const adminRouter = Router();

adminRouter.use(requireAuth, requireRole('admin'));

// The router's verified-session and admin-role middleware applies here.
adminRouter.get('/audit-logs', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const result = await listAuditLogs({ query: req.query, actorUserId: req.user.id, ip: req.ip });
    return res.json(result);
  } catch (error) {
    if (error instanceof ChatError) return sendError(res, error.status, error.code, error.message);
    throw error;
  }
});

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
  '/users/:id/email',
  requireCsrf,
  requireJsonBody,
  async (req, res) => {
    const { id } = req.params;
    const email = normalizeCorporateEmail(req.body?.email);
    if (!isUuid(id) || !email) {
      return sendError(res, 400, 'VALIDATION_ERROR', 'ID hoặc email doanh nghiệp không hợp lệ');
    }

    let result;
    try {
      result = await withTransaction(async (client) => {
        const { rows: [user] } = await client.query(
          `SELECT id, email, email_verified_at FROM users
           WHERE id = $1 AND global_role = 'user' FOR UPDATE`, [id]
        );
        if (!user) return { status: 'not_found' };
        if (user.email?.toLowerCase() === email) return { status: 'unchanged' };

        await client.query(
          `UPDATE users SET email = $2, email_verified_at = NULL, updated_at = now()
           WHERE id = $1`, [id, email]
        );
        await client.query(
          `UPDATE email_verification_tokens SET used_at = now()
           WHERE user_id = $1 AND used_at IS NULL`, [id]
        );
        await invalidateResetTokens(id, client);
        await revokeAllUserSessions(id, client);
        await writeAudit({
          actorUserId: req.user.id,
          eventType: 'ADMIN_EMAIL_CHANGE',
          outcome: 'success',
          ip: req.ip,
          metadata: { targetUserId: id },
        }, client);
        return { status: 'success', oldEmail: user.email_verified_at ? user.email : null };
      });
    } catch (error) {
      if (error.code === '23505' && error.constraint === 'users_email_unique_idx') {
        return sendError(res, 409, 'EMAIL_TAKEN', 'Email đã được sử dụng');
      }
      throw error;
    }

    if (result.status === 'not_found') {
      return sendError(res, 404, 'USER_NOT_FOUND', 'Không tìm thấy tài khoản người dùng');
    }
    if (result.status === 'unchanged') {
      return sendError(res, 400, 'EMAIL_UNCHANGED', 'Email mới phải khác email hiện tại');
    }

    await disconnectRevokedUserSockets(req.app, id);
    if (result.oldEmail) {
      try {
        await mailer.sendMail({
          to: result.oldEmail,
          subject: 'Cảnh báo bảo mật Chatio',
          text: 'Quản trị viên đã cập nhật email tài khoản Chatio. Nếu không biết về thay đổi này, hãy liên hệ bộ phận IT.',
        });
      } catch {
        console.error('Không gửi được cảnh báo cập nhật email');
      }
    }
    return res.json({ message: 'Đã cập nhật email. Người dùng cần đăng nhập lại và xác minh email mới.' });
  }
);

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