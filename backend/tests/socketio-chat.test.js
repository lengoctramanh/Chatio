import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import http from 'node:http';
import { after, afterEach, beforeEach, test } from 'node:test';
import { io as createSocketClient } from 'socket.io-client';
import request from 'supertest';
import { attachSocketServer } from '../src/realtime/socketServer.js';
import {
  app,
  pool,
  resetDatabase,
  insertUser,
  sessionCookieFrom,
  PASSWORD,
} from './helpers.js';

let server;
let baseUrl;
const openSockets = [];

beforeEach(async () => {
  await resetDatabase();
  server = http.createServer(app);
  attachSocketServer(server, app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}`;
});

afterEach(async () => {
  while (openSockets.length > 0) {
    const s = openSockets.pop();
    if (s.connected) s.disconnect();
    else s.close();
  }
  if (server) {
    await new Promise((resolve) => server.close(resolve));
    server = null;
  }
});

after(() => pool.end());

async function loginUser(username, overrides = {}) {
  const id = await insertUser({ username, ...overrides });
  const login = await request(app)
    .post('/api/auth/login')
    .send({ username, password: PASSWORD });
  assert.equal(login.status, 200, JSON.stringify(login.body));
  return {
    id,
    cookie: sessionCookieFrom(login),
    csrf: login.body.csrfToken,
  };
}

function connectSocket(userObj, extraOpts = {}) {
  const headers = { ...(extraOpts.headers || {}) };
  if (userObj?.cookie && !headers.Cookie) {
    headers.Cookie = userObj.cookie;
  }
  const client = createSocketClient(baseUrl, {
    path: '/socket.io',
    transports: ['websocket'],
    reconnection: false,
    ...extraOpts,
    extraHeaders: headers,
  });
  openSockets.push(client);
  return client;
}

function waitConnect(client, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    if (client.connected) return resolve();
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('Socket connect timeout'));
    }, timeoutMs);
    const onConnect = () => {
      cleanup();
      resolve();
    };
    const onError = (err) => {
      cleanup();
      reject(err || new Error('Socket connect error'));
    };
    const cleanup = () => {
      clearTimeout(timer);
      client.off('connect', onConnect);
      client.off('connect_error', onError);
    };
    client.on('connect', onConnect);
    client.on('connect_error', onError);
  });
}

function waitConnectError(client, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('Expected connect_error but timed out'));
    }, timeoutMs);
    const onError = (err) => {
      cleanup();
      resolve(err);
    };
    const cleanup = () => {
      clearTimeout(timer);
      client.off('connect_error', onError);
    };
    client.on('connect_error', onError);
  });
}

function emitWithAck(client, event, payload, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Ack timeout for ${event}`));
    }, timeoutMs);
    client.emit(event, payload, (res) => {
      clearTimeout(timer);
      resolve(res);
    });
  });
}

function waitForEvent(client, event, predicate = () => true, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      client.off(event, handler);
      reject(new Error(`Timed out waiting for event ${event}`));
    }, timeoutMs);
    const handler = (data) => {
      if (!predicate(data)) return;
      clearTimeout(timer);
      client.off(event, handler);
      resolve(data);
    };
    client.on(event, handler);
  });
}

test('2 tài khoản chat realtime qua Socket.IO (chat riêng & chat nhóm) và không tin senderId giả mạo', async () => {
  const alice = await loginUser('alice_rt');
  const bob = await loginUser('bob_rt');
  const charlie = await loginUser('charlie_rt');

  const directRes = await request(app)
    .post('/api/conversations/direct')
    .set('Cookie', alice.cookie)
    .set('X-CSRF-Token', alice.csrf)
    .send({ peerUserId: bob.id });
  assert.equal(directRes.status, 201);
  const directId = directRes.body.conversation.id;

  const groupRes = await request(app)
    .post('/api/conversations/groups')
    .set('Cookie', alice.cookie)
    .set('X-CSRF-Token', alice.csrf)
    .send({ name: 'Team Realtime', memberIds: [bob.id, charlie.id] });
  assert.equal(groupRes.status, 201);
  const groupId = groupRes.body.conversation.id;

  const sAlice = connectSocket(alice);
  const sBob = connectSocket(bob);
  const sCharlie = connectSocket(charlie);
  await Promise.all([waitConnect(sAlice), waitConnect(sBob), waitConnect(sCharlie)]);

  const joinDirectA = await emitWithAck(sAlice, 'conversation:join', { conversationId: directId });
  const joinDirectB = await emitWithAck(sBob, 'conversation:join', { conversationId: directId });
  assert.equal(joinDirectA.ok, true);
  assert.equal(joinDirectB.ok, true);

  const bobDirectMsgPromise = waitForEvent(sBob, 'message:created', (d) => d.message?.conversationId === directId);
  const sentDirect = await emitWithAck(sAlice, 'message:send', {
    conversationId: directId,
    clientMsgId: randomUUID(),
    bodyText: 'Chào Bob qua Socket.IO!',
    senderId: charlie.id,
  });
  assert.equal(sentDirect.ok, true);
  assert.equal(sentDirect.message.senderId, alice.id);

  const receivedDirect = await bobDirectMsgPromise;
  assert.equal(receivedDirect.message.bodyText, 'Chào Bob qua Socket.IO!');
  assert.equal(receivedDirect.message.senderId, alice.id);

  await Promise.all([
    emitWithAck(sAlice, 'conversation:join', { conversationId: groupId }),
    emitWithAck(sBob, 'conversation:join', { conversationId: groupId }),
    emitWithAck(sCharlie, 'conversation:join', { conversationId: groupId }),
  ]);

  const groupMsgPromise = waitForEvent(sCharlie, 'message:created', (d) => d.message?.conversationId === groupId);
  const sentGroup = await emitWithAck(sBob, 'message:send', {
    conversationId: groupId,
    clientMsgId: randomUUID(),
    bodyText: 'Tin nhắn nhóm realtime',
  });
  assert.equal(sentGroup.ok, true);
  const receivedGroup = await groupMsgPromise;
  assert.equal(receivedGroup.message.bodyText, 'Tin nhắn nhóm realtime');
  assert.equal(receivedGroup.message.senderId, bob.id);
});

test('Đồng bộ tin nhắn gửi qua REST tới client Socket.IO và không phát trùng cùng clientMsgId', async () => {
  const alice = await loginUser('alice_rest_sync');
  const bob = await loginUser('bob_rest_sync');

  const convRes = await request(app)
    .post('/api/conversations/direct')
    .set('Cookie', alice.cookie)
    .set('X-CSRF-Token', alice.csrf)
    .send({ peerUserId: bob.id });
  const convId = convRes.body.conversation.id;

  const sBob = connectSocket(bob);
  await waitConnect(sBob);
  await emitWithAck(sBob, 'conversation:join', { conversationId: convId });

  const duplicateEvents = [];
  sBob.on('message:created', (d) => {
    if (d.message?.conversationId === convId) duplicateEvents.push(d.message);
  });

  const clientMsgId = randomUUID();
  const restPost1 = await request(app)
    .post(`/api/conversations/${convId}/messages`)
    .set('Cookie', alice.cookie)
    .set('X-CSRF-Token', alice.csrf)
    .send({ clientMsgId, bodyText: 'Gửi qua REST đồng bộ Socket' });
  assert.equal(restPost1.status, 201);

  await new Promise((r) => setTimeout(r, 150));
  assert.equal(duplicateEvents.length, 1);
  assert.equal(duplicateEvents[0].bodyText, 'Gửi qua REST đồng bộ Socket');

  const restPost2 = await request(app)
    .post(`/api/conversations/${convId}/messages`)
    .set('Cookie', alice.cookie)
    .set('X-CSRF-Token', alice.csrf)
    .send({ clientMsgId, bodyText: 'Gửi qua REST đồng bộ Socket' });
  assert.equal(restPost2.status, 200);

  await new Promise((r) => setTimeout(r, 150));
  assert.equal(duplicateEvents.length, 1);
});

test('Từ chối Origin không hợp lệ, chưa đăng nhập, tài khoản khóa, hoặc join/gửi trái quyền', async () => {
  const unauthClient = connectSocket(null);
  await waitConnectError(unauthClient);

  const alice = await loginUser('alice_perm');
  const badOriginClient = connectSocket(alice, {
    headers: { Cookie: alice.cookie, Origin: 'http://evil-site.example' },
  });
  await waitConnectError(badOriginClient);

  const mustChangeUser = await loginUser('need_pw_change', { mustChangePassword: true });
  const mustChangeClient = connectSocket(mustChangeUser);
  await waitConnectError(mustChangeClient);

  const bob = await loginUser('bob_perm');
  const outsider = await loginUser('outsider_perm');

  const groupRes = await request(app)
    .post('/api/conversations/groups')
    .set('Cookie', alice.cookie)
    .set('X-CSRF-Token', alice.csrf)
    .send({ name: 'Private Group', memberIds: [bob.id] });
  const groupId = groupRes.body.conversation.id;

  const sOutsider = connectSocket(outsider);
  await waitConnect(sOutsider);
  const joinOutsider = await emitWithAck(sOutsider, 'conversation:join', { conversationId: groupId });
  assert.equal(joinOutsider.ok, false);

  const sAlice = connectSocket(alice);
  await waitConnect(sAlice);
  await emitWithAck(sAlice, 'conversation:join', { conversationId: groupId });

  const outsiderReceived = [];
  sOutsider.on('message:created', (d) => {
    if (d.message?.conversationId === groupId) outsiderReceived.push(d);
  });

  const badSend = await emitWithAck(sAlice, 'message:send', {
    conversationId: groupId,
    clientMsgId: randomUUID(),
    bodyText: '   ',
  });
  assert.equal(badSend.ok, false);
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(outsiderReceived.length, 0);
});

test('Xóa thành viên khỏi nhóm hoặc thu hồi phiên ngăn nhận/gửi tin mới; reconnect tải tin bị lỡ qua REST', async () => {
  const alice = await loginUser('alice_kick');
  const bob = await loginUser('bob_kick');

  const groupRes = await request(app)
    .post('/api/conversations/groups')
    .set('Cookie', alice.cookie)
    .set('X-CSRF-Token', alice.csrf)
    .send({ name: 'Kick Group', memberIds: [bob.id] });
  const groupId = groupRes.body.conversation.id;

  const sAlice = connectSocket(alice);
  const sBob = connectSocket(bob);
  await Promise.all([waitConnect(sAlice), waitConnect(sBob)]);
  await Promise.all([
    emitWithAck(sAlice, 'conversation:join', { conversationId: groupId }),
    emitWithAck(sBob, 'conversation:join', { conversationId: groupId }),
  ]);

  const bobAfterKick = [];
  sBob.on('message:created', (d) => {
    if (d.message?.conversationId === groupId) bobAfterKick.push(d);
  });

  const kickRes = await request(app)
    .delete(`/api/conversations/${groupId}/members/${bob.id}`)
    .set('Cookie', alice.cookie)
    .set('X-CSRF-Token', alice.csrf);
  assert.equal(kickRes.status, 200);

  const afterKickMsg = await emitWithAck(sAlice, 'message:send', {
    conversationId: groupId,
    clientMsgId: randomUUID(),
    bodyText: 'Tin nhắn sau khi Bob bị xóa',
  });
  assert.equal(afterKickMsg.ok, true);

  await new Promise((r) => setTimeout(r, 150));
  assert.equal(bobAfterKick.length, 0);

  const bobSendAfterKick = await emitWithAck(sBob, 'message:send', {
    conversationId: groupId,
    clientMsgId: randomUUID(),
    bodyText: 'Bob cố gửi sau khi bị xóa',
  });
  assert.equal(bobSendAfterKick.ok, false);

  sAlice.disconnect();
  await request(app)
    .post(`/api/conversations/${groupId}/messages`)
    .set('Cookie', bob.cookie)
    .set('X-CSRF-Token', bob.csrf)
    .send({ clientMsgId: randomUUID(), bodyText: 'Tin gửi khi Alice offline' });

  const sAliceReconnected = connectSocket(alice);
  await waitConnect(sAliceReconnected);

  const historyRes = await request(app)
    .get(`/api/conversations/${groupId}/messages`)
    .set('Cookie', alice.cookie);
  assert.equal(historyRes.status, 200);
  const bodies = (historyRes.body.messages || []).map((m) => m.bodyText);
  assert.ok(bodies.includes('Tin nhắn sau khi Bob bị xóa'));
});

test('Socket m? s?n nh?ng phi?n b? thu h?i ho?c t?i kho?n b? kh?a kh?ng nh?n ???c tin m?i; x?a th?nh vi?n ??ng th?i kh?ng l?t tin', async () => {
  const owner = await loginUser('owner_rt_guard');
  const member1 = await loginUser('member1_rt_guard');
  const member2 = await loginUser('member2_rt_guard');

  const groupRes = await request(app)
    .post('/api/conversations/groups')
    .set('Cookie', owner.cookie)
    .set('X-CSRF-Token', owner.csrf)
    .send({ name: 'Guard Group', memberIds: [member1.id, member2.id] });
  assert.equal(groupRes.status, 201);
  const groupId = groupRes.body.conversation.id;

  const sOwner = connectSocket(owner);
  const sMember1 = connectSocket(member1);
  const sMember2 = connectSocket(member2);
  openSockets.push(sOwner, sMember1, sMember2);
  await Promise.all([waitConnect(sOwner), waitConnect(sMember1), waitConnect(sMember2)]);
  await Promise.all([
    emitWithAck(sOwner, 'conversation:join', { conversationId: groupId }),
    emitWithAck(sMember1, 'conversation:join', { conversationId: groupId }),
    emitWithAck(sMember2, 'conversation:join', { conversationId: groupId }),
  ]);

  const member1Received = [];
  const member2Received = [];
  sMember1.on('message:created', (d) => member1Received.push(d));
  sMember2.on('message:created', (d) => member2Received.push(d));

  // Member 1 ??ng xu?t (thu h?i phi?n) nh?ng socket c? ch?a t? ??ng v? kh?ng g?i s? ki?n n?o
  const logoutRes = await request(app)
    .post('/api/auth/logout')
    .set('Cookie', member1.cookie)
    .set('X-CSRF-Token', member1.csrf);
  assert.equal(logoutRes.status, 204);

  const sendAfterRevoke = await request(app)
    .post(`/api/conversations/${groupId}/messages`)
    .set('Cookie', owner.cookie)
    .set('X-CSRF-Token', owner.csrf)
    .send({ clientMsgId: randomUUID(), bodyText: 'Tin sau khi member1 thu h?i phi?n' });
  assert.equal(sendAfterRevoke.status, 201);

  await new Promise((r) => setTimeout(r, 150));
  assert.equal(member1Received.length, 0);

  // X?a member2 ??ng th?i v?i g?i tin m?i -> sau khi x?a th?nh c?ng, member2 kh?ng nh?n tin m?i sau m?c x?a
  const [kickRes] = await Promise.all([
    request(app)
      .delete(`/api/conversations/${groupId}/members/${member2.id}`)
      .set('Cookie', owner.cookie)
      .set('X-CSRF-Token', owner.csrf),
    request(app)
      .post(`/api/conversations/${groupId}/messages`)
      .set('Cookie', owner.cookie)
      .set('X-CSRF-Token', owner.csrf)
      .send({ clientMsgId: randomUUID(), bodyText: 'Tin g?i ??ng th?i l?c x?a member2' }),
  ]);
  assert.equal(kickRes.status, 200);

  member2Received.length = 0;
  const afterConcurrentKick = await request(app)
    .post(`/api/conversations/${groupId}/messages`)
    .set('Cookie', owner.cookie)
    .set('X-CSRF-Token', owner.csrf)
    .send({ clientMsgId: randomUUID(), bodyText: 'Tin g?i sau khi x?a member2 ho?n t?t' });
  assert.equal(afterConcurrentKick.status, 201);

  await new Promise((r) => setTimeout(r, 150));
  assert.equal(member2Received.length, 0);
});
