import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, beforeEach, test } from 'node:test';
import request from 'supertest';
import {
  app,
  pool,
  resetDatabase,
  insertUser,
  sessionCookieFrom,
  PASSWORD,
} from './helpers.js';

beforeEach(resetDatabase);
after(() => pool.end());

async function user(username) {
  const id = await insertUser({ username });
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

function postAs(u, url, body) {
  return request(app)
    .post(url)
    .set('Cookie', u.cookie)
    .set('X-CSRF-Token', u.csrf)
    .send(body);
}

function getAs(u, url) {
  return request(app)
    .get(url)
    .set('Cookie', u.cookie);
}

async function sendMessage(u, conversationId, bodyText) {
  const result = await postAs(
    u,
    `/api/conversations/${conversationId}/messages`,
    {
      clientMsgId: randomUUID(),
      bodyText,
    }
  );

  assert.equal(result.status, 201, JSON.stringify(result.body));
  return result.body.message;
}

test('lấy lịch sử theo trang, không trùng hoặc thiếu tin', async () => {
  const alice = await user('alice');
  const bob = await user('bob');

  const created = await postAs(alice, '/api/conversations/direct', {
    peerUserId: bob.id,
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));

  const id = created.body.conversation.id;

  for (const text of ['Tin 1', 'Tin 2', 'Tin 3']) {
    await sendMessage(alice, id, text);
  }

  const first = await getAs(
    bob,
    `/api/conversations/${id}/messages?limit=2`
  );
  assert.equal(first.status, 200, JSON.stringify(first.body));
  assert.equal(first.headers['cache-control'], 'no-store');
  assert.deepEqual(
    first.body.messages.map((message) => message.bodyText),
    ['Tin 3', 'Tin 2']
  );
  assert.ok(first.body.nextCursor);

  const second = await getAs(
    bob,
    `/api/conversations/${id}/messages?limit=2&before=${first.body.nextCursor}`
  );
  assert.equal(second.status, 200, JSON.stringify(second.body));
  assert.deepEqual(
    second.body.messages.map((message) => message.bodyText),
    ['Tin 1']
  );
  assert.equal(second.body.nextCursor, null);
});

test('người ngoài không xem được; tham số sai bị từ chối', async () => {
  const alice = await user('alice');
  const bob = await user('bob');
  const outsider = await user('outsider');

  const created = await postAs(alice, '/api/conversations/direct', {
    peerUserId: bob.id,
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));

  const id = created.body.conversation.id;
  const url = `/api/conversations/${id}/messages`;

  assert.equal(
    (await request(app).get(url)).status,
    401
  );
  assert.equal(
    (await getAs(outsider, url)).status,
    403
  );
  assert.equal(
    (await getAs(alice, `${url}?limit=0`)).status,
    400
  );
  assert.equal(
    (await getAs(alice, `${url}?before=sai`)).status,
    400
  );
});

test('thành viên vào lại nhóm không đọc được tin trước lần tham gia mới', async () => {
  const owner = await user('owner');
  const bob = await user('bob');

  const created = await postAs(owner, '/api/conversations/groups', {
    name: 'Nhóm kiểm thử lịch sử',
    memberIds: [bob.id],
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));

  const id = created.body.conversation.id;
  const url = `/api/conversations/${id}/messages`;

  // Bob còn trong nhóm nên đọc được tin này.
  await sendMessage(owner, id, 'Trước khi Bob bị xóa');

  const beforeRemoval = await getAs(bob, url);
  assert.equal(beforeRemoval.status, 200, JSON.stringify(beforeRemoval.body));
  assert.deepEqual(
    beforeRemoval.body.messages.map((message) => message.bodyText),
    ['Trước khi Bob bị xóa']
  );

  // Chủ nhóm xóa Bob.
  const removed = await request(app)
    .delete(`/api/conversations/${id}/members/${bob.id}`)
    .set('Cookie', owner.cookie)
    .set('X-CSRF-Token', owner.csrf);

  assert.equal(removed.status, 200, JSON.stringify(removed.body));

  // Bob đã rời nhóm nên không còn quyền xem lịch sử.
  const denied = await getAs(bob, url);
  assert.equal(denied.status, 403, JSON.stringify(denied.body));

  // Tin được gửi trong thời gian Bob vắng mặt.
  await sendMessage(owner, id, 'Gửi khi Bob vắng mặt');

  // Chủ nhóm thêm Bob lại.
  const added = await postAs(
    owner,
    `/api/conversations/${id}/members`,
    { userId: bob.id }
  );
  assert.equal(added.status, 201, JSON.stringify(added.body));

  // Tin mới được gửi sau khi Bob tham gia lại.
  await sendMessage(owner, id, 'Gửi sau khi Bob vào lại');

  const afterRejoin = await getAs(bob, url);
  assert.equal(afterRejoin.status, 200, JSON.stringify(afterRejoin.body));

  assert.deepEqual(
    afterRejoin.body.messages.map((message) => message.bodyText),
    ['Gửi sau khi Bob vào lại']
  );
});
test('admin không phải thành viên không xem được lịch sử', async () => {
  const alice = await user('alice');
  const bob = await user('bob');
  const admin = await user('history_admin');

  await pool.query(
    "UPDATE users SET global_role = 'admin' WHERE id = $1",
    [admin.id]
  );

  const created = await postAs(alice, '/api/conversations/direct', {
    peerUserId: bob.id,
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));

  const id = created.body.conversation.id;
  await sendMessage(alice, id, 'Tin riêng');

  const response = await getAs(
    admin,
    `/api/conversations/${id}/messages`
  );
  assert.equal(response.status, 403, JSON.stringify(response.body));
  assert.equal(response.body.messages, undefined);
});
test('phiên đã thu hồi không xem được lịch sử', async () => {
  const alice = await user('alice');
  const bob = await user('bob');

  const created = await postAs(alice, '/api/conversations/direct', {
    peerUserId: bob.id,
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));

  const id = created.body.conversation.id;
  await sendMessage(alice, id, 'Tin trước khi đăng xuất');

  const logout = await postAs(alice, '/api/auth/logout', {});
  assert.equal(logout.status, 204);

  // Cố tình dùng lại cookie cũ để kiểm tra phiên đã bị thu hồi.
  const response = await getAs(
    alice,
    `/api/conversations/${id}/messages`
  );
  assert.equal(response.status, 401, JSON.stringify(response.body));
  assert.equal(response.body.messages, undefined);
});
test('từ chối cursor thuộc cuộc trò chuyện khác', async () => {
  const alice = await user('alice');
  const bob = await user('bob');
  const charlie = await user('charlie');

  const first = await postAs(alice, '/api/conversations/direct', {
    peerUserId: bob.id,
  });
  const second = await postAs(alice, '/api/conversations/direct', {
    peerUserId: charlie.id,
  });
  assert.equal(first.status, 201);
  assert.equal(second.status, 201);

  const firstId = first.body.conversation.id;
  const secondId = second.body.conversation.id;
  const message = await sendMessage(alice, firstId, 'Tin ở cuộc trò chuyện A');

  const response = await getAs(
    alice,
    `/api/conversations/${secondId}/messages?before=${message.id}`
  );
  assert.equal(response.status, 400, JSON.stringify(response.body));
  assert.equal(response.body.messages, undefined);
});
test('cursor tin cũ không làm lộ lịch sử sau khi vào lại nhóm', async () => {
  const owner = await user('owner');
  const bob = await user('bob');

  const created = await postAs(owner, '/api/conversations/groups', {
    name: 'Nhóm kiểm tra cursor',
    memberIds: [bob.id],
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const id = created.body.conversation.id;

  const oldMessage = await sendMessage(owner, id, 'Tin trước khi rời nhóm');

  const removed = await request(app)
    .delete(`/api/conversations/${id}/members/${bob.id}`)
    .set('Cookie', owner.cookie)
    .set('X-CSRF-Token', owner.csrf);
  assert.equal(removed.status, 200);

  await sendMessage(owner, id, 'Tin khi Bob vắng mặt');

  const added = await postAs(
    owner,
    `/api/conversations/${id}/members`,
    { userId: bob.id }
  );
  assert.equal(added.status, 201, JSON.stringify(added.body));

  await sendMessage(owner, id, 'Tin sau khi Bob vào lại');

  const response = await getAs(
    bob,
    `/api/conversations/${id}/messages?before=${oldMessage.id}`
  );
  assert.equal(response.status, 200, JSON.stringify(response.body));
  assert.deepEqual(response.body.messages, []);
  assert.equal(response.body.nextCursor, null);
});
test('chấp nhận limit=100 và từ chối limit=101', async () => {
  const alice = await user('alice');
  const bob = await user('bob');

  const created = await postAs(alice, '/api/conversations/direct', {
    peerUserId: bob.id,
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const url = `/api/conversations/${created.body.conversation.id}/messages`;

  const allowed = await getAs(alice, `${url}?limit=100`);
  assert.equal(allowed.status, 200, JSON.stringify(allowed.body));
  assert.ok(Array.isArray(allowed.body.messages));

  const rejected = await getAs(alice, `${url}?limit=101`);
  assert.equal(rejected.status, 400, JSON.stringify(rejected.body));
});
test('phân trang đủ tin khi nhiều tin cùng created_at', async () => {
  const alice = await user('alice');
  const bob = await user('bob');

  const created = await postAs(alice, '/api/conversations/direct', {
    peerUserId: bob.id,
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const id = created.body.conversation.id;

  for (let i = 1; i <= 5; i++) {
    await sendMessage(alice, id, `Tin ${i}`);
  }

  await pool.query(
    `UPDATE messages
        SET created_at = '2026-01-01T00:00:00.123456Z'
      WHERE conversation_id = $1`,
    [id]
  );

  const expected = await pool.query(
    `SELECT id FROM messages
      WHERE conversation_id = $1
      ORDER BY created_at DESC, id DESC`,
    [id]
  );

  const receivedIds = [];
  let before = null;

  for (let page = 0; page < 3; page++) {
    const query = before ? `?limit=2&before=${before}` : '?limit=2';
    const response = await getAs(
      bob,
      `/api/conversations/${id}/messages${query}`
    );
    assert.equal(response.status, 200, JSON.stringify(response.body));

    receivedIds.push(...response.body.messages.map((message) => message.id));
    before = response.body.nextCursor;
  }

  assert.deepEqual(receivedIds, expected.rows.map((row) => row.id));
  assert.equal(new Set(receivedIds).size, 5);
  assert.equal(before, null);
});
test('đọc đang chờ khóa bị từ chối khi thành viên bị xóa', async () => {
  const owner = await user('owner');
  const bob = await user('bob');

  const created = await postAs(owner, '/api/conversations/groups', {
    name: 'Nhóm kiểm tra đồng thời',
    memberIds: [bob.id],
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const id = created.body.conversation.id;
  await sendMessage(owner, id, 'Tin của nhóm');

  const blocker = await pool.connect();
  let inTransaction = false;
  let pendingRead;

  try {
    await blocker.query('BEGIN');
    inTransaction = true;

    await blocker.query(
      `SELECT id FROM conversation_members
        WHERE conversation_id = $1 AND user_id = $2 AND left_at IS NULL
        FOR UPDATE`,
      [id, bob.id]
    );

    pendingRead = getAs(
      bob,
      `/api/conversations/${id}/messages`
    ).then((response) => response);

    // Đợi đến khi yêu cầu đọc thực sự bị chặn ở FOR SHARE.
    let waiting = false;
    const deadline = Date.now() + 3000;
    while (Date.now() < deadline) {
      const result = await pool.query(
        `SELECT 1 FROM pg_stat_activity
          WHERE datname = current_database()
            AND pid <> pg_backend_pid()
            AND wait_event_type = 'Lock'
            AND query LIKE '%conversation_members%'
            AND query LIKE '%FOR SHARE%'
          LIMIT 1`
      );
      if (result.rows.length) {
        waiting = true;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert.equal(waiting, true, 'Yêu cầu đọc phải chờ khóa thành viên');

    await blocker.query(
      `UPDATE conversation_members
          SET left_at = clock_timestamp()
        WHERE conversation_id = $1 AND user_id = $2 AND left_at IS NULL`,
      [id, bob.id]
    );
    await blocker.query('COMMIT');
    inTransaction = false;

    const response = await pendingRead;
    assert.equal(response.status, 403, JSON.stringify(response.body));
    assert.equal(response.body.messages, undefined);
  } finally {
    if (inTransaction) await blocker.query('ROLLBACK');
    blocker.release();
    if (pendingRead) await pendingRead;
  }
});