import { isIP } from 'node:net';
import { withTransaction } from '../db/pool.js';
import { sanitizeAuditMetadata, writeAudit } from '../lib/audit.js';
import { badInput } from './chatErrors.js';

const USERNAME = /^[A-Za-z0-9._-]{3,50}$/;
const EVENT = /^[A-Z][A-Z0-9_]{0,99}$/;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

function dateFilter(value, field) {
  if (value === undefined) return null;
  if (typeof value !== 'string' || !ISO.test(value)) throw badInput(field + ' không hợp lệ');
  const date = new Date(value);
  if (!Number.isFinite(date.getTime()) || date.toISOString() !== value) throw badInput(field + ' không hợp lệ');
  return value;
}

export async function listAuditLogs({ query, actorUserId, ip }) {
  const { eventType, outcome, username, before, limit: rawLimit, from: rawFrom, to: rawTo } = query;
  if (eventType !== undefined && (typeof eventType !== 'string' || !EVENT.test(eventType))) {
    throw badInput('eventType không hợp lệ');
  }
  if (outcome !== undefined && !['success', 'failure'].includes(outcome)) throw badInput('outcome không hợp lệ');
  if (username !== undefined && (typeof username !== 'string' || !USERNAME.test(username))) {
    throw badInput('username không hợp lệ');
  }
  if (before !== undefined && (typeof before !== 'string' || !/^[1-9]\d{0,18}$/.test(before)
      || BigInt(before) > 9223372036854775807n)) {
    throw badInput('before không hợp lệ');
  }
  const limit = rawLimit === undefined ? 30 : Number(rawLimit);
  if ((rawLimit !== undefined && (typeof rawLimit !== 'string' || !/^[1-9]\d*$/.test(rawLimit)))
      || !Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw badInput('limit phải từ 1 đến 100');
  }
  const from = dateFilter(rawFrom, 'from');
  const to = dateFilter(rawTo, 'to');
  if (from && to && from >= to) throw badInput('Khoảng thời gian không hợp lệ');

  const params = [];
  const where = [];
  const add = (clause, value) => {
    params.push(value);
    where.push(clause.replace('?', '$' + params.length));
  };
  if (eventType) add('a.event_type = ?', eventType);
  if (outcome) add('a.outcome = ?', outcome);
  if (username) add('LOWER(u.username) = LOWER(?::text)', username);
  if (from) add('a.created_at >= ?::timestamptz', from);
  if (to) add('a.created_at < ?::timestamptz', to);
  if (before) add('a.id < ?::bigint', before);
  params.push(limit + 1);

  return withTransaction(async (db) => {
    const { rows } = await db.query(
      `SELECT a.id, a.actor_user_id, u.username AS actor_username,
              a.event_type, a.outcome, a.client_ip, a.metadata_redacted, a.created_at
         FROM audit_logs a
         LEFT JOIN users u ON u.id = a.actor_user_id
         ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
         ORDER BY a.id DESC
         LIMIT $${params.length}`, params
    );
    const logs = rows.slice(0, limit).map((row) => ({
      id: String(row.id),
      actorUserId: row.actor_user_id,
      actorUsername: row.actor_username,
      eventType: row.event_type,
      outcome: row.outcome,
      clientIp: row.client_ip && isIP(row.client_ip) ? row.client_ip : null,
      metadata: sanitizeAuditMetadata(row.metadata_redacted),
      createdAt: row.created_at,
    }));

    const targetIds = [...new Set(logs.map((log) => log.metadata.targetUserId).filter(Boolean))];
    if (targetIds.length) {
      const { rows: targets } = await db.query('SELECT id, username FROM users WHERE id = ANY($1::uuid[])', [targetIds]);
      const names = new Map(targets.map((target) => [target.id, target.username]));
      for (const log of logs) {
        const name = names.get(log.metadata.targetUserId);
        if (name && !log.metadata.targetUsername) log.metadata.targetUsername = name;
      }
    }

    // Access to the audit log is itself audited. Do not include raw filter data.
    await writeAudit({ actorUserId, eventType: 'AUDIT_LOG_VIEW', outcome: 'success', ip }, db);
    return {
      logs,
      nextCursor: rows.length > limit ? logs.at(-1).id : null,
    };
  });
}
