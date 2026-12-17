import { useState } from 'react';

const AVATAR_CLASSES = ['av-yellow', 'av-blue', 'av-green', 'av-purple', 'av-pink'];

function avatarClass(key) {
  let sum = 0;
  for (let i = 0; i < key.length; i++) sum += key.charCodeAt(i);
  return AVATAR_CLASSES[sum % AVATAR_CLASSES.length];
}

function getConversationTitle(conversation, currentUserId) {
  if (conversation.type === 'group') {
    return conversation.name || 'Nhóm chưa đặt tên';
  }
  const other = (conversation.members || []).find((m) => m.userId !== currentUserId);
  return other ? other.username : 'Chat riêng';
}

export default function ConversationList({
  conversations,
  loading,
  error,
  activeId,
  currentUserId,
  onSelect,
  onOpenCreate,
  onRefresh,
}) {
  const [query, setQuery] = useState('');

  const keyword = query.trim().toLowerCase();
  const filtered = conversations.filter((c) => {
    if (!keyword) return true;
    const title = getConversationTitle(c, currentUserId).toLowerCase();
    const members = (c.members || []).map((m) => m.username.toLowerCase()).join(' ');
    return title.includes(keyword) || members.includes(keyword);
  });

  return (
    <aside className="conversation-sidebar">
      <div className="sidebar-header">
        <h2>Hội thoại</h2>
        <div className="sidebar-actions">
          <button type="button" className="icon-btn" onClick={onRefresh} title="Tải lại">
            ↻
          </button>
          <button type="button" className="primary-btn small" onClick={onOpenCreate}>
            + Hội thoại mới
          </button>
        </div>
      </div>

      <div className="sidebar-search">
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Tìm cuộc trò chuyện..."
        />
      </div>

      {error && <div className="banner error">{error}</div>}

      {loading ? (
        <div className="empty-state">Đang tải danh sách chat...</div>
      ) : filtered.length === 0 ? (
        <div className="empty-state">
          {conversations.length === 0
            ? 'Chưa có hội thoại nào. Hãy tạo hội thoại mới.'
            : 'Không tìm thấy hội thoại phù hợp.'}
        </div>
      ) : (
        <ul className="conversation-list">
          {filtered.map((c) => {
            const title = getConversationTitle(c, currentUserId);
            const memberNames = (c.members || []).map((m) => m.username).join(', ');
            return (
              <li key={c.id}>
                <button
                  type="button"
                  className={`conversation-item ${activeId === c.id ? 'active' : ''}`}
                  onClick={() => onSelect(c)}
                >
                  <span className={`conv-avatar ${avatarClass(c.id + title)}`}>
                    {title.slice(0, 1).toUpperCase()}
                  </span>
                  <div className="conv-info">
                    <div className="conv-title-row">
                      <span className="conv-title">{title}</span>
                      {c.type === 'group' && <span className="badge">Nhóm</span>}
                    </div>
                    <div className="conv-members">
                      {(c.members?.length || 0)} thành viên: {memberNames}
                    </div>
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </aside>
  );
}