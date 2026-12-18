import assert from 'node:assert/strict';
import { after, beforeEach, test } from 'node:test';
import request from 'supertest';
import { app, pool, insertUser, resetDatabase, sessionCookieFrom, PASSWORD } from './helpers.js';
import { generateToken, hashToken } from '../src/lib/emailTokens.js';
import { resetRecoveryLimiter } from '../src/lib/recoveryLimiter.js';

beforeEach(async () => {
  resetRecoveryLimiter();
  await resetDatabase();
});
after(() => pool.end());

async function login(username) {
  const res = await request(app).post('/api/auth/login').send({ username, password: PASSWORD });
  assert.equal(res.status, 200);
  return { Cookie: sessionCookieFrom(res), 'X-CSRF-Token': res.body.csrfToken };
}

test('Admin phải cung cấp email thuộc miền doanh nghiệp', async () => {
  await insertUser({ username: 'admin', role: 'admin' });
  const headers = await login('admin');
  const data = { username: 'alice', password: PASSWORD };
  assert.equal((await request(app).post('/api/auth/register').set(headers).send(data)).status, 400);
  assert.equal((await request(app).post('/api/auth/register').set(headers).send({ ...data, email: 'alice@gmail.com' })).status, 400);
  const ok = await request(app).post('/api/auth/register').set(headers).send({ ...data, email: 'alice@example.com' });
  assert.equal(ok.status, 201);
  assert.equal(ok.body.user.emailVerified, false);
  assert.equal(ok.body.user.mustChangePassword, true);
});

test('User chưa xác minh chỉ được xác minh chứ không được vào chat hay đổi email', async () => {
  const id = await insertUser({ username: 'alice', email: 'alice@example.com', emailVerified: false });
  const headers = await login('alice');
  const denied = await request(app).get('/api/users').set(headers);
  assert.equal(denied.status, 403);
  assert.equal(denied.body.error.code, 'EMAIL_VERIFICATION_REQUIRED');
  assert.equal((await request(app).post('/api/auth/email/change').set(headers).send({ newEmail: 'other@example.com', currentPassword: PASSWORD })).status, 403);
  const token = generateToken();
  await pool.query(
    `INSERT INTO email_verification_tokens (user_id,email,token_hash,expires_at)
     VALUES ($1,$2,$3,now()+interval '15 minutes')`, [id, 'alice@example.com', hashToken(token)]
  );
  assert.equal((await request(app).post('/api/auth/email/verify').set(headers).send({ token })).status, 200);
  assert.equal((await request(app).get('/api/users').set(headers)).status, 200);
});

test('Phải đổi mật khẩu khởi tạo trước khi xác minh email', async () => {
  await insertUser({ username: 'newbie', mustChangePassword: true, emailVerified: false });
  const headers = await login('newbie');
  const res = await request(app).post('/api/auth/email/send-verification').set(headers).send({});
  assert.equal(res.status, 403);
  assert.equal(res.body.error.code, 'PASSWORD_CHANGE_REQUIRED');
});

test('Admin cập nhật email thu hồi phiên và hủy xác minh cũ', async () => {
  await insertUser({ username: 'admin', role: 'admin' });
  const id = await insertUser({ username: 'alice', email: 'alice@example.com' });
  const userHeaders = await login('alice');
  const adminHeaders = await login('admin');
  assert.equal((await request(app).patch(`/api/admin/users/${id}/email`).set(userHeaders).send({ email: 'new@example.com' })).status, 403);
  assert.equal((await request(app).patch(`/api/admin/users/${id}/email`).set(adminHeaders).send({ email: 'new@example.com' })).status, 200);
  assert.equal((await request(app).get('/api/auth/me').set(userHeaders)).status, 401);
  const { rows: [row] } = await pool.query('SELECT email,email_verified_at FROM users WHERE id=$1', [id]);
  assert.equal(row.email, 'new@example.com');
  assert.equal(row.email_verified_at, null);
  assert.equal((await request(app).get('/api/users').set(await login('alice'))).status, 403);
});

test('Tài khoản cũ không email vẫn đăng nhập được để hoàn thiện nhưng bị chặn chat', async () => {
  await insertUser({ username: 'legacy', email: null });
  const headers = await login('legacy');
  assert.equal((await request(app).get('/api/auth/me').set(headers)).status, 200);
  assert.equal((await request(app).get('/api/users').set(headers)).status, 403);
});

test('Admin có email phải nhập đúng email và mật khẩu hiện tại khi tự đổi email', async () => {
  await insertUser({ username: 'admin', role: 'admin', email: 'admin@example.com' });
  const headers = await login('admin');
  const data = { newEmail: 'admin-new@example.com', currentPassword: PASSWORD };
  assert.equal((await request(app).post('/api/auth/email/change').set(headers).send(data)).status, 403);
  assert.equal((await request(app).post('/api/auth/email/change').set(headers).send({ ...data, currentEmail: 'wrong@example.com' })).status, 403);
  assert.equal((await request(app).post('/api/auth/email/change').set(headers).send({ ...data, currentEmail: 'admin@example.com', currentPassword: 'wrong-password-123' })).status, 403);
  resetRecoveryLimiter();
  assert.equal((await request(app).post('/api/auth/email/change').set(headers).send({ ...data, currentEmail: 'ADMIN@example.com' })).status, 200);
  assert.equal((await request(app).get('/api/auth/me').set(headers)).status, 401);
});

test('Admin tự đổi mật khẩu cần đúng email hiện tại nếu đã thiết lập', async () => {
  await insertUser({ username: 'admin', role: 'admin', email: 'admin@example.com' });
  const headers = await login('admin');
  const data = { currentPassword: PASSWORD, newPassword: 'a-new-admin-password-123' };
  assert.equal((await request(app).post('/api/auth/change-password').set(headers).send(data)).status, 400);
  assert.equal((await request(app).post('/api/auth/change-password').set(headers).send({ ...data, currentEmail: 'admin@example.com' })).status, 200);
  assert.equal((await request(app).get('/api/auth/me').set(headers)).status, 401);
});
