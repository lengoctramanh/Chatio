import { withTransaction } from '../db/pool.js';
import { ChatError, badInput, requireUuid } from './chatErrors.js';
import { assertCanReadConversationContent } from './conversationPermissions.js';

const MAX_QUERY_CHARS = 100;
const DEFAULT_LIMIT = 30;
const MAX_LIMIT = 100;

export const searchConversationMessages = async ({ conversationId, userId, rawQuery, rawLimit, rawBefore }) => {
  const id = requireUuid(conversationId, 'conversationId');
  if (typeof rawQuery !== 'string' || !rawQuery.trim() || [...rawQuery].length > MAX_QUERY_CHARS || rawQuery.includes('\0')) {
    throw badInput('q must contain 1 to 100 characters');
  }
  const q = rawQuery.trim();
  const limit = rawLimit === undefined ? DEFAULT_LIMIT : Number(rawLimit);
  if ((rawLimit !== undefined && (typeof rawLimit !== 'string' || !/^[1-9]\d*$/.test(rawLimit))) ||
      !Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
    throw badInput('limit must be between 1 and 100');
  }
  const before = rawBefore === undefined ? null : requireUuid(rawBefore, 'before');

  return withTransaction(async (db) => {
    await assertCanReadConversationContent(db, id, userId);
    // As with message history, membership is locked until the read completes.
    const { rows: members } = await db.query(
      `SELECT id FROM conversation_members
       WHERE conversation_id = $1 AND user_id = $2 AND left_at IS NULL FOR SHARE`,
      [id, userId]
    );
    if (!members.length) throw new ChatError(403, 'FORBIDDEN', 'Conversation access denied');

    // Use literal substring matching (not LIKE wildcards) and bound parameters.
    // The joined_at check is performed in SQL at full timestamp precision.
    const visibleMatches = `FROM messages msg
      JOIN conversations c ON c.id = msg.conversation_id
      JOIN conversation_members mine ON mine.conversation_id = c.id
        AND mine.user_id = $2 AND mine.left_at IS NULL
      JOIN users sender ON sender.id = msg.sender_id
      WHERE msg.conversation_id = $1 AND c.status = 'active'
        AND (c.type = 'direct' OR (c.type = 'group' AND msg.created_at >= mine.joined_at))
        AND msg.body_text IS NOT NULL
        AND strpos(lower(msg.body_text), lower($3::text)) > 0`;

    if (before) {
      const boundary = await db.query(`SELECT 1 ${visibleMatches} AND msg.id = $4`, [id, userId, q, before]);
      // Do not expose whether a cursor exists outside the visible search results.
      if (!boundary.rows.length) throw badInput('Invalid search cursor');
    }

    const { rows } = await db.query(
      `SELECT msg.id, msg.conversation_id, msg.sender_id, msg.client_msg_id,
              msg.body_text, msg.created_at, sender.username AS sender_username
       ${visibleMatches}
       AND ($4::uuid IS NULL OR (msg.created_at, msg.id) <
         (SELECT old.created_at, old.id FROM messages old WHERE old.id = $4 AND old.conversation_id = $1))
       ORDER BY msg.created_at DESC, msg.id DESC
       LIMIT $5`, [id, userId, q, before, limit + 1]);

    const page = rows.slice(0, limit);
    return {
      messages: page.map((msg) => ({
        id: msg.id,
        conversationId: msg.conversation_id,
        senderId: msg.sender_id,
        senderUsername: msg.sender_username,
        clientMsgId: msg.client_msg_id,
        bodyText: msg.body_text,
        createdAt: msg.created_at,
      })),
      nextCursor: rows.length > limit ? page.at(-1).id : null,
    };
  });
};
