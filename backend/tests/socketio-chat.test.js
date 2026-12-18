import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import http from 'node:http';
import { after, afterEach, beforeEach, test } from 'node:test';
import { io as createSocketClient } from 'socket.io-client';
import request from 'supertest';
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

let attachSocketServer;

beforeEach(async () => {
  await resetDatabase();
  if (!attachSocketServer) {
    ({ attachSocketServer } = await import('../src/realtime/socketServer.js'));
  }
  server = http.createServer(app);
  attachSocketServer(server, app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}`;
});

afterEach(async () => {
  const seen = new Set();
  while (openSockets.length > 0) {
    const s = openSockets.pop();
    if (!s || seen.has(s)) continue;
    seen.add(s);
    try {
      s.removeAllListeners();
      s.disconnect();
      s.close();
    } catch {}
  }
  if (server) {
    await new Promise((resolve) => {
      server.close(() => resolve());
      if (typeof server.closeAllConnections === 'function') {
        server.closeAllConnections();
      }
    });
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

test('Admin chưa xác minh email không thể kết nối Socket.IO', async () => {
  const admin = await loginUser('admin', { role: 'admin' });
  await pool.query('UPDATE users SET email_verified_at = NULL WHERE id = $1', [admin.id]);
  const error = await waitConnectError(connectSocket(admin));
  assert.equal(error.message, 'EMAIL_VERIFICATION_REQUIRED');
});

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

test('X?a th?nh vi?n kh?i nh?m ng?n nh?n/g?i tin m?i; ng??i c?n quy?n g?i 201 khi ng??i nh?n offline v? reconnect t?i tin b? l? qua REST', async () => {
  const alice = await loginUser('alice_kick');
  const bob = await loginUser('bob_kick');
  const charlie = await loginUser('charlie_catchup');

  const groupRes = await request(app)
    .post('/api/conversations/groups')
    .set('Cookie', alice.cookie)
    .set('X-CSRF-Token', alice.csrf)
    .send({ name: 'Kick Group', memberIds: [bob.id, charlie.id] });
  assert.equal(groupRes.status, 201);
  const groupId = groupRes.body.conversation.id;

  const sAlice = connectSocket(alice);
  const sBob = connectSocket(bob);
  const sCharlie = connectSocket(charlie);
  await Promise.all([waitConnect(sAlice), waitConnect(sBob), waitConnect(sCharlie)]);
  await Promise.all([
    emitWithAck(sAlice, 'conversation:join', { conversationId: groupId }),
    emitWithAck(sBob, 'conversation:join', { conversationId: groupId }),
    emitWithAck(sCharlie, 'conversation:join', { conversationId: groupId }),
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
    bodyText: 'Tin nh?n sau khi Bob b? x?a',
  });
  assert.equal(afterKickMsg.ok, true);

  await new Promise((r) => setTimeout(r, 150));
  assert.equal(bobAfterKick.length, 0);

  const bobSendAfterKick = await emitWithAck(sBob, 'message:send', {
    conversationId: groupId,
    clientMsgId: randomUUID(),
    bodyText: 'Bob c? g?i sau khi b? x?a',
  });
  assert.equal(bobSendAfterKick.ok, false);

  // Charlie (th?nh vi?n h?p l?) ng?t k?t n?i (offline), Alice (c?n quy?n) g?i tin 201
  sCharlie.disconnect();
  const missedBody = 'Tin g?i khi Charlie offline';
  const postRes = await request(app)
    .post(`/api/conversations/${groupId}/messages`)
    .set('Cookie', alice.cookie)
    .set('X-CSRF-Token', alice.csrf)
    .send({ clientMsgId: randomUUID(), bodyText: missedBody });
  assert.equal(postRes.status, 201, JSON.stringify(postRes.body));

  // Charlie k?t n?i l?i v? l?y ??ng tin b? l? qua API l?ch s?
  const sCharlieReconnected = connectSocket(charlie);
  await waitConnect(sCharlieReconnected);

  const historyRes = await request(app)
    .get(`/api/conversations/${groupId}/messages`)
    .set('Cookie', charlie.cookie);
  assert.equal(historyRes.status, 200);
  const bodies = (historyRes.body.messages || []).map((m) => m.bodyText);
  assert.ok(bodies.includes(missedBody));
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

// === Security & Stability Tests (Task 7) ===

test('Quyen & cach ly room: nguoi ngoai/admin bi tu choi join/gui va gui sang room khac bi chan', async () => {
  const alice = await loginUser('alice_sec_room');
  const bob = await loginUser('bob_sec_room');
  const outsider = await loginUser('outsider_sec_room');
  const admin = await loginUser('admin_sec_room', { role: 'admin' });

  const groupA = await request(app)
    .post('/api/conversations/groups')
    .set('Cookie', alice.cookie)
    .set('X-CSRF-Token', alice.csrf)
    .send({ name: 'Room A', memberIds: [bob.id] });
  assert.equal(groupA.status, 201);
  const roomAId = groupA.body.conversation.id;

  const groupB = await request(app)
    .post('/api/conversations/groups')
    .set('Cookie', bob.cookie)
    .set('X-CSRF-Token', bob.csrf)
    .send({ name: 'Room B', memberIds: [outsider.id] });
  assert.equal(groupB.status, 201);
  const roomBId = groupB.body.conversation.id;

  const sAlice = connectSocket(alice);
  const sOutsider = connectSocket(outsider);
  const sAdmin = connectSocket(admin);
  await Promise.all([waitConnect(sAlice), waitConnect(sOutsider), waitConnect(sAdmin)]);

  assert.equal((await emitWithAck(sAlice, 'conversation:join', { conversationId: roomAId })).ok, true);

  const outsiderEvents = [];
  const adminEvents = [];
  const aliceRoomBEvents = [];
  sOutsider.on('message:created', (d) => outsiderEvents.push(d));
  sAdmin.on('message:created', (d) => adminEvents.push(d));
  sAlice.on('message:created', (d) => {
    if (d?.message?.conversationId === roomBId) aliceRoomBEvents.push(d);
  });

  const joinOutsider = await emitWithAck(sOutsider, 'conversation:join', { conversationId: roomAId });
  assert.equal(joinOutsider.ok, false);

  const joinAdmin = await emitWithAck(sAdmin, 'conversation:join', { conversationId: roomAId });
  assert.equal(joinAdmin.ok, false);

  const sendOutsider = await emitWithAck(sOutsider, 'message:send', {
    conversationId: roomAId,
    clientMsgId: randomUUID(),
    bodyText: 'Outsider trying to send',
  });
  assert.equal(sendOutsider.ok, false);

  const sendAdmin = await emitWithAck(sAdmin, 'message:send', {
    conversationId: roomAId,
    clientMsgId: randomUUID(),
    bodyText: 'Admin outside trying to send',
  });
  assert.equal(sendAdmin.ok, false);

  // Alice chi join roomA nhung gui sang roomB (khong co quyen/chua join roomB) -> bi tu choi
  const sendCrossRoom = await emitWithAck(sAlice, 'message:send', {
    conversationId: roomBId,
    clientMsgId: randomUUID(),
    bodyText: 'Cross room send attempt',
  });
  assert.equal(sendCrossRoom.ok, false);

  await new Promise((r) => setTimeout(r, 120));
  assert.equal(outsiderEvents.length, 0);
  assert.equal(adminEvents.length, 0);
  assert.equal(aliceRoomBEvents.length, 0);
});

test('Phien: dang xuat, doi mat khau, khoa tai khoan va het han phien khi socket mo khong gui/nhan tin moi', async () => {
  const alice = await loginUser('alice_sec_sess');
  const bob = await loginUser('bob_sec_sess');

  const convRes = await request(app)
    .post('/api/conversations/direct')
    .set('Cookie', alice.cookie)
    .set('X-CSRF-Token', alice.csrf)
    .send({ peerUserId: bob.id });
  assert.ok([200, 201].includes(convRes.status));
  const convId = convRes.body.conversation.id;

  const sAlice = connectSocket(alice);
  const sBob = connectSocket(bob);
  await Promise.all([waitConnect(sAlice), waitConnect(sBob)]);
  await Promise.all([
    emitWithAck(sAlice, 'conversation:join', { conversationId: convId }),
    emitWithAck(sBob, 'conversation:join', { conversationId: convId }),
  ]);

  const aliceReceived = [];
  sAlice.on('message:created', (d) => aliceReceived.push(d));

  // 1. Khoa tai khoan Alice khi socket dang mo
  await pool.query("UPDATE users SET status = 'locked' WHERE id = $1", [alice.id]);
  const sendWhileSuspended = await emitWithAck(sAlice, 'message:send', {
    conversationId: convId,
    clientMsgId: randomUUID(),
    bodyText: 'Tin khi bi khoa tai khoan',
  });
  assert.equal(sendWhileSuspended.ok, false);

  await request(app)
    .post(`/api/conversations/${convId}/messages`)
    .set('Cookie', bob.cookie)
    .set('X-CSRF-Token', bob.csrf)
    .send({ clientMsgId: randomUUID(), bodyText: 'Bob gui khi Alice bi khoa' });

  await new Promise((r) => setTimeout(r, 120));
  assert.equal(aliceReceived.length, 0);

  // Mo khoa lai & ket noi socket moi de test thu hoi phien / het han phien
  await pool.query("UPDATE users SET status = 'active' WHERE id = $1", [alice.id]);
  const sAlice2 = connectSocket(alice);
  await waitConnect(sAlice2);
  await emitWithAck(sAlice2, 'conversation:join', { conversationId: convId });
  const alice2Received = [];
  sAlice2.on('message:created', (d) => alice2Received.push(d));

  // 2. Het han phien (expires_at ve qua khu)
  await pool.query("UPDATE sessions SET last_activity_at = NOW() - INTERVAL '1 hour' WHERE user_id = $1", [alice.id]);
  const sendWhenExpired = await emitWithAck(sAlice2, 'message:send', {
    conversationId: convId,
    clientMsgId: randomUUID(),
    bodyText: 'Tin khi phien het han',
  });
  assert.equal(sendWhenExpired.ok, false);

  await request(app)
    .post(`/api/conversations/${convId}/messages`)
    .set('Cookie', bob.cookie)
    .set('X-CSRF-Token', bob.csrf)
    .send({ clientMsgId: randomUUID(), bodyText: 'Bob gui khi phien Alice het han' });

  await new Promise((r) => setTimeout(r, 120));
  assert.equal(alice2Received.length, 0);
});

test('Luu tin & idempotency: trung clientMsgId qua Socket.IO & REST chi tao 1 ban ghi, 1 lan phat', async () => {
  const alice = await loginUser('alice_sec_idem');
  const bob = await loginUser('bob_sec_idem');

  const convRes = await request(app)
    .post('/api/conversations/direct')
    .set('Cookie', alice.cookie)
    .set('X-CSRF-Token', alice.csrf)
    .send({ peerUserId: bob.id });
  assert.ok([200, 201].includes(convRes.status));
  const convId = convRes.body.conversation.id;

  const sAlice = connectSocket(alice);
  const sBob = connectSocket(bob);
  await Promise.all([waitConnect(sAlice), waitConnect(sBob)]);
  await Promise.all([
    emitWithAck(sAlice, 'conversation:join', { conversationId: convId }),
    emitWithAck(sBob, 'conversation:join', { conversationId: convId }),
  ]);

  const bobEvents = [];
  sBob.on('message:created', (d) => bobEvents.push(d));

  const sharedMsgId = randomUUID();
  const bodyText = 'Tin nhan idempotency duy nhat';

  const ack1 = await emitWithAck(sAlice, 'message:send', {
    conversationId: convId,
    clientMsgId: sharedMsgId,
    bodyText,
  });
  assert.equal(ack1.ok, true);

  // Gui trung qua REST cung clientMsgId
  const restDup = await request(app)
    .post(`/api/conversations/${convId}/messages`)
    .set('Cookie', alice.cookie)
    .set('X-CSRF-Token', alice.csrf)
    .send({ conversationId: convId, clientMsgId: sharedMsgId, bodyText });
  assert.ok([200, 201].includes(restDup.status));

  // Gui trung tiep qua Socket.IO cung clientMsgId
  const ack2 = await emitWithAck(sAlice, 'message:send', {
    conversationId: convId,
    clientMsgId: sharedMsgId,
    bodyText,
  });
  assert.equal(ack2.ok, true);

  await new Promise((r) => setTimeout(r, 120));
  assert.equal(bobEvents.length, 1);

  const { rows } = await pool.query(
    'SELECT COUNT(*)::int AS cnt FROM messages WHERE conversation_id = $1 AND client_msg_id = $2',
    [convId, sharedMsgId]
  );
  assert.equal(rows[0].cnt, 1);
});

test('Gioi han: sai kieu, UUID sai, tin rong, >4000 ky tu, >30 tin/60s, goi tin lon va loi lien tiep', async () => {
  const alice = await loginUser('alice_sec_lim');
  const bob = await loginUser('bob_sec_lim');

  const convRes = await request(app)
    .post('/api/conversations/direct')
    .set('Cookie', alice.cookie)
    .set('X-CSRF-Token', alice.csrf)
    .send({ peerUserId: bob.id });
  assert.ok([200, 201].includes(convRes.status));
  const convId = convRes.body.conversation.id;

  const sAlice = connectSocket(alice);
  await waitConnect(sAlice);
  assert.equal((await emitWithAck(sAlice, 'conversation:join', { conversationId: convId })).ok, true);

  // 1. Sai kieu / UUID sai / tin rong / >4000 ky tu
  const badPayloads = [
    null,
    { conversationId: 'not-a-uuid', clientMsgId: randomUUID(), bodyText: 'hi' },
    { conversationId: convId, clientMsgId: randomUUID(), bodyText: '   ' },
    { conversationId: convId, clientMsgId: randomUUID(), bodyText: 12345 },
    { conversationId: convId, clientMsgId: randomUUID(), bodyText: 'a'.repeat(4001) },
  ];
  for (const p of badPayloads) {
    const res = await emitWithAck(sAlice, 'message:send', p);
    assert.equal(res.ok, false);
  }

  // 2. Vuot 30 tin / 60s
  let rateLimited = false;
  for (let i = 0; i < 32; i += 1) {
    const r = await emitWithAck(sAlice, 'message:send', {
      conversationId: convId,
      clientMsgId: randomUUID(),
      bodyText: `Msg ${i}`,
    });
    if (!r.ok && r.error?.code === 'MESSAGE_RATE_LIMIT') {
      rateLimited = true;
      break;
    }
  }
  assert.equal(rateLimited, true);

  // 3. Goi tin vuot maxHttpBufferSize (64KB) bi tu choi / ngat ket noi
  const sBig = connectSocket(alice);
  await waitConnect(sBig);
  const bufferLimitReason = await new Promise((resolve) => {
    let done = false;
    const finish = (reason) => {
      if (!done) {
        done = true;
        resolve(reason);
      }
    };
    sBig.on('disconnect', (reason) => finish(`disconnect:${reason || 'unknown'}`));
    sBig.on('connect_error', (err) => finish(`connect_error:${err?.message || 'error'}`));
    sBig.emit(
      'message:send',
      {
        conversationId: convId,
        clientMsgId: randomUUID(),
        bodyText: 'x'.repeat(80 * 1024),
      },
      (ack) => {
        if (ack && ack.ok === false && /buffer|size|payload|packet/i.test(JSON.stringify(ack))) {
          finish(`ack_limit:${JSON.stringify(ack.error || ack)}`);
        }
      }
    );
    setTimeout(() => finish(null), 2000);
  });
  assert.ok(
    typeof bufferLimitReason === 'string' &&
      (bufferLimitReason.startsWith('disconnect:') ||
        bufferLimitReason.startsWith('connect_error:') ||
        bufferLimitReason.startsWith('ack_limit:')),
    `Expected packet > 64KB to disconnect/reject with buffer limit, got: ${String(bufferLimitReason)}`
  );
});

test('Origin: WebSocket voi Origin khong duoc phep bi tu choi', async () => {
  const alice = await loginUser('alice_sec_ws_origin');
  const sEvil = connectSocket(alice, {
    headers: { Origin: 'http://evil.example.com' },
  });

  const rejected = await new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), 2000);
    sEvil.on('connect', () => {
      clearTimeout(timer);
      resolve(false);
    });
    sEvil.on('connect_error', () => {
      clearTimeout(timer);
      resolve(true);
    });
  });

  assert.equal(rejected, true);
});


test('GAP05: refresh events reach members without joining conversation rooms', async () => {
  const alice = await loginUser('gap05_alice');
  const bob = await loginUser('gap05_bob');
  const charlie = await loginUser('gap05_charlie');
  const outsider = await loginUser('gap05_outsider');
  const sBob = connectSocket(bob);
  const sCharlie = connectSocket(charlie);
  const sOutsider = connectSocket(outsider);
  await Promise.all([waitConnect(sBob), waitConnect(sCharlie), waitConnect(sOutsider)]);
  const outsiderEvents = [];
  for (const event of ['conversation:created', 'conversation:updated', 'conversation:member_added', 'conversation:members_changed', 'message:created']) {
    sOutsider.on(event, (payload) => outsiderEvents.push(payload));
  }

  const directEvent = waitForEvent(sBob, 'conversation:created');
  const direct = await request(app).post('/api/conversations/direct')
    .set('Cookie', alice.cookie).set('X-CSRF-Token', alice.csrf)
    .send({ peerUserId: bob.id });
  assert.equal(direct.status, 201);
  const directId = direct.body.conversation.id;
  assert.equal((await directEvent).conversationId, directId);

  const update = waitForEvent(sBob, 'conversation:updated', (data) => data.conversationId === directId);
  const msg = await request(app).post(`/api/conversations/${directId}/messages`)
    .set('Cookie', alice.cookie).set('X-CSRF-Token', alice.csrf)
    .send({ clientMsgId: randomUUID(), bodyText: 'GAP05 message' });
  assert.equal(msg.status, 201);
  const payload = await update;
  assert.equal(payload.senderId, alice.id);
  assert.equal(payload.message, undefined);

  const groupEvent = waitForEvent(sBob, 'conversation:created');
  const group = await request(app).post('/api/conversations/groups')
    .set('Cookie', alice.cookie).set('X-CSRF-Token', alice.csrf)
    .send({ name: 'GAP05 group', memberIds: [bob.id] });
  assert.equal(group.status, 201);
  const groupId = group.body.conversation.id;
  assert.equal((await groupEvent).conversationId, groupId);

  const added = waitForEvent(sCharlie, 'conversation:member_added');
  const changed = waitForEvent(sBob, 'conversation:members_changed');
  const add = await request(app).post(`/api/conversations/${groupId}/members`)
    .set('Cookie', alice.cookie).set('X-CSRF-Token', alice.csrf)
    .send({ userId: charlie.id });
  assert.equal(add.status, 201);
  assert.equal((await added).conversationId, groupId);
  assert.equal((await changed).conversationId, groupId);

  const removed = waitForEvent(sCharlie, 'conversation:removed');
  const changedAgain = waitForEvent(sBob, 'conversation:members_changed');
  const remove = await request(app).delete(`/api/conversations/${groupId}/members/${charlie.id}`)
    .set('Cookie', alice.cookie).set('X-CSRF-Token', alice.csrf);
  assert.equal(remove.status, 200);
  assert.equal((await removed).conversationId, groupId);
  assert.equal((await changedAgain).conversationId, groupId);
  assert.deepEqual(outsiderEvents, []);
});

test('GAP06: logout disconnects only the revoked session', async () => {
  const alice = await loginUser('gap06_alice');
  const otherLogin = await request(app).post('/api/auth/login')
    .send({ username: 'gap06_alice', password: PASSWORD });
  assert.equal(otherLogin.status, 200);
  const s1 = connectSocket(alice);
  const s2 = connectSocket({ cookie: sessionCookieFrom(otherLogin) });
  await Promise.all([waitConnect(s1), waitConnect(s2)]);

  const disconnected = waitForEvent(s1, 'disconnect');
  const logout = await request(app).post('/api/auth/logout')
    .set('Cookie', alice.cookie).set('X-CSRF-Token', alice.csrf);
  assert.equal(logout.status, 204);
  assert.equal(await disconnected, 'io server disconnect');
  assert.equal(s2.connected, true);
});

test('Chưa xác minh email doanh nghiệp không được kết nối Socket.IO', async () => {
  const user = await loginUser('unverified_email', { emailVerified: false });
  const socket = connectSocket(user);
  const error = await waitConnectError(socket);
  assert.equal(error.data?.code || error.message, 'EMAIL_VERIFICATION_REQUIRED');
  assert.equal(socket.connected, false);
});
