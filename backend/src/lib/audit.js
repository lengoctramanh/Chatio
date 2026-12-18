import { pool } from '../db/pool.js';

// Only structured, expected fields are retained. Never expose arbitrary
// request bodies, URL paths/query strings, credentials, tokens or message text.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const USERNAME = /^[A-Za-z0-9._-]{3,50}$/;
const IDENTIFIER = /^[A-Za-z0-9_,.-]{1,100}$/;

export const sanitizeAuditMetadata = (metadata) => {
  if (typeof metadata === 'string') {
    try { metadata = JSON.parse(metadata); } catch { return {}; }
  }
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return {};
  const safe = {};
  for (const key of ['targetUserId', 'conversationId', 'fileId']) {
    if (typeof metadata[key] === 'string' && UUID.test(metadata[key])) safe[key] = metadata[key];
  }
  for (const key of ['username', 'targetUsername']) {
    if (typeof metadata[key] === 'string' && USERNAME.test(metadata[key])) safe[key] = metadata[key];
  }
  for (const key of ['reason', 'action', 'method', 'role', 'requiredRole', 'transport']) {
    if (typeof metadata[key] === 'string' && IDENTIFIER.test(metadata[key])) safe[key] = metadata[key];
  }
  for (const key of ['sizeBytes', 'memberCount']) {
    if (Number.isSafeInteger(metadata[key]) && metadata[key] >= 0) safe[key] = metadata[key];
  }
  if (typeof metadata.origin === 'string' && metadata.origin.length <= 200) {
    try {
      const origin = new URL(metadata.origin);
      if (['http:', 'https:'].includes(origin.protocol) && !origin.username && !origin.password) {
        safe.origin = origin.origin;
      }
    } catch { /* Ignore malformed origins. */ }
  }
  return safe;
};

const redact = (metadata) => metadata ? JSON.stringify(sanitizeAuditMetadata(metadata)) : null;

export const writeAudit = async (event, db = pool) => {
  try {
    await db.query(
      `INSERT INTO audit_logs
        (actor_user_id, event_type, outcome, client_ip, metadata_redacted)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        event.actorUserId ?? null,
        event.eventType,
        event.outcome,
        event.ip?.slice(0, 45) ?? null,
        redact(event.metadata),
      ]
    );
  } catch (error) {
    if (db !== pool) throw error;

    console.error('Không ghi được audit log');
  }
};