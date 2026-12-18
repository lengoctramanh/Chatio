import { useEffect, useRef, useState } from 'react';
import { useMessages } from '../hooks/useMessages';
import MemberPanel from './MemberPanel';
import MessageSearchPanel from './MessageSearchPanel';
import { listMessagesApi } from '../api/conversations';
import FileAttachment from './FileAttachment';
import FileUploadButton from './FileUploadButton';
import { formatFileSize, validateSelectedFile } from '../api/files';
import { createClientMsgId } from '../utils/uuid';

const AVATAR_CLASSES = ['av-yellow', 'av-blue', 'av-green', 'av-purple', 'av-pink'];

function highlightText(text, keyword) {
  if (!keyword) return text;
  const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const expression = new RegExp(escaped, 'giu');
  const parts = [];
  let from = 0;
  for (const match of text.matchAll(expression)) {
    parts.push(text.slice(from, match.index));
    parts.push(<mark key={match.index} className="message-search-highlight">{match[0]}</mark>);
    from = match.index + match[0].length;
  }
  parts.push(text.slice(from));
  return parts;
}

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
  const [showSearch, setShowSearch] = useState(false);
  const [selectedMatch, setSelectedMatch] = useState(null);
  const [contextPage, setContextPage] = useState(null);
  const [contextError, setContextError] = useState('');
  const [now, setNow] = useState(() => Date.now());
  const [fileDraft, setFileDraft] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [fileError, setFileError] = useState('');
  const uploadLock = useRef(false);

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
    sendFile,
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
    if (!selectedMatch && prevScrollHeightRef.current > 0 && areaRef.current) {
      const diff = areaRef.current.scrollHeight - prevScrollHeightRef.current;
      areaRef.current.scrollTop += diff;
      prevScrollHeightRef.current = 0;
    }
  }, [firstMessageKey, selectedMatch]);

  useEffect(() => {
    if (!selectedMatch && !loading && lastMessageKey && prevScrollHeightRef.current === 0) {
      bottomRef.current?.scrollIntoView({ block: 'end' });
    }
  }, [lastMessageKey, loading, selectedMatch]);

  const targetId = selectedMatch?.id;
  const targetInLive = Boolean(targetId && messages.some((message) => message.id === targetId));
  const contextMode = Boolean(targetId && !targetInLive);
  const visibleMessages = contextMode
    ? (contextPage?.id === targetId ? contextPage.messages : [])
    : messages;
  const waitingForContext = contextMode && contextPage?.id !== targetId && !contextError;

  useEffect(() => {
    if (!targetId || targetInLive) return undefined;
    const controller = new AbortController();
    listMessagesApi(conversation.id, { around: targetId, limit: 31, signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) {
          setContextPage({ id: targetId, messages: [...data.messages].reverse() });
        }
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        if (err.code === 'PASSWORD_CHANGE_REQUIRED' || err.code === 'EMAIL_VERIFICATION_REQUIRED') {
          onPasswordChangeRequired?.();
        } else if (err.status === 403 || err.status === 404) {
          onAccessRevoked?.(conversation.id, err.message);
        } else {
          setContextError(err.message || 'Không thể tải vị trí tin nhắn.');
        }
      });
    return () => controller.abort();
  }, [targetId, targetInLive, conversation.id, onAccessRevoked, onPasswordChangeRequired]);

  useEffect(() => {
    if (!targetId || waitingForContext) return undefined;
    const frame = requestAnimationFrame(() => {
      areaRef.current?.querySelector(`[data-message-id="${CSS.escape(targetId)}"]`)
        ?.scrollIntoView({ block: 'center' });
    });
    return () => cancelAnimationFrame(frame);
  }, [targetId, waitingForContext, targetInLive, contextPage, loading]);

  const selectMatch = (match) => {
    setContextError('');
    setSelectedMatch(match);
    if (!match) setContextPage(null);
  };

  const closeSearch = () => {
    selectMatch(null);
    setShowSearch(false);
  };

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

  const selectFile = (file) => {
    if (uploadLock.current) return;
    const validation = validateSelectedFile(file);
    setFileError(validation);
    if (validation) {
      setFileDraft(null);
      return;
    }
    setFileDraft({ file, clientMsgId: createClientMsgId() });
  };

  const sendSelectedFile = async () => {
    if (!fileDraft || uploadLock.current || countdown > 0 || !online) return;
    uploadLock.current = true;
    setUploading(true);
    setFileError('');
    try {
      const result = await sendFile(fileDraft.file, fileDraft.clientMsgId);
      if (!result?.message) throw new Error('Máy chủ chưa xác nhận tệp đã gửi.');
      setFileDraft(null);
    } catch (err) {
      // Keep the draft and its clientMsgId for an idempotent retry.
      const messages = {
        FILE_TOO_LARGE: 'Tệp vượt quá giới hạn 10 MB.',
        UNSUPPORTED_FILE_TYPE: 'Định dạng hoặc nội dung tệp không hợp lệ.',
        CLIENT_MSG_ID_CONFLICT: 'Yêu cầu gửi tệp bị trùng. Vui lòng chọn lại tệp.',
        MESSAGE_RATE_LIMIT: 'Bạn gửi quá nhanh. Vui lòng thử lại sau.',
      };
      setFileError(messages[err.code] || err.message || 'Gửi tệp thất bại. Vui lòng thử lại.');
    } finally {
      uploadLock.current = false;
      setUploading(false);
    }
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
        <div className="chat-header-actions">
          <button
            type="button"
            className="secondary-btn small"
            aria-expanded={showSearch}
            onClick={() => showSearch ? closeSearch() : setShowSearch(true)}
          >
            Tìm tin nhắn
          </button>
        {conversation.type === 'group' && (
          <button
            type="button"
            className="secondary-btn small"
            onClick={() => setShowMembers((v) => !v)}
          >
            Thành viên
          </button>
        )}
        </div>
      </header>

      {showSearch && (
        <MessageSearchPanel
          conversationId={conversation.id}
          onClose={closeSearch}
          onSelectMatch={selectMatch}
          onAccessRevoked={onAccessRevoked}
        />
      )}

      {!online && (
        <div className="banner warning">
          Bạn đang ngoại tuyến. Tin nhắn sẽ báo lỗi và có thể thử lại khi có mạng.
        </div>
      )}

      {error && <div className="banner error">{error}</div>}

      <div className="chat-body">
        <section className="message-area" ref={areaRef}>
          {nextCursor && !contextMode && (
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

          {contextError && <div className="banner error">{contextError}</div>}
          {contextMode && <div className="load-more-row"><button type="button" className="secondary-btn small" onClick={closeSearch}>Về tin nhắn mới nhất</button></div>}
          {(waitingForContext || (!contextMode && loading)) ? (
            <div className="empty-state">Đang tải tin nhắn...</div>
          ) : visibleMessages.length === 0 ? (
            <div className="empty-state">Chưa có tin nhắn nào. Hãy gửi tin đầu tiên!</div>
          ) : (
            <ul className="message-list">
              {visibleMessages.map((msg) => {
                const mine = msg.senderId === currentUser.id;
                const sender = (conversation.members || []).find(
                  (m) => m.userId === msg.senderId
                );
                const senderName = sender?.username || 'Thành viên';
                return (
                  <li key={msg.id || msg.clientMsgId} data-message-id={msg.id} className={`message-row ${mine ? 'mine' : ''} ${msg.id === targetId ? 'message-search-selected' : ''}`}>
                    {!mine && (
                      <span className={`message-avatar ${avatarClass(senderName)}`}>
                        {senderName.slice(0, 1).toUpperCase()}
                      </span>
                    )}
                    <div className={`message-bubble ${msg._status === 'failed' ? 'failed' : ''}`}>
                      {!mine && <div className="sender-name">{senderName}</div>}
                      {msg.bodyText && <div className="message-text">{highlightText(msg.bodyText, selectedMatch?.keyword)}</div>}
                      {msg.attachments?.map((file) => <FileAttachment key={file.id} file={file} />)}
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

      {fileDraft && (
        <div className="file-draft" aria-live="polite">
          <span className="file-type-icon" aria-hidden="true">FILE</span>
          <div className="file-attachment-info">
            <strong>{fileDraft.file.name}</strong>
            <span>{formatFileSize(fileDraft.file.size)}{uploading ? ' · Đang gửi...' : ''}</span>
          </div>
          <button type="button" className="secondary-btn small" disabled={uploading}
            onClick={() => { setFileDraft(null); setFileError(''); }}>Hủy</button>
          <button type="button" className="primary-btn small" disabled={uploading || countdown > 0 || !online}
            onClick={sendSelectedFile}>{uploading ? 'Đang gửi...' : fileError ? 'Thử lại' : 'Gửi tệp'}</button>
        </div>
      )}
      {fileError && <p className="file-draft-error" role="alert">{fileError}</p>}
      <form className="message-input-form" onSubmit={handleSend}>
        <FileUploadButton disabled={uploading || countdown > 0} onSelect={selectFile} />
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