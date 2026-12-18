import { after, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

import {
  app,
  pool,
  insertUser,
  resetDatabase,
  sessionCookieFrom,
  PASSWORD,
} from './helpers.js';
import { createFakeMailer } from './fakeMailer.js';
import { config } from '../src/config.js';
import { generateToken, hashToken } from '../src/lib/emailTokens.js';
import { resetRecoveryLimiter } from '../src/lib/recoveryLimiter.js';
import { countRemainingRecoveryCodes, regenerateRecoveryCodes } from '../src/services/adminRecovery.js';
import { mailer } from '../src/services/mailer.js';
import { requestPasswordReset } from '../src/services/passwordRecovery.js';

const NEW_PASSWORD = 'task5b-new-test-password-2026';
const originalSendMail = mailer.sendMail;

describe('Task 5B: Reset password API', () => {
  let inbox;

  beforeEach(async () => {
    await resetDatabase();
    resetRecoveryLimiter();
    inbox = createFakeMailer();
    mailer.sendMail = inbox.sendMail;
  });

  after(async () => {
    mailer.sendMail = originalSendMail;
    await pool.end();
  });

  async function createVerifiedAccount(role = 'user') {
    const username = role === 'admin' ? 'reset_admin' : 'reset_user';
    const email = `${username}@example.com`;
    const id = await insertUser({ username, role });

    await pool.query(
      `UPDATE users
       SET email = $2, email_verified_at = now()
       WHERE id = $1`,
      [id, email]
    );

    return { id, username, email };
  }

  async function issueResetToken(account) {
    const previousCount = inbox.messages.length;

    await requestPasswordReset({
      usernameOrEmail: account.username,
      ip: '127.0.0.1',
      emailMailer: inbox,
    });

    assert.equal(inbox.messages.length, previousCount + 1);
    const message = inbox.messages.at(-1);
    assert.equal(message.to, account.email);

    const linkText = message.text.match(/https:\/\/\S+/)?.[0];
    assert.ok(linkText, 'Email reset phải có link HTTPS');

    const link = new URL(linkText);
    assert.equal(link.origin, new URL(config.appPublicUrl).origin);
    assert.equal(link.pathname, '/reset-password');

    const token = link.searchParams.get('token');
    assert.ok(token, 'Link reset phải chứa token');
    return token;
  }

  function reset(token, recoveryCode) {
    const body = { token, newPassword: NEW_PASSWORD };
    if (recoveryCode !== undefined) body.recoveryCode = recoveryCode;

    return request(app).post('/api/auth/reset-password').send(body);
  }

  function options(token) {
    return request(app).post('/api/auth/reset-password/options').send({ token });
  }

  function login(username, password) {
    return request(app).post('/api/auth/login').send({ username, password });
  }

  function assertResetRejected(response) {
    assert.equal(response.status, 400);
    assert.equal(response.body.error?.code, 'INVALID_RESET_CREDENTIALS');
  }

  it('Từ chối token không tồn tại', async () => {
    await createVerifiedAccount();
    assertResetRejected(await reset(generateToken()));
  });

  it('Chỉ yêu cầu mã khôi phục với liên kết reset của admin', async () => {
    const normalUser = await createVerifiedAccount();
    const userToken = await issueResetToken(normalUser);
    assert.deepEqual((await options(userToken)).body, { requiresRecoveryCode: false });

    const admin = await createVerifiedAccount('admin');
    const adminToken = await issueResetToken(admin);
    assert.deepEqual((await options(adminToken)).body, { requiresRecoveryCode: true });

    assert.equal((await options(generateToken())).status, 400);
    assert.equal((await reset(userToken)).status, 200);
    assert.equal((await options(userToken)).status, 400);
  });

  it('Từ chối token hết hạn', async () => {
    const user = await createVerifiedAccount();
    const token = await issueResetToken(user);

    await pool.query(
      `UPDATE password_reset_tokens
       SET created_at = now() - interval '2 hours',
           expires_at = now() - interval '1 hour'
       WHERE token_hash = $1`,
      [hashToken(token)]
    );

    assertResetRejected(await reset(token));
  });

  it('Từ chối token đã dùng', async () => {
    const user = await createVerifiedAccount();
    const token = await issueResetToken(user);

    assert.equal((await reset(token)).status, 200);
    assertResetRejected(await reset(token));
  });

  it('Token mới vô hiệu hóa token cũ', async () => {
    const user = await createVerifiedAccount();
    const oldToken = await issueResetToken(user);
    const newToken = await issueResetToken(user);

    assertResetRejected(await reset(oldToken));
    assert.equal((await reset(newToken)).status, 200);
  });

  it('Hai request đồng thời dùng cùng token chỉ có một request thành công', async () => {
    const user = await createVerifiedAccount();
    const token = await issueResetToken(user);

    const responses = await Promise.all([reset(token), reset(token)]);
    assert.deepEqual(responses.map(({ status }) => status).sort(), [200, 400]);
    assertResetRejected(responses.find(({ status }) => status === 400));
  });

  it('Admin cần mã khôi phục hợp lệ bên cạnh token email', async () => {
    const admin = await createVerifiedAccount('admin');
    const codes = await regenerateRecoveryCodes({
      userId: admin.id,
      currentPassword: PASSWORD,
      emailMailer: inbox,
    });
    assert.equal(codes?.length, 10);

    const token = await issueResetToken(admin);
    const wrongCode = generateToken().replace(/[^a-f0-9]/g, '').padEnd(32, '0').slice(0, 32);

    assertResetRejected(await reset(token));
    assertResetRejected(await reset(token, wrongCode));
    assert.equal(await countRemainingRecoveryCodes(admin.id), 10);

    assert.equal((await reset(token, codes[0])).status, 200);
    assert.equal(await countRemainingRecoveryCodes(admin.id), 9);
  });

  it('Từ chối mã admin đã dùng dù token email mới còn hiệu lực', async () => {
    const admin = await createVerifiedAccount('admin');
    const codes = await regenerateRecoveryCodes({
      userId: admin.id,
      currentPassword: PASSWORD,
      emailMailer: inbox,
    });
    assert.equal(codes?.length, 10);

    const firstToken = await issueResetToken(admin);
    assert.equal((await reset(firstToken, codes[0])).status, 200);

    const secondToken = await issueResetToken(admin);
    assertResetRejected(await reset(secondToken, codes[0]));
    assert.equal(await countRemainingRecoveryCodes(admin.id), 9);
  });

  it('Reset thu hồi mọi phiên và không tự đăng nhập', async () => {
    const user = await createVerifiedAccount();
    const firstLogin = await login(user.username, PASSWORD);
    const secondLogin = await login(user.username, PASSWORD);

    assert.equal(firstLogin.status, 200);
    assert.equal(secondLogin.status, 200);

    const cookies = [sessionCookieFrom(firstLogin), sessionCookieFrom(secondLogin)];
    assert.ok(cookies.every(Boolean));
    assert.ok(cookies[0] !== cookies[1], 'Phải có hai phiên riêng');

    const token = await issueResetToken(user);
    const response = await reset(token);

    assert.equal(response.status, 200);
    assert.equal(response.headers['set-cookie'], undefined);
    assert.equal(response.body.csrfToken, undefined);
    assert.ok(!response.text.includes(token), 'API reset không được trả token');

    for (const cookie of cookies) {
      const sessionCheck = await request(app).get('/api/auth/me').set('Cookie', cookie);
      assert.equal(sessionCheck.status, 401);
    }

    assert.equal((await login(user.username, PASSWORD)).status, 401);
    assert.equal((await login(user.username, NEW_PASSWORD)).status, 200);
  });
});
