import { pool, withTransaction } from '../db/pool.js';
import { ChatError, requireUuid } from './chatErrors.js';
import { assertCanSendMessage, authorizeGroupSend, assertCanReadConversationContent } from './conversationPermissions.js';
import { writeAudit } from '../lib/audit.js';
import { validateAttachment, storeAttachment, readAttachment, unlinkAttachment, publicAttachment } from './fileStorage.js';

const conflict = () => new ChatError(409, 'CLIENT_MSG_ID_CONFLICT', 'clientMsgId already used for another message');
const notFound = () => new ChatError(404, 'FILE_NOT_FOUND', 'File not available');
const toMessage = (row, file) => ({
  id: row.id,
  conversationId: row.conversation_id,
  senderId: row.sender_id,
  clientMsgId: row.client_msg_id,
  bodyText: row.body_text,
  createdAt: row.created_at,
  attachments: [publicAttachment(file)],
});

export const uploadAttachment = async ({ senderId, conversationId, clientMsgId, name, bytes, ip }) => {
  const sender = requireUuid(senderId, 'senderId');
  const cid = requireUuid(conversationId, 'conversationId');
  const clientId = requireUuid(clientMsgId, 'clientMsgId');
  const info = validateAttachment(name, bytes);
  let storedKey = null;
  try {
    return await withTransaction(async (db) => {
      // Same sender lock and rate limit as text messages, so REST and Socket.IO share the quota.
      const { rows: [user] } = await db.query('SELECT status, must_change_password FROM users WHERE id = $1 FOR UPDATE', [sender]);
      if (!user || user.status !== 'active' || user.must_change_password) throw new ChatError(403, 'SENDER_INACTIVE', 'Account cannot send messages');
      await assertCanSendMessage(db, cid, sender, { authorizeGroupSend });
      const { rows: [existing] } = await db.query('SELECT * FROM messages WHERE sender_id = $1 AND client_msg_id = $2', [sender, clientId]);
      if (existing) {
        if (existing.conversation_id !== cid || existing.body_text !== null) throw conflict();
        await assertCanReadConversationContent(db, cid, sender, { messageCreatedAt: existing.created_at });
        const { rows: files } = await db.query("SELECT * FROM files WHERE message_id = $1 AND status = 'ready'", [existing.id]);
        const oldFile = files[0];
        if (files.length !== 1 || oldFile.original_name !== info.originalName || Number(oldFile.size_bytes) !== info.sizeBytes || oldFile.mime_type !== info.mimeType) throw conflict();
        const oldBytes = await readAttachment(oldFile.storage_key, info.sizeBytes);
        if (!oldBytes.equals(bytes)) throw conflict();
        return { created: false, message: toMessage(existing, oldFile) };
      }
      const { rows: [{ total }] } = await db.query("SELECT COUNT(*)::int AS total FROM messages WHERE sender_id = $1 AND created_at > clock_timestamp() - INTERVAL '60 seconds'", [sender]);
      if (total >= 30) throw new ChatError(429, 'MESSAGE_RATE_LIMIT', 'Maximum 30 messages in 60 seconds');
      storedKey = await storeAttachment(bytes);
      const { rows: [message] } = await db.query(
        `INSERT INTO messages (conversation_id, sender_id, client_msg_id, body_text, created_at)
         VALUES ($1, $2, $3, NULL, clock_timestamp()) RETURNING *`, [cid, sender, clientId]);
      const { rows: [file] } = await db.query(
        `INSERT INTO files (message_id, conversation_id, uploaded_by, original_name, storage_key, status, mime_type, size_bytes)
         VALUES ($1, $2, $3, $4, $5, 'ready', $6, $7) RETURNING *`,
        [message.id, cid, sender, info.originalName, storedKey, info.mimeType, info.sizeBytes]);
      await writeAudit({ actorUserId: sender, eventType: 'FILE_UPLOAD', outcome: 'success', ip,
        metadata: { conversationId: cid, fileId: file.id, sizeBytes: info.sizeBytes } }, db);
      return { created: true, message: toMessage(message, file) };
    });
  } catch (error) {
    // A commit can be ambiguous after a connection failure; only remove an unreferenced file.
    if (storedKey) {
      try {
        const { rows } = await pool.query('SELECT 1 FROM files WHERE storage_key = $1', [storedKey]);
        if (!rows.length) await unlinkAttachment(storedKey);
      } catch { console.error('[file upload] deferred orphan cleanup'); }
    }
    throw error;
  }
};

export const downloadAttachment = async ({ fileId, userId, ip }) => {
  const id = requireUuid(fileId, 'fileId');
  return withTransaction(async (db) => {
    const { rows: [file] } = await db.query(
      `SELECT f.*, m.created_at AS message_created_at FROM files f
       JOIN messages m ON m.id = f.message_id AND m.conversation_id = f.conversation_id
       WHERE f.id = $1 AND f.status = 'ready'`, [id]);
    if (!file) throw notFound();
    // Lock membership during authorization/read; removal cannot complete until this read commits.
    const { rows: members } = await db.query(
      `SELECT id FROM conversation_members WHERE conversation_id = $1 AND user_id = $2
       AND left_at IS NULL FOR SHARE`, [file.conversation_id, userId]);
    if (!members.length) throw notFound();
    try {
      await assertCanReadConversationContent(db, file.conversation_id, userId, { messageCreatedAt: file.message_created_at });
    } catch (error) {
      if (error instanceof ChatError) throw notFound();
      throw error;
    }
    const bytes = await readAttachment(file.storage_key, Number(file.size_bytes));
    await writeAudit({ actorUserId: userId, eventType: 'FILE_DOWNLOAD', outcome: 'success', ip,
      metadata: { conversationId: file.conversation_id, fileId: id, sizeBytes: bytes.length } }, db);
    return { file: publicAttachment(file), bytes };
  });
};
