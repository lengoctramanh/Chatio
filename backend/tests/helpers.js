// Chuẩn bị môi trường test: dùng CSDL riêng (TEST_DATABASE_URL), chạy migration,
// rồi mới import app để pool kết nối đúng CSDL test.
import dotenv from 'dotenv';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

dotenv.config({ path: new URL('../../.env', import.meta.url), quiet: true });

const testUrl = process.env.TEST_DATABASE_URL;
if (!testUrl) {
  throw new Error('Chưa đặt TEST_DATABASE_URL trong .env (xem README, mục Kiểm thử)');
}
if (new URL(testUrl).pathname !== '/chatio_test') {
  throw new Error('TEST_DATABASE_URL phải trỏ đúng tới CSDL chatio_test');
}

process.env.DATABASE_URL = testUrl;
process.env.CSRF_SECRET ||= 'test-only-csrf-secret-at-least-32-characters';
process.env.COOKIE_SECURE = 'true';
process.env.ALLOWED_EMAIL_DOMAINS = 'example.com';
process.env.LOGIN_LIMIT_PER_ACCOUNT = '5';
process.env.LOGIN_LIMIT_PER_IP = '1000';

const { runner } = await import('node-pg-migrate');
await runner({
  databaseUrl: testUrl,
  dir: fileURLToPath(new URL('../database/migrations', import.meta.url)),
  direction: 'up',
  migrationsTable: 'pgmigrations',
  log: () => {},
});

const { app } = await import('../src/app.js');
const { pool } = await import('../src/db/pool.js');
const { hashPassword } = await import('../src/lib/passwords.js');
const { resetLoginLimiter } = await import('../src/lib/loginLimiter.js');
const { mailer } = await import('../src/services/mailer.js');
// Không gửi email ra ngoài khi chạy bộ kiểm thử.
mailer.sendMail = async () => {};

export { app, pool };

export const PASSWORD = 'correct-horse-battery-staple';

export const resetDatabase = async () => {
  const client = await pool.connect();

  try {
    const { rows } = await client.query('SELECT current_database()');

    if (rows[0].current_database !== 'chatio_test') {
      throw new Error('Chỉ được phép reset database chatio_test');
    }

    resetLoginLimiter();

    await client.query(
      'TRUNCATE audit_logs, sessions, users RESTART IDENTITY CASCADE'
    );
  } finally {
    client.release();
  }
};

/** Tạo user trực tiếp trong CSDL (bỏ qua API) để chuẩn bị dữ liệu test. */
export const insertUser = async ({
  username,
  role = 'user',
  status = 'active',
  mustChangePassword = false,
  password = PASSWORD,
  email = role === 'admin' ? `${username}@example.com` : `${randomUUID()}@example.com`,
  emailVerified = Boolean(email),
}) => {
  const { rows } = await pool.query(
    `INSERT INTO users (username, password_hash, global_role, status, must_change_password, email, email_verified_at)
     VALUES ($1, $2, $3, $4, $5, $6, CASE WHEN $7::boolean THEN now() ELSE NULL END) RETURNING id`,
    [username, await hashPassword(password), role, status, mustChangePassword, email, emailVerified]
  );
  return rows[0].id;
};

/** Lấy cookie phiên từ header Set-Cookie (dạng "chatio_sid=..."). */
export const sessionCookieFrom = (res) => {
  const header = [res.headers['set-cookie'] ?? []].flat().find((c) => c.startsWith('chatio_sid='));
  return header?.split(';')[0];
};
