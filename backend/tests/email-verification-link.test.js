import { after, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { app, pool, resetDatabase, insertUser, PASSWORD, sessionCookieFrom } from './helpers.js';
import { generateToken, hashToken } from '../src/lib/emailTokens.js';
import { resetRecoveryLimiter } from '../src/lib/recoveryLimiter.js';

const addLink = async (userId, email) => {
  const token = generateToken();
  await pool.query(
    `INSERT INTO email_verification_tokens (user_id, email, token_hash, expires_at)
     VALUES ($1, $2, $3, now() + interval '15 minutes')`,
    [userId, email, hashToken(token)]
  );
  return token;
};

describe('Email link after first password change', () => {
  beforeEach(async () => {
    resetRecoveryLimiter();
    await resetDatabase();
  });

  it('verifies a user without a session, revokes old sessions and requires a new login', async () => {
    const email = 'newuser@example.com';
    const newPassword = 'new-password-for-demo-2026';
    const id = await insertUser({ username: 'newuser', email, emailVerified: false, mustChangePassword: true });
    const login = await request(app).post('/api/auth/login').send({ username: 'newuser', password: PASSWORD });
    assert.equal(login.status, 200);
    const firstChange = await request(app).post('/api/auth/change-password')
      .set('Cookie', sessionCookieFrom(login))
      .set('X-CSRF-Token', login.body.csrfToken)
      .send({ currentPassword: PASSWORD, newPassword });
    assert.equal(firstChange.status, 200);
    const relogin = await request(app).post('/api/auth/login').send({ username: 'newuser', password: newPassword });
    assert.equal(relogin.status, 200);
    const cookie = sessionCookieFrom(relogin);
    const token = await addLink(id, email);

    const verified = await request(app).post('/api/auth/email/verify-link').send({ token });
    assert.equal(verified.status, 200);
    assert.equal(verified.body.recoveryCodes, undefined);
    assert.equal((await request(app).get('/api/auth/me').set('Cookie', cookie)).status, 401);
    assert.equal((await request(app).post('/api/auth/email/verify-link').send({ token })).status, 400);
    assert.equal((await request(app).post('/api/auth/login').send({ username: 'newuser', password: newPassword })).status, 200);
  });

  it('rejects admin links and users who still need to change the initial password', async () => {
    const adminId = await insertUser({ username: 'adminlink', role: 'admin', emailVerified: false });
    const pendingId = await insertUser({ username: 'pendinglink', mustChangePassword: true, emailVerified: false });
    const adminToken = await addLink(adminId, 'adminlink@example.com');
    const pendingEmail = (await pool.query('SELECT email FROM users WHERE id = $1', [pendingId])).rows[0].email;
    const pendingToken = await addLink(pendingId, pendingEmail);

    assert.equal((await request(app).post('/api/auth/email/verify-link').send({ token: adminToken })).status, 400);
    assert.equal((await request(app).post('/api/auth/email/verify-link').send({ token: pendingToken })).status, 400);
  });
});

after(async () => { await pool.end(); });
