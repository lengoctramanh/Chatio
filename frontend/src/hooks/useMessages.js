import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from '../api/client';
import { listMessagesApi, sendMessageApi } from '../api/conversations';
import { createClientMsgId } from '../utils/uuid';

export function useMessages({ conversationId, currentUserId, onAccessRevoked, onPasswordChangeRequired }) {
  const [messages, setMessages] = useState([]);
  const [nextCursor, setNextCursor] = useState(null);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [rateLimitUntil, setRateLimitUntil] = useState(0);
  const activeConversationRef = useRef(conversationId);

  useEffect(() => {
    activeConversationRef.current = conversationId;
  }, [conversationId]);

  const handleAuthzError = useCallback(
    (err) => {
      if (!(err instanceof ApiError)) return false;
      if (err.code === 'PASSWORD_CHANGE_REQUIRED') {
        onPasswordChangeRequired?.();
        return true;
      }
      if (err.status === 403 && err.code !== 'CSRF_INVALID') {
        setMessages([]);
        setNextCursor(null);
        onAccessRevoked?.(conversationId, err.message || 'Bạn không còn quyền truy cập hội thoại này.');
        return true;
      }
      return false;
    },
    [conversationId, onAccessRevoked, onPasswordChangeRequired]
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
      // Backend trả DESC (mới nhất trước) -> đảo thành ASC để hiển thị
      const asc = [...(data.messages || [])].reverse();
      setMessages(asc);
      setNextCursor(data.nextCursor ?? null);
    } catch (err) {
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
      setMessages((prev) => {
        const seen = new Set(prev.map((m) => m.id));
        const filtered = olderAsc.filter((m) => !seen.has(m.id));
        return [...filtered, ...prev];
      });
      setNextCursor(data.nextCursor ?? null);
    } catch (err) {
      if (!handleAuthzError(err)) {
        setError(err.message || 'Không tải được tin cũ');
      }
    } finally {
      setLoadingMore(false);
    }
  }, [conversationId, nextCursor, loadingMore, handleAuthzError]);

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
          return [...withoutTemp, { ...saved, _status: 'sent' }];
        });
      } catch (err) {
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

  const retryMessage = useCallback(
    async (failedMsg) => {
      // Giữ nguyên clientMsgId khi thử lại để backend chống trùng
      await sendWithClientMsgId({
        clientMsgId: failedMsg.clientMsgId,
        bodyText: failedMsg.bodyText,
        existingTempId: failedMsg.id,
      });
    },
    [sendWithClientMsgId]
  );

  // Hàm gộp tin nhắn chuẩn bị cho Task 7 (Socket.IO) theo message.id
  const mergeIncomingMessage = useCallback((incoming) => {
    setMessages((prev) => {
      const byId = prev.findIndex((m) => m.id === incoming.id);
      if (byId !== -1) {
        const copy = [...prev];
        copy[byId] = { ...copy[byId], ...incoming, _status: 'sent' };
        return copy;
      }
      const byClientId = prev.findIndex(
        (m) => m.clientMsgId && m.clientMsgId === incoming.clientMsgId
      );
      if (byClientId !== -1) {
        const copy = [...prev];
        copy[byClientId] = { ...incoming, _status: 'sent' };
        return copy;
      }
      return [...prev, { ...incoming, _status: 'sent' }];
    });
  }, []);

  return {
    messages,
    nextCursor,
    loading,
    loadingMore,
    error,
    rateLimitUntil,
    loadMore,
    sendMessage,
    retryMessage,
    mergeIncomingMessage,
    reload: loadInitial,
  };
}