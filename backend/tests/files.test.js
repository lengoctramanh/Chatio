import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readdir, unlink, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import request from 'supertest';
import { app, pool, resetDatabase, insertUser, PASSWORD, sessionCookieFrom } from './helpers.js';

let directory;
before(async () => {
  directory = await mkdtemp(join(tmpdir(), 'chatio-files-test-'));
  process.env.CHATIO_UPLOAD_DIR = directory;
});
beforeEach(async () => resetDatabase());
after(async () => {
  await pool.end();
  if (directory) {
    for (const entry of await readdir(directory)) await unlink(join(directory, entry));
    await rmdir(directory);
  }
});

async function login(username) {
  const id = await insertUser({ username });
  const res = await request(app).post('/api/auth/login').send({ username, password: PASSWORD });
  assert.equal(res.status, 200);
  return { id, cookie: sessionCookieFrom(res), csrf: res.body.csrfToken };
}

test('GAP07 file upload, replay, history, authorized download, outsider denial and audit', async () => {
  const a = await login('file_alice');
  const b = await login('file_bob');
  const outsider = await login('file_outside');
  const direct = await request(app).post('/api/conversations/direct').set('Cookie', a.cookie)
    .set('X-CSRF-Token', a.csrf).send({ peerUserId: b.id });
  assert.equal(direct.status, 201);
  const id = direct.body.conversation.id;
  const clientMsgId = randomUUID();
  const upload = (body, name = 'note.txt') => request(app).post(`/api/conversations/${id}/files`)
    .set('Cookie', a.cookie).set('X-CSRF-Token', a.csrf).set('Content-Type', 'application/octet-stream')
    .set('X-File-Name', encodeURIComponent(name)).set('X-Client-Msg-Id', clientMsgId).send(Buffer.from(body));
  const sent = await upload('hello');
  assert.equal(sent.status, 201, JSON.stringify(sent.body));
  const file = sent.body.message.attachments[0];
  assert.equal(file.originalName, 'note.txt');
  assert.equal(file.sizeBytes, 5);
  assert.equal(file.storageKey, undefined);
  const replay = await upload('hello');
  assert.equal(replay.status, 200);
  assert.equal(replay.body.message.id, sent.body.message.id);
  assert.equal((await upload('other')).status, 409);
  assert.equal((await upload('bad', 'fake.png')).status, 415);
  const history = await request(app).get(`/api/conversations/${id}/messages`).set('Cookie', b.cookie);
  assert.equal(history.status, 200);
  assert.equal(history.body.messages[0].attachments[0].id, file.id);
  const download = await request(app).get(file.downloadUrl).set('Cookie', b.cookie);
  assert.equal(download.status, 200);
  assert.equal(download.body.toString(), 'hello');
  assert.match(download.headers['content-disposition'], /^attachment/);
  assert.equal((await request(app).get(file.downloadUrl).set('Cookie', outsider.cookie)).status, 404);
  assert.equal((await request(app).get(file.downloadUrl)).status, 401);
  const { rows } = await pool.query("SELECT event_type FROM audit_logs WHERE outcome = 'success' AND event_type IN ('FILE_UPLOAD','FILE_DOWNLOAD')");
  assert.equal(rows.filter((row) => row.event_type === 'FILE_UPLOAD').length, 1);
  assert.equal(rows.filter((row) => row.event_type === 'FILE_DOWNLOAD').length, 1);
});

test('GAP07 member added after upload cannot download old files; removed member loses access', async () => {
  const a = await login('file_group_owner');
  const b = await login('file_group_member');
  const c = await login('file_group_new');
  const group = await request(app).post('/api/conversations/groups').set('Cookie', a.cookie)
    .set('X-CSRF-Token', a.csrf).send({ name: 'File group', memberIds: [b.id] });
  assert.equal(group.status, 201);
  const id = group.body.conversation.id;
  const send = async () => request(app).post(`/api/conversations/${id}/files`).set('Cookie', a.cookie)
    .set('X-CSRF-Token', a.csrf).set('Content-Type', 'application/octet-stream')
    .set('X-File-Name', 'group.txt').set('X-Client-Msg-Id', randomUUID()).send(Buffer.from('group file'));
  const upload = await send();
  assert.equal(upload.status, 201);
  const url = upload.body.message.attachments[0].downloadUrl;
  assert.equal((await request(app).get(url).set('Cookie', b.cookie)).status, 200);
  const added = await request(app).post(`/api/conversations/${id}/members`).set('Cookie', a.cookie)
    .set('X-CSRF-Token', a.csrf).send({ userId: c.id });
  assert.equal(added.status, 201);
  assert.equal((await request(app).get(url).set('Cookie', c.cookie)).status, 404);
  const next = await send();
  assert.equal(next.status, 201);
  assert.equal((await request(app).get(next.body.message.attachments[0].downloadUrl).set('Cookie', c.cookie)).status, 200);
  const removed = await request(app).delete(`/api/conversations/${id}/members/${b.id}`).set('Cookie', a.cookie)
    .set('X-CSRF-Token', a.csrf);
  assert.equal(removed.status, 200);
  assert.equal((await request(app).get(url).set('Cookie', b.cookie)).status, 404);
});
