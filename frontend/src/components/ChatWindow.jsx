import { useEffect, useRef, useState } from 'react';
import { useMessages } from '../hooks/useMessages';
import MemberPanel from './MemberPanel';

const AVATAR_CLASSES = ['av-yellow', 'av-blue', 'av-green', 'av-purple', 'av-pink'];

function avatarClass(key) {
  let sum = 0;
  for (let i = 0; i < key.length; i++) sum += key.charCodeAt(i);
  return AVATAR_CLASSES[sum % AVATAR_CLASSES.length];
}

function getTitle(conversation, currentUserId) {
  if (conversation.type === 'group') return conversation.name || 'Nhóm';
  const other = (conversation.members || []).find((m) => m.userId !== currentUserId);
  return other ? other.username : 'Chat riêng';
}

export default function ChatWindow({
  conversation,
  currentUser,
  online,
  availableUsers,
  onBack,
  onAccessRevoked,
  onPasswordChangeRequired,
  onMembersChanged,
}) {
  const [text, setText] = useState('');
  const [showMembers, setShowMembers] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const areaRef = useRef(null);
  const bottomRef = useRef(null);
  const prevScrollHeightRef = useRef(0);

  const {
    messages,
    nextCursor,
    loading,
    loadingMore,
    error,
    rateLimitUntil,
    loadMore,
    sendMessage,
    retryMessage,
  } = useMessages({
    conversationId: conversation.id,
    currentUserId: currentUser.id,
    onAccessRevoked,
    onPasswordChangeRequired,
  });

  useEffect(() => {
    if (!rateLimitUntil) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [rateLimitUntil]);

  const firstMessageKey = messages.length > 0 ? messages[0].id || messages[0].clientMsgId : null;
  const lastMessageKey =
    messages.length > 0
      ? messages[messages.length - 1].id || messages[messages.length - 1].clientMsgId
      : null;

  useEffect(() => {
    if (prevScrollHeightRef.current > 0 && areaRef.current) {
      const diff = areaRef.current.scrollHeight - prevScrollHeightRef.current;
      areaRef.current.scrollTop += diff;
      prevScrollHeightRef.current = 0;
    }
  }, [firstMessageKey]);

  useEffect(() => {
    if (!loading && lastMessageKey && prevScrollHeightRef.current === 0) {
      bottomRef.current?.scrollIntoView({ block: 'end' });
    }
  }, [lastMessageKey, loading]);

  const countdown = rateLimitUntil > now
    ? Math.max(0, Math.ceil((rateLimitUntil - now) / 1000))
    : 0;

  const handleLoadMore = () => {
    if (areaRef.current) {
      prevScrollHeightRef.current = areaRef.current.scrollHeight;
    }
    loadMore();
  };

  const handleSend = async (e) => {
    e.preventDefault();
    const value = text.trim();
    if (!value || countdown > 0) return;
    setText('');
    await sendMessage(value);
  };

  const title = getTitle(conversation, currentUser.id);
  const memberSummary = (conversation.members || []).map((m) => m.username).join(', ');

  return (
    <main className="chat-window">
      <header className="chat-header">
        <div className="chat-header-left">
          <button type="button" className="back-btn" onClick={onBack} aria-label="Quay lại">
            ←
          </button>
          <span className={`conv-avatar ${avatarClass(conversation.id + title)}`}>
            {title.slice(0, 1).toUpperCase()}
          </span>
          <div>
            <h2>{title}</h2>
            <div className="chat-header-sub">{memberSummary}</div>
          </div>
        </div>
        {conversation.type === 'group' && (
          <button
            type="button"
            className="secondary-btn small"
            onClick={() => setShowMembers((v) => !v)}
          >
            Thành viên
          </button>
        )}
      </header>

      {!online && (
        <div className="banner warning">
          Bạn đang ngoại tuyến. Tin nhắn sẽ báo lỗi và có thể thử lại khi có mạng.
        </div>
      )}

      {error && <div className="banner error">{error}</div>}

      <div className="chat-body">
        <section className="message-area" ref={areaRef}>
          {nextCursor && (
            <div className="load-more-row">
              <button
                type="button"
                className="secondary-btn small"
                onClick={handleLoadMore}
                disabled={loadingMore}
              >
                {loadingMore ? 'Đang tải tin cũ...' : 'Tải tin cũ hơn'}
              </button>
            </div>
          )}

          {loading ? (
            <div className="empty-state">Đang tải tin nhắn...</div>
          ) : messages.length === 0 ? (
            <div className="empty-state">Chưa có tin nhắn nào. Hãy gửi tin đầu tiên!</div>
          ) : (
            <ul className="message-list">
              {messages.map((msg) => {
                const mine = msg.senderId === currentUser.id;
                const sender = (conversation.members || []).find(
                  (m) => m.userId === msg.senderId
                );
                const senderName = sender?.username || 'Thành viên';
                return (
                  <li key={msg.id || msg.clientMsgId} className={`message-row ${mine ? 'mine' : ''}`}>
                    {!mine && (
                      <span className={`message-avatar ${avatarClass(senderName)}`}>
                        {senderName.slice(0, 1).toUpperCase()}
                      </span>
                    )}
                    <div className={`message-bubble ${msg._status === 'failed' ? 'failed' : ''}`}>
                      {!mine && <div className="sender-name">{senderName}</div>}
                      <div className="message-text">{msg.bodyText}</div>
                      <div className="message-meta">
                        {new Date(msg.createdAt).toLocaleTimeString('vi-VN', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                        {msg._status === 'sending' && ' • Đang gửi...'}
                        {msg._status === 'failed' && ' • Gửi lỗi'}
                      </div>
                      {msg._status === 'failed' && (
                        <div className="message-error-row">
                          <span className="error-text">{msg._error}</span>
                          <button
                            type="button"
                            className="small-btn"
                            onClick={() => retryMessage(msg)}
                          >
                            Thử lại
                          </button>
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          <div ref={bottomRef} />
        </section>

        {showMembers && (
          <MemberPanel
            conversation={conversation}
            currentUserId={currentUser.id}
            availableUsers={availableUsers}
            onMembersChanged={onMembersChanged}
            onClose={() => setShowMembers(false)}
          />
        )}
      </div>

      <form className="message-input-form" onSubmit={handleSend}>
        <input
          type="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={
            countdown > 0
              ? `Bị giới hạn gửi, thử lại sau ${countdown}s`
              : 'Nhập tin nhắn...'
          }
          maxLength={4000}
          disabled={countdown > 0}
        />
        <button type="submit" className="primary-btn" disabled={countdown > 0 || !text.trim()}>
          Gửi
        </button>
      </form>
    </main>
  );
}