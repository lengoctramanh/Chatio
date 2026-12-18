import { Server } from 'socket.io';
import { config } from '../config.js';
import { writeAudit } from '../lib/audit.js';
import { findActiveSession, getActiveSessionWithoutTouch } from '../lib/sessions.js';
import { pool } from '../db/pool.js';
import { ChatError, badInput, requireUuid } from '../services/chatErrors.js';
import { authorizeGroupSend, assertCanViewConversation, assertCanReadConversationContent } from '../services/conversationPermissions.js';
import { sendTextMessage } from '../services/messageService.js';

export const conversationRoom = (conversationId) => `conversation:${conversationId}`;
export const userRoom = (userId) => `user:${userId}`;
const needsAdminEmailVerification = (user) => user.role === 'admin' && !user.emailVerified;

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
  if (needsAdminEmailVerification(session.user)) {
    throw new ChatError(403, 'ADMIN_EMAIL_VERIFICATION_REQUIRED', 'Admin cần xác minh email trước khi tiếp tục');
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

const readSocketSession = async (socket) => {
  const raw = socket.handshake?.headers?.cookie || socket.request?.headers?.cookie || '';
  const token = parseCookies(raw)[config.session.cookieName];
  return token ? getActiveSessionWithoutTouch(token) : null;
};

const disconnectInvalidSocket = (socket) => {
  socket.emit('socket:error', {
    code: 'UNAUTHENTICATED', status: 401,
    message: 'Session expired or revoked',
  });
  socket.disconnect(true);
};

export const disconnectRevokedUserSockets = async (target, userId, sessionId = null) => {
  try {
    const io = target?.get ? target.get('io') : target;
    if (!io || !userId) return;
    const sockets = await io.in(userRoom(userId)).fetchSockets();
    for (const s of sockets) {
      if (sessionId && s.data.sessionId !== sessionId) continue;
      if (sessionId) {
        disconnectInvalidSocket(s);
        continue;
      }
      // Do not disconnect a new, valid login made after revocation.
      const session = await readSocketSession(s);
      if (!session || session.user.mustChangePassword || session.user.status !== 'active' || needsAdminEmailVerification(session.user)) {
        disconnectInvalidSocket(s);
      }
    }
  } catch (error) {
    console.error('[disconnectRevokedUserSockets] failed:', error.message);
  }
};

// Send only a refresh signal to authenticated current members, even if they
// have not joined the conversation room. The REST API remains the source of truth.
export const emitConversationEvent = async (
  target, conversationId, event, details = {}, { onlyUserId = null, messageCreatedAt = null } = {}
) => {
  try {
    const io = target?.get ? target.get('io') : target;
    if (!io || !conversationId) return;
    const { rows } = await pool.query(
      `SELECT m.user_id FROM conversation_members m
       JOIN conversations c ON c.id = m.conversation_id
       WHERE m.conversation_id = $1 AND m.left_at IS NULL AND c.status = 'active'`,
      [conversationId]
    );
    const ids = rows.map((row) => row.user_id).filter((id) => !onlyUserId || id === onlyUserId);
    if (!ids.length) return;
    const sockets = await io.in(ids.map(userRoom)).fetchSockets();
    for (const s of sockets) {
      try {
        const session = await readSocketSession(s);
        if (!session || session.user.status !== 'active' || session.user.mustChangePassword || needsAdminEmailVerification(session.user)) {
          disconnectInvalidSocket(s);
          continue;
        }
        if (!ids.includes(session.user.id)) continue;
        await assertCanReadConversationContent(pool, conversationId, session.user.id, { messageCreatedAt });
        s.emit(event, { ...details, conversationId });
      } catch {
        // Membership or session can change while an event is being dispatched.
      }
    }
  } catch (error) {
    console.error('[emitConversationEvent] failed:', error.message);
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

        if (!session || session.user.status !== 'active' || session.user.mustChangePassword || needsAdminEmailVerification(session.user)) {
          s.leave(room);
          disconnectInvalidSocket(s);
          continue;
        }

        s.data.user = session.user;
        s.data.sessionId = session.sessionId;

        await assertCanReadConversationContent(pool, message.conversationId, session.user.id, {
          messageCreatedAt: message.createdAt,
        });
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
  if (message?.conversationId) {
    await emitConversationEvent(target, message.conversationId, 'conversation:updated',
      { senderId: message.senderId }, { messageCreatedAt: message.createdAt });
  }
};

export const kickUserFromConversationRoom = async (target, conversationId, userId) => {
  const io = target?.get ? target.get('io') : target;
  if (!io || !conversationId || !userId) return;
  const room = conversationRoom(conversationId);
  const sockets = await io.in(userRoom(userId)).fetchSockets();
  for (const s of sockets) {
    s.leave(room);
    const session = await readSocketSession(s);
    if (!session || session.user.mustChangePassword || session.user.status !== 'active' || needsAdminEmailVerification(session.user)) {
      disconnectInvalidSocket(s);
      continue;
    }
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

    // A passive connection must not renew an idle session.
    let checkingSession = false;
    const sessionTimer = setInterval(async () => {
      if (checkingSession || !socket.connected) return;
      checkingSession = true;
      try {
        const session = await readSocketSession(socket);
        if (socket.connected && (!session || session.user.mustChangePassword || session.user.status !== 'active' || needsAdminEmailVerification(session.user))) {
          disconnectInvalidSocket(socket);
        }
      } catch (error) {
        console.error('[socket session check] failed:', error.message);
      } finally {
        checkingSession = false;
      }
    }, 30_000);
    sessionTimer.unref?.();
    socket.once('disconnect', () => clearInterval(sessionTimer));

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
