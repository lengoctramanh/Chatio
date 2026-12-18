import assert from 'node:assert/strict';
import { after, beforeEach, test } from 'node:test';
import request from 'supertest';
import { app, pool, resetDatabase, insertUser, PASSWORD, sessionCookieFrom } from './helpers.js';
const { writeAudit } = await import('../src/lib/audit.js');

beforeEach(resetDatabase);
after(() => pool.end());

async function login(username, role = 'user') {
  const id = await insertUser({ username, role });
  const response = await request(app).post('/api/auth/login').send({ username, password: PASSWORD });
  assert.equal(response.status, 200);
  return { id, cookie: sessionCookieFrom(response), csrf: response.body.csrfToken };
}
const url = '/api/admin/audit-logs';
const get = (user, query = {}) => request(app).get(url).set('Cookie', user.cookie).query(query);

test('GAP09 only verified admin can read audit logs; reading is audited; logs are read-only', async () => {
  const admin = await login('audit_admin', 'admin');
  const user = await login('audit_user');
  assert.equal((await request(app).get(url)).status, 401);
  assert.equal((await get(user)).status, 403);
  const res = await get(admin, { eventType: 'LOGIN' });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.headers['cache-control'], 'no-store');
  assert.ok(res.body.logs.some((log) => log.actorUsername === 'audit_user'));
  assert.equal((await request(app).delete(url).set('Cookie', admin.cookie).set('X-CSRF-Token', admin.csrf)).status, 404);
  const view = await get(admin, { eventType: 'AUDIT_LOG_VIEW' });
  assert.ok(view.body.logs.some((log) => log.actorUserId === admin.id));
});

test('GAP09 filters, cursor pagination and metadata allowlist', async () => {
  const admin = await login('audit_admin', 'admin');
  const user = await login('audit_user');
  await writeAudit({
    actorUserId: user.id, eventType: 'GAP09_TEST', outcome: 'failure',
    metadata: { reason: 'test_reason', password: 'DO_NOT_EXPOSE', path: '/reset-password?token=DO_NOT_EXPOSE' },
  });
  // Simulate an old log written before the metadata allowlist existed.
  await pool.query(
    'INSERT INTO audit_logs(actor_user_id,event_type,outcome,metadata_redacted) VALUES ($1,$2,$3,$4)',
    [user.id, 'GAP09_TEST', 'failure', JSON.stringify({ reason: 'old_reason', token: 'DO_NOT_EXPOSE', path: '/?token=DO_NOT_EXPOSE' })]
  );
  const filters = { eventType: 'GAP09_TEST', outcome: 'failure', username: 'AUDIT_USER', limit: 1 };
  const first = await get(admin, filters);
  assert.equal(first.status, 200, JSON.stringify(first.body));
  assert.equal(first.body.logs.length, 1);
  assert.equal(first.body.logs[0].metadata.reason, 'old_reason');
  assert.ok(first.body.nextCursor);
  assert.ok(!JSON.stringify(first.body).includes('DO_NOT_EXPOSE'));
  const next = await get(admin, { ...filters, before: first.body.nextCursor });
  assert.equal(next.status, 200);
  assert.equal(next.body.logs[0].metadata.reason, 'test_reason');
  assert.equal(next.body.nextCursor, null);
  assert.ok(!JSON.stringify(next.body).includes('DO_NOT_EXPOSE'));
  assert.equal((await get(admin, { before: '9999999999999999999' })).status, 400);
  assert.equal((await get(admin, { limit: 101 })).status, 400);
  assert.equal((await get(admin, { outcome: 'unknown' })).status, 400);
  assert.equal((await get(admin, { eventType: "' OR 1=1 --" })).status, 400);
  assert.equal((await get(admin, { from: 'invalid' })).status, 400);
});
