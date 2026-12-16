import { Server } from 'socket.io';
import { config } from '../config.js';
import { writeAudit } from '../lib/audit.js';
import { findActiveSession, getActiveSessionWithoutTouch } from '../lib/sessions.js';
import { pool } from '../db/pool.js';
import { ChatError, badInput, requireUuid } from '../services/chatErrors.js';
import { authorizeGroupSend, assertCanViewConversation } from '../services/conversationPermissions.js';
import { sendTextMessage } from '../services/messageService.js';

export const conversationRoom = (conversationId) => `conversation:${conversationId}`;
export const userRoom = (userId) => `user:${userId}`;

const parseCookies = (cookieHeader = '') => {
  const cookies = {};
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      cookies[key] = decodeURIComponent(val);
    } catch {
      cookies[key] = val;
    }
  }
  return cookies;
};

const isAllowedOrigin = (req) => {
  const origin = req.headers?.origin;
  if (origin === undefined) return true;
  const normalized = String(origin).replace(/\/+$/, '');
  if (!normalized || normalized === 'null') return false;
  const host = req.headers?.host;
  const proto = req.headers['x-forwarded-proto'] || 'http';
  const ownOrigin = host ? `${proto}://${host}` : null;
  return (ownOrigin && normalized === ownOrigin) || config.allowedOrigins.includes(normalized);
};

const verifySocketSession = async (socket) => {
  const cookies = parseCookies(socket.request?.headers?.cookie || '');
  const token = cookies[config.session.cookieName];
  const session = await findActiveSession(token);
  if (!session) {
    throw new ChatError(401, 'UNAUTHENTICATED', 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn');
  }
  if (session.user.status !== 'active') {
    throw new ChatError(403, 'ACCOUNT_INACTIVE', 'Tài khoản không còn hoạt động');
  }
  if (session.user.mustChangePassword) {
    throw new ChatError(403, 'PASSWORD_CHANGE_REQUIRED', 'Bạn cần đổi mật khẩu trước khi tiếp tục');
  }
  socket.data.user = session.user;
  socket.data.sessionId = session.sessionId;
  return session;
};

const formatSocketError = (error) => {
  if (error instanceof ChatError) {
    return { code: error.code, message: error.message, status: error.status };
  }
  return { code: 'INTERNAL_ERROR', message: 'Không thể hoàn tất yêu cầu', status: 500 };
};

export const disconnectRevokedUserSockets = async (target, userId) => {
  const io = target?.get ? target.get('io') : target;
  if (!io || !userId) return;
  const sockets = await io.in(userRoom(userId)).fetchSockets();
  for (const s of sockets) {
    s.disconnect(true);
  }
};

export const emitMessageCreated = async (target, message) => {
  try {
    const io = target?.get ? target.get('io') : target;
    if (!io || !message?.conversationId) return;
    const room = conversationRoom(message.conversationId);
    const sockets = await io.in(room).fetchSockets();
    const payload = { message };

    for (const s of sockets) {
      try {
        const rawCookieHeader = s.handshake?.headers?.cookie || s.request?.headers?.cookie || '';
        const cookies = parseCookies(rawCookieHeader);
        const token = cookies[config.session.cookieName];
        const session = token ? await getActiveSessionWithoutTouch(token) : null;

        if (!session || session.user.status !== 'active' || session.user.mustChangePassword) {
          s.leave(room);
          s.disconnect(true);
          continue;
        }

        s.data.user = session.user;
        s.data.sessionId = session.sessionId;

        await assertCanViewConversation(pool, message.conversationId, session.user.id);
        s.emit('message:created', payload);
      } catch {
        try {
          s.leave(room);
        } catch {}
      }
    }
  } catch (err) {
    console.error('[emitMessageCreated] failed:', err);
  }
};

export const kickUserFromConversationRoom = async (target, conversationId, userId) => {
  const io = target?.get ? target.get('io') : target;
  if (!io || !conversationId || !userId) return;
  const room = conversationRoom(conversationId);
  const sockets = await io.in(userRoom(userId)).fetchSockets();
  for (const s of sockets) {
    s.leave(room);
    s.emit('conversation:removed', { conversationId, userId });
  }
};

export const attachSocketServer = (httpServer, app = null) => {
  const io = new Server(httpServer, {
    maxHttpBufferSize: 64 * 1024,
    path: '/socket.io',
    cors: {
      origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        const normalized = String(origin).replace(/\/+$/, '');
        if (normalized === 'null') return callback(new Error('ORIGIN_NOT_ALLOWED'), false);
        if (config.allowedOrigins.includes(normalized)) return callback(null, true);
        return callback(new Error('ORIGIN_NOT_ALLOWED'), false);
      },
      credentials: true,
    },
  });

  if (app) {
    app.set('io', io);
  }

  io.use(async (socket, next) => {
    try {
      if (!isAllowedOrigin(socket.request)) {
        await writeAudit({
          actorUserId: null,
          eventType: 'ACCESS_DENIED',
          outcome: 'failure',
          ip: socket.handshake?.address || null,
          metadata: {
            transport: 'socket.io',
            reason: 'origin_not_allowed',
            origin: socket.request?.headers?.origin ?? null,
          },
        });
        return next(new Error('ORIGIN_NOT_ALLOWED'));
      }
      await verifySocketSession(socket);
      return next();
    } catch (error) {
      return next(new Error(error instanceof ChatError ? error.code : 'UNAUTHENTICATED'));
    }
  });

  io.on('connection', (socket) => {
    socket.join(userRoom(socket.data.user.id));

    socket.on('conversation:join', async (payload, ack) => {
      try {
        await verifySocketSession(socket);
        const convId = requireUuid(payload?.conversationId, 'conversationId');
        await assertCanViewConversation(pool, convId, socket.data.user.id);
        await socket.join(conversationRoom(convId));
        if (typeof ack === 'function') ack({ ok: true, conversationId: convId });
      } catch (error) {
        const errPayload = formatSocketError(error);
        if (typeof ack === 'function') ack({ ok: false, error: errPayload });
        socket.emit('socket:error', errPayload);
      }
    });

    socket.on('conversation:leave', async (payload, ack) => {
      try {
        const convId = requireUuid(payload?.conversationId, 'conversationId');
        await socket.leave(conversationRoom(convId));
        if (typeof ack === 'function') ack({ ok: true, conversationId: convId });
      } catch (error) {
        const errPayload = formatSocketError(error);
        if (typeof ack === 'function') ack({ ok: false, error: errPayload });
        socket.emit('socket:error', errPayload);
      }
    });

    socket.on('message:send', async (payload, ack) => {
      try {
        if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
          throw badInput();
        }
        await verifySocketSession(socket);

        const result = await sendTextMessage({
          senderId: socket.data.user.id,
          conversationId: payload.conversationId,
          clientMsgId: payload.clientMsgId,
          bodyText: payload.bodyText,
          authorizeGroupSend,
        });

        if (result.created) {
          try {
            await emitMessageCreated(io, result.message);
          } catch (emitErr) {
            console.error('[socket message:send] realtime emit failed after save:', emitErr);
          }
        }

        if (typeof ack === 'function') {
          ack({ ok: true, created: result.created, message: result.message });
        }
      } catch (error) {
        const errPayload = formatSocketError(error);
        if (typeof ack === 'function') ack({ ok: false, error: errPayload });
        socket.emit('socket:error', errPayload);
      }
    });
  });

  return io;
};
