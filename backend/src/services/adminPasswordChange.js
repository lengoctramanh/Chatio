import { config } from '../config.js';
import { pool, withTransaction } from '../db/pool.js';
import { generateToken, hashToken } from '../lib/emailTokens.js';
import { revokeAllUserSessions } from '../lib/sessions.js';
import { writeAudit } from '../lib/audit.js';
import { updatePasswordHash } from '../models/user.js';
import { invalidateResetTokens } from './passwordRecovery.js';
import { mailer } from './mailer.js';

export async function requestAdminPasswordChange({ userId, sessionId, expectedHash, newHash, ip }) {
  const token = generateToken();
  const tokenHash = hashToken(token);
  const email = await withTransaction(async (client) => {
    const { rows: [user] } = await client.query(
      `SELECT email, email_verified_at, password_hash, global_role, status, must_change_password
       FROM users WHERE id=$1 FOR UPDATE`, [userId]
    );
    if (!user || user.status !== 'active' || user.global_role !== 'admin' ||
        user.must_change_password || !user.email || !user.email_verified_at ||
        user.password_hash !== expectedHash) return null;
    const { rowCount } = await client.query(
      `SELECT 1 FROM sessions WHERE id=$1 AND user_id=$2 AND revoked_at IS NULL
       AND expires_at > now()`, [sessionId, userId]
    );
    if (!rowCount) return null;
    await client.query(
      `INSERT INTO admin_password_change_requests
        (user_id, session_id, email, token_hash, password_fingerprint, new_password_hash, expires_at)
       VALUES ($1,$2,$3,$4,$5,$6,now()+interval '15 minutes')
       ON CONFLICT (user_id) DO UPDATE SET session_id=EXCLUDED.session_id,
        email=EXCLUDED.email, token_hash=EXCLUDED.token_hash,
        password_fingerprint=EXCLUDED.password_fingerprint,
        new_password_hash=EXCLUDED.new_password_hash, expires_at=EXCLUDED.expires_at`,
      [userId, sessionId, user.email, tokenHash, hashToken(expectedHash), newHash]
    );
    await writeAudit({
      actorUserId: userId, eventType: 'ADMIN_PASSWORD_CHANGE_REQUEST',
      outcome: 'success', ip,
    }, client);
    return user.email;
  });
  if (!email) return 'denied';

  const url = new URL('/confirm-password-change', config.appPublicUrl);
  url.searchParams.set('token', token);
  try {
    await mailer.sendMail({
      to: email,
      subject: 'Xác nhận đổi mật khẩu Admin Chatio',
      text: `Liên kết xác nhận có hiệu lực 15 phút:
${url}
Nếu bạn không yêu cầu, hãy bỏ qua email này. Mật khẩu hiện tại chưa thay đổi.`,
    });
    return 'pending';
  } catch {
    await pool.query(
      'DELETE FROM admin_password_change_requests WHERE user_id=$1 AND token_hash=$2',
      [userId, tokenHash]
    );
    return 'mail_failed';
  }
}

export async function confirmAdminPasswordChange({ userId, token, ip }) {
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const tokenHash = hashToken(token);
  return withTransaction(async (client) => {
    const { rows: [user] } = await client.query(
      `SELECT email, email_verified_at, password_hash, global_role, status, must_change_password
       FROM users WHERE id=$1 FOR UPDATE`, [userId]
    );
    if (!user || user.status !== 'active' || user.global_role !== 'admin' ||
        user.must_change_password || !user.email || !user.email_verified_at) return null;
    const { rows: [pending] } = await client.query(
      `SELECT p.email,p.new_password_hash,p.password_fingerprint
       FROM admin_password_change_requests p JOIN sessions s ON s.id=p.session_id
       WHERE p.user_id=$1 AND p.token_hash=$2 AND p.expires_at > clock_timestamp()
       AND s.user_id=$1 AND s.revoked_at IS NULL AND s.expires_at > clock_timestamp()
       FOR UPDATE OF p`, [userId, tokenHash]
    );
    if (!pending || pending.email !== user.email ||
        pending.password_fingerprint !== hashToken(user.password_hash)) return null;
    await client.query('DELETE FROM admin_password_change_requests WHERE user_id=$1', [userId]);
    await updatePasswordHash(userId, pending.new_password_hash, { mustChangePassword: false }, client);
    await revokeAllUserSessions(userId, client);
    await invalidateResetTokens(userId, client);
    await writeAudit({ actorUserId: userId, eventType: 'PASSWORD_CHANGE', outcome: 'success', ip }, client);
    return user.email;
  });
}
