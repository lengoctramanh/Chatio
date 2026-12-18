import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from '../api/client';
import { listMessagesApi, sendMessageApi } from '../api/conversations';
import { getSocket } from '../socket/socketClient';
import { createClientMsgId } from '../utils/uuid';
import { uploadFileApi } from '../api/files';

function mergeMessages(existing, incomingList) {
  const map = new Map();
  const byClientId = new Map();

  const add = (msg, isIncoming) => {
    if (!msg) return;
    if (msg.clientMsgId && byClientId.has(msg.clientMsgId)) {
      const tempKey = byClientId.get(msg.clientMsgId);
      const tempMsg = map.get(tempKey);
      if (tempMsg && tempMsg.id !== msg.id) {
        if (!String(tempMsg.id).startsWith('temp-') || (isIncoming && msg.id)) {
          map.delete(tempKey);
        }
      }
    }

    const key = msg.id || `client:${msg.clientMsgId}`;
    const prev = map.get(key);
    if (prev) {
      const prevStatus = prev._status;
      const incomingStatus = msg._status;
      let nextStatus = 'sent';
      if (incomingStatus === 'sending' || incomingStatus === 'failed') {
        nextStatus = incomingStatus;
      } else if (!isIncoming && (prevStatus === 'sending' || prevStatus === 'failed')) {
        nextStatus = prevStatus;
      } else if (isIncoming && prevStatus === 'sending') {
        nextStatus = 'sent';
      }
      map.set(key, {
        ...prev,
        ...msg,
        _status: msg._status || nextStatus,
      });
    } else {
      map.set(key, { ...msg, _status: msg._status || 'sent' });
    }

    if (msg.clientMsgId) {
      byClientId.set(msg.clientMsgId, key);
    }
  };

  for (const m of existing || []) add(m, false);
  for (const m of incomingList || []) add(m, true);

  const savedClientIds = new Set();
  for (const m of map.values()) {
    if (m.id && !String(m.id).startsWith('temp-') && m.clientMsgId) {
      savedClientIds.add(m.clientMsgId);
    }
  }
  for (const [key, m] of map.entries()) {
    if (String(m.id).startsWith('temp-') && m.clientMsgId && savedClientIds.has(m.clientMsgId)) {
      map.delete(key);
    }
  }

  return Array.from(map.values()).sort((a, b) => {
    const ta = new Date(a.createdAt).getTime();
    const tb = new Date(b.createdAt).getTime();
    if (ta !== tb) return ta - tb;
    return String(a.id || a.clientMsgId).localeCompare(String(b.id || b.clientMsgId));
  });
}

export function useMessages({
  conversationId,
  currentUserId,
  onAccessRevoked,
  onPasswordChangeRequired,
}) {
  const [messages, setMessages] = useState([]);
  const [nextCursor, setNextCursor] = useState(null);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [rateLimitUntil, setRateLimitUntil] = useState(0);
  const activeConversationRef = useRef(conversationId);
  const needResyncRef = useRef(false);

  useEffect(() => {
    activeConversationRef.current = conversationId;
  }, [conversationId]);

  const revokeCurrentConversation = useCallback(
    (targetId, message) => {
      if (activeConversationRef.current !== targetId) return;
      const s = getSocket();
      if (s.connected) s.emit('conversation:leave', { conversationId: targetId });
      setMessages([]);
      setNextCursor(null);
      onAccessRevoked?.(
        targetId,
        message || 'Bạn không còn quyền truy cập hội thoại này.'
      );
    },
    [onAccessRevoked]
  );

  const handleAuthzError = useCallback(
    (err) => {
      if (!(err instanceof ApiError)) return false;
      if (err.code === 'PASSWORD_CHANGE_REQUIRED') {
        onPasswordChangeRequired?.();
        return true;
      }
      if (err.status === 401) return true;
      if (activeConversationRef.current !== conversationId) return true;
      if (err.status === 403 && err.code !== 'CSRF_INVALID') {
        revokeCurrentConversation(
          conversationId,
          err.message || 'Bạn không còn quyền truy cập hội thoại này.'
        );
        return true;
      }
      return false;
    },
    [conversationId, onPasswordChangeRequired, revokeCurrentConversation]
  );

  const loadInitial = useCallback(async () => {
    if (!conversationId) {
      setMessages([]);
      setNextCursor(null);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const data = await listMessagesApi(conversationId, { limit: 30 });
      if (activeConversationRef.current !== conversationId) return;
      const asc = [...(data.messages || [])].reverse();
      setMessages((prev) => mergeMessages(prev, asc));
      setNextCursor(data.nextCursor ?? null);
    } catch (err) {
      if (activeConversationRef.current !== conversationId) return;
      if (!handleAuthzError(err)) {
        setError(err.message || 'Không tải được lịch sử tin nhắn');
      }
    } finally {
      if (activeConversationRef.current === conversationId) setLoading(false);
    }
  }, [conversationId, handleAuthzError]);

  useEffect(() => {
    setMessages([]);
    setNextCursor(null);
    setError('');
    loadInitial();
  }, [loadInitial]);

  const loadMore = useCallback(async () => {
    if (!conversationId || !nextCursor || loadingMore) return;
    setLoadingMore(true);
    setError('');
    try {
      const data = await listMessagesApi(conversationId, { limit: 30, before: nextCursor });
      if (activeConversationRef.current !== conversationId) return;
      const olderAsc = [...(data.messages || [])].reverse();
      setMessages((prev) => mergeMessages(prev, olderAsc));
      setNextCursor(data.nextCursor ?? null);
    } catch (err) {
      if (activeConversationRef.current !== conversationId) return;
      if (!handleAuthzError(err)) {
        setError(err.message || 'Không tải được tin cũ');
      }
    } finally {
      if (activeConversationRef.current === conversationId) setLoadingMore(false);
    }
  }, [conversationId, nextCursor, loadingMore, handleAuthzError]);

  const mergeIncomingMessage = useCallback((incoming) => {
    setMessages((prev) => mergeMessages(prev, [{ ...incoming, _status: 'sent' }]));
  }, []);

  useEffect(() => {
    if (!conversationId) return undefined;
    const s = getSocket();
    const joinedConversationId = conversationId;

    const joinRoom = () => {
      s.emit('conversation:join', { conversationId: joinedConversationId }, (ack) => {
        if (!ack) return;
        if (activeConversationRef.current !== joinedConversationId) return;

        const code = String(ack.error?.code || ack.code || '').toUpperCase();
        const status = Number(ack.error?.status || ack.status || 0);

        if (ack.ok === false || ack.error) {
          if (
            code === 'FORBIDDEN' ||
            status === 403 ||
            code === 'CONVERSATION_NOT_FOUND' ||
            status === 404
          ) {
            revokeCurrentConversation(
              joinedConversationId,
              ack.error?.message || 'Bạn không còn quyền truy cập hội thoại này.'
            );
          }
        }
      });
    };

    const handleConnect = () => {
      joinRoom();
      if (needResyncRef.current) {
        needResyncRef.current = false;
        loadInitial();
      }
    };

    const handleDisconnect = (reason) => {
      if (reason !== 'io client disconnect') {
        needResyncRef.current = true;
      }
    };

    const handleMessageCreated = (payload) => {
      const msg = payload?.message ?? payload;
      if (!msg || msg.conversationId !== joinedConversationId) return;
      if (activeConversationRef.current !== joinedConversationId) return;
      mergeIncomingMessage(msg);
    };

    const handleConversationRemoved = (payload) => {
      const removedId = payload?.conversationId ?? payload?.id;
      if (!removedId || removedId !== joinedConversationId) return;
      revokeCurrentConversation(joinedConversationId, 'Bạn đã bị xóa khỏi hội thoại này.');
    };

    if (s.connected) joinRoom();
    s.on('connect', handleConnect);
    s.on('disconnect', handleDisconnect);
    s.on('message:created', handleMessageCreated);
    s.on('conversation:removed', handleConversationRemoved);

    return () => {
      s.off('connect', handleConnect);
      s.off('disconnect', handleDisconnect);
      s.off('message:created', handleMessageCreated);
      s.off('conversation:removed', handleConversationRemoved);
      if (s.connected) {
        s.emit('conversation:leave', { conversationId: joinedConversationId });
      }
    };
  }, [conversationId, mergeIncomingMessage, loadInitial, revokeCurrentConversation]);

  const sendWithClientMsgId = useCallback(
    async ({ clientMsgId, bodyText, existingTempId }) => {
      const tempId = existingTempId || `temp-${clientMsgId}`;

      setMessages((prev) => {
        const exists = prev.some((m) => m.clientMsgId === clientMsgId);
        if (exists) {
          return prev.map((m) =>
            m.clientMsgId === clientMsgId ? { ...m, _status: 'sending', _error: '' } : m
          );
        }
        const optimistic = {
          id: tempId,
          conversationId,
          senderId: currentUserId,
          clientMsgId,
          bodyText,
          createdAt: new Date().toISOString(),
          _status: 'sending',
          _error: '',
        };
        return [...prev, optimistic];
      });

      try {
        const result = await sendMessageApi(conversationId, { clientMsgId, bodyText });
        if (activeConversationRef.current !== conversationId) return;
        const saved = result.message;
        setMessages((prev) => {
          const withoutTemp = prev.filter(
            (m) => m.clientMsgId !== clientMsgId && m.id !== saved.id
          );
          return mergeMessages(withoutTemp, [{ ...saved, _status: 'sent' }]);
        });
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) return;
        if (activeConversationRef.current !== conversationId) return;
        if (handleAuthzError(err)) return;

        if (err instanceof ApiError && err.status === 429) {
          const wait = err.retryAfter || 60;
          setRateLimitUntil(Date.now() + wait * 1000);
          setMessages((prev) =>
            prev.map((m) =>
              m.clientMsgId === clientMsgId
                ? { ...m, _status: 'failed', _error: `Quá giới hạn gửi. Thử lại sau ${wait}s.` }
                : m
            )
          );
          return;
        }

        setMessages((prev) =>
          prev.map((m) =>
            m.clientMsgId === clientMsgId
              ? { ...m, _status: 'failed', _error: err.message || 'Gửi thất bại' }
              : m
          )
        );
      }
    },
    [conversationId, currentUserId, handleAuthzError]
  );

  const sendMessage = useCallback(
    async (bodyText) => {
      const trimmed = bodyText.trim();
      if (!trimmed) return;
      const clientMsgId = createClientMsgId();
      await sendWithClientMsgId({ clientMsgId, bodyText: trimmed });
    },
    [sendWithClientMsgId]
  );

  const sendFile = useCallback(async (file, clientMsgId) => {
    try {
      const result = await uploadFileApi(conversationId, file, clientMsgId);
      if (activeConversationRef.current === conversationId && result?.message) {
        mergeIncomingMessage(result.message);
      }
      return result;
    } catch (err) {
      handleAuthzError(err);
      if (err instanceof ApiError && err.status === 429) {
        setRateLimitUntil(Date.now() + (err.retryAfter || 60) * 1000);
      }
      throw err;
    }
  }, [conversationId, handleAuthzError, mergeIncomingMessage]);

  const retryMessage = useCallback(
    async (failedMsg) => {
      await sendWithClientMsgId({
        clientMsgId: failedMsg.clientMsgId,
        bodyText: failedMsg.bodyText,
        existingTempId: failedMsg.id,
      });
    },
    [sendWithClientMsgId]
  );

  return {
    messages,
    nextCursor,
    loading,
    loadingMore,
    error,
    rateLimitUntil,
    loadMore,
    sendMessage,
    sendFile,
    retryMessage,
    mergeIncomingMessage,
    reload: loadInitial,
  };
}