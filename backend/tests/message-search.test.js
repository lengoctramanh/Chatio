import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, beforeEach, test } from 'node:test';
import request from 'supertest';
import { app, pool, resetDatabase, insertUser, PASSWORD, sessionCookieFrom } from './helpers.js';

beforeEach(resetDatabase);
after(() => pool.end());

async function login(username, role = 'user') {
  const id = await insertUser({ username, role });
  const result = await request(app).post('/api/auth/login').send({ username, password: PASSWORD });
  assert.equal(result.status, 200);
  return { id, cookie: sessionCookieFrom(result), csrf: result.body.csrfToken };
}

const post = (u, url, body) => request(app).post(url).set('Cookie', u.cookie).set('X-CSRF-Token', u.csrf).send(body);
const search = (u, id, q, extra = {}) => request(app).get(`/api/conversations/${id}/messages/search`)
  .set('Cookie', u.cookie).query({ q, ...extra });

async function send(u, id, bodyText) {
  const result = await post(u, `/api/conversations/${id}/messages`, { bodyText, clientMsgId: randomUUID() });
  assert.equal(result.status, 201, JSON.stringify(result.body));
  return result.body.message;
}

test('GAP08 text search, case-insensitivity, literal wildcard, no duplicate pagination and invalid inputs', async () => {
  const a = await login('search_alice');
  const b = await login('search_bob');
  const outsider = await login('search_outside');
  const admin = await login('search_admin', 'admin');
  const direct = await post(a, '/api/conversations/direct', { peerUserId: b.id });
  assert.equal(direct.status, 201);
  const id = direct.body.conversation.id;
  const first = await send(a, id, 'Project alpha 100%');
  const second = await send(b, id, 'PROJECT beta');
  const third = await send(a, id, 'project gamma');
  await send(a, id, 'unrelated');

  const page = await search(b, id, 'project', { limit: 2 });
  assert.equal(page.status, 200, JSON.stringify(page.body));
  assert.equal(page.headers['cache-control'], 'no-store');
  assert.deepEqual(page.body.messages.map((m) => m.id), [third.id, second.id]);
  assert.equal(page.body.messages[0].senderUsername, 'search_alice');
  assert.equal(page.body.nextCursor, second.id);
  const next = await search(b, id, 'project', { limit: 2, before: page.body.nextCursor });
  assert.equal(next.status, 200);
  assert.deepEqual(next.body.messages.map((m) => m.id), [first.id]);
  assert.equal(next.body.nextCursor, null);

  const literal = await search(b, id, '%');
  assert.equal(literal.status, 200);
  assert.deepEqual(literal.body.messages.map((m) => m.id), [first.id]);
  const injection = await search(b, id, "' OR 1=1 --");
  assert.equal(injection.status, 200);
  assert.deepEqual(injection.body.messages, []);
  assert.equal((await search(b, id, '')).status, 400);
  assert.equal((await search(b, id, 'a'.repeat(101))).status, 400);
  assert.equal((await search(b, id, 'project', { limit: 101 })).status, 400);
  assert.equal((await search(b, id, 'project', { before: randomUUID() })).status, 400);
  assert.equal((await search(b, id, 'unrelated', { before: first.id })).status, 400);
  assert.equal((await search(outsider, id, 'project')).status, 403);
  assert.equal((await search(admin, id, 'project')).status, 403);
  assert.equal((await request(app).get(`/api/conversations/${id}/messages/search?q=project`)).status, 401);
});

test('GAP08 group search hides messages before joining and removes access after removal', async () => {
  const owner = await login('search_owner');
  const member = await login('search_member');
  const newcomer = await login('search_new');
  const group = await post(owner, '/api/conversations/groups', { name: 'Search group', memberIds: [member.id] });
  assert.equal(group.status, 201);
  const id = group.body.conversation.id;
  const old = await send(owner, id, 'keyword old');
  const added = await post(owner, `/api/conversations/${id}/members`, { userId: newcomer.id });
  assert.equal(added.status, 201);
  const current = await send(owner, id, 'keyword new');
  const visible = await search(newcomer, id, 'keyword');
  assert.equal(visible.status, 200);
  assert.deepEqual(visible.body.messages.map((m) => m.id), [current.id]);
  assert.equal((await search(newcomer, id, 'keyword', { before: old.id })).status, 400);
  const contextUrl = `/api/conversations/${id}/messages`;
  const oldContext = await request(app).get(contextUrl).set('Cookie', newcomer.cookie).query({ around: old.id });
  assert.equal(oldContext.status, 400);
  const visibleContext = await request(app).get(contextUrl).set('Cookie', newcomer.cookie).query({ around: current.id });
  assert.equal(visibleContext.status, 200);
  assert.deepEqual(visibleContext.body.messages.map((m) => m.id), [current.id]);

  const removed = await request(app).delete(`/api/conversations/${id}/members/${member.id}`)
    .set('Cookie', owner.cookie).set('X-CSRF-Token', owner.csrf);
  assert.equal(removed.status, 200);
  assert.equal((await search(member, id, 'keyword')).status, 403);
  assert.equal((await request(app).get(contextUrl).set('Cookie', member.cookie).query({ around: current.id })).status, 403);
  const readmitted = await post(owner, `/api/conversations/${id}/members`, { userId: member.id });
  assert.equal(readmitted.status, 201);
  const newest = await send(owner, id, 'keyword after rejoin');
  const rejoined = await search(member, id, 'keyword');
  assert.equal(rejoined.status, 200);
  assert.deepEqual(rejoined.body.messages.map((m) => m.id), [newest.id]);
});
