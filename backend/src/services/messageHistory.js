import { withTransaction } from '../db/pool.js';
import { ChatError, badInput, requireUuid } from './chatErrors.js';
import { assertCanReadConversationContent } from './conversationPermissions.js';
import { publicAttachment } from './fileStorage.js';

export const listConversationMessages = async ({
  conversationId,
  userId,
  rawLimit,
  rawBefore,
  rawAround,
}) => {
  const id = requireUuid(conversationId, 'conversationId');

  const limit = rawLimit === undefined ? 30 : Number(rawLimit);
  if (
    (rawLimit !== undefined &&
      (typeof rawLimit !== 'string' || !/^[1-9]\d*$/.test(rawLimit))) ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 100
  ) {
    throw badInput('limit phải từ 1 đến 100');
  }

  if (rawBefore !== undefined && typeof rawBefore !== 'string') {
    throw badInput('before không hợp lệ');
  }
  const before = rawBefore === undefined
    ? null
    : requireUuid(rawBefore, 'before');

  const around = rawAround === undefined ? null : requireUuid(rawAround, 'around');
  if (before && around) throw badInput('before and around are mutually exclusive');

  return withTransaction(async (db) => {
    await assertCanReadConversationContent(db, id, userId);

    const { rows: members } = await db.query(
      `SELECT id
         FROM conversation_members
        WHERE conversation_id = $1
          AND user_id = $2
          AND left_at IS NULL
        FOR SHARE`,
      [id, userId]
    );
    if (!members.length) {
      throw new ChatError(403, 'FORBIDDEN', 'Không còn quyền đọc cuộc trò chuyện');
    }

    if (before) {
      const boundary = await db.query(
        'SELECT 1 FROM messages WHERE id = $1 AND conversation_id = $2',
        [before, id]
      );
      if (!boundary.rows.length) throw badInput('before không hợp lệ');
    }

    let rows;
    if (around) {
      const visible = `FROM messages msg
        JOIN conversations c ON c.id = msg.conversation_id
        JOIN conversation_members mine ON mine.conversation_id = c.id
          AND mine.user_id = $2 AND mine.left_at IS NULL
        WHERE msg.conversation_id = $1 AND c.status = 'active'
          AND (c.type = 'direct' OR (c.type = 'group' AND msg.created_at >= mine.joined_at))`;

      const anchor = await db.query(
        `SELECT msg.id ${visible} AND msg.id = $3`, [id, userId, around]
      );
      if (!anchor.rows.length) throw badInput('Invalid or inaccessible message');

      const olderLimit = Math.floor(limit / 2) + 1;
      const newerLimit = limit - olderLimit;
      const fields = 'msg.id, msg.conversation_id, msg.sender_id, msg.client_msg_id, msg.body_text, msg.created_at';
      const boundary = '(SELECT old.created_at, old.id FROM messages old WHERE old.id = $3 AND old.conversation_id = $1)';
      const { rows: windowRows } = await db.query(
        `SELECT * FROM (
          (SELECT ${fields} ${visible}
            AND (msg.created_at, msg.id) <= ${boundary}
            ORDER BY msg.created_at DESC, msg.id DESC LIMIT $4)
          UNION ALL
          (SELECT ${fields} ${visible}
            AND (msg.created_at, msg.id) > ${boundary}
            ORDER BY msg.created_at ASC, msg.id ASC LIMIT $5)
        ) context_messages ORDER BY created_at DESC, id DESC`,
        [id, userId, around, olderLimit, newerLimit]
      );
      rows = windowRows;
    } else {
      ({ rows } = await db.query(
      `SELECT msg.id, msg.conversation_id, msg.sender_id,
              msg.client_msg_id, msg.body_text, msg.created_at
         FROM messages msg
         JOIN conversations c ON c.id = msg.conversation_id
         JOIN conversation_members mine
           ON mine.conversation_id = c.id
          AND mine.user_id = $2
          AND mine.left_at IS NULL
        WHERE msg.conversation_id = $1
          AND c.status = 'active'
          AND (
            c.type = 'direct'
            OR (c.type = 'group' AND msg.created_at >= mine.joined_at)
          )
          AND (
            $4::uuid IS NULL
            OR (msg.created_at, msg.id) <
               (SELECT old.created_at, old.id
                  FROM messages old
                 WHERE old.id = $4 AND old.conversation_id = $1)
          )
        ORDER BY msg.created_at DESC, msg.id DESC
        LIMIT $3`,
      [id, userId, limit + 1, before]
      ));

    }

    const page = rows.slice(0, limit);
    const byMessage = new Map();
    if (page.length) {
      const { rows: files } = await db.query(
        `SELECT id, message_id, original_name, mime_type, size_bytes FROM files
         WHERE conversation_id = $1 AND message_id = ANY($2::uuid[]) AND status = 'ready'
         ORDER BY created_at, id`, [id, page.map((row) => row.id)]);
      for (const file of files) {
        const list = byMessage.get(file.message_id) || [];
        list.push(publicAttachment(file));
        byMessage.set(file.message_id, list);
      }
    }
    return {
      messages: page.map((row) => ({
        id: row.id,
        conversationId: row.conversation_id,
        senderId: row.sender_id,
        clientMsgId: row.client_msg_id,
        bodyText: row.body_text,
        createdAt: row.created_at,
        ...(byMessage.has(row.id) ? { attachments: byMessage.get(row.id) } : {}),
      })),
      nextCursor: !around && rows.length > limit ? page.at(-1).id : null,
    };
  });
};