import { withTransaction } from '../db/pool.js';
import { ChatError, badInput, requireUuid } from './chatErrors.js';
import { assertCanReadConversationContent } from './conversationPermissions.js';

export const listConversationMessages = async ({
  conversationId,
  userId,
  rawLimit,
  rawBefore,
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

    const { rows } = await db.query(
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
    );

    const page = rows.slice(0, limit);
    return {
      messages: page.map((row) => ({
        id: row.id,
        conversationId: row.conversation_id,
        senderId: row.sender_id,
        clientMsgId: row.client_msg_id,
        bodyText: row.body_text,
        createdAt: row.created_at,
      })),
      nextCursor: rows.length > limit ? page.at(-1).id : null,
    };
  });
};