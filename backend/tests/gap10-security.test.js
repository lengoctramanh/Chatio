import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import request from 'supertest';
import { app, pool } from './helpers.js';
import { checkPermissions } from '../src/db/checkPermissions.js';

after(() => pool.end());

test('API security headers and minimal database health response', async () => {
  for (const endpoint of ['/api/health', '/api/db-health', '/api/nonexistent']) {
    const res = await request(app).get(endpoint);
    assert.equal(res.headers['x-powered-by'], undefined);
    assert.equal(res.headers['cache-control'], 'no-store');
    assert.equal(res.headers['x-content-type-options'], 'nosniff');
    assert.equal(res.headers['x-frame-options'], 'DENY');
    assert.equal(res.headers['referrer-policy'], 'no-referrer');
    assert.match(res.headers['content-security-policy'], /frame-ancestors 'none'/);
    if (endpoint === '/api/db-health') {
      assert.equal(res.status, 200);
      assert.deepEqual(res.body, { status: 'ok' });
    }
  }
});

test('database runtime role cannot alter existing audit logs or user roles', async (t) => {
  const { rows: [exists] } = await pool.query("SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='chatio_app') AS present");
  if (!exists.present) return t.skip('chatio_app is not installed in the test cluster; run the live permission check');
  assert.deepEqual(await checkPermissions(pool), []);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SET LOCAL ROLE chatio_app');
    for (const sql of [
      "UPDATE public.audit_logs SET event_type = 'modified' WHERE FALSE",
      'DELETE FROM public.audit_logs WHERE FALSE',
      "UPDATE public.users SET global_role = 'admin' WHERE FALSE",
    ]) {
      await client.query('SAVEPOINT permission_check');
      await assert.rejects(client.query(sql), { code: '42501' });
      await client.query('ROLLBACK TO SAVEPOINT permission_check');
    }
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
});
