import { useState } from 'react';

export default function CreateChatModal({
  availableUsers,
  currentUserId,
  onClose,
  onCreateDirect,
  onCreateGroup,
}) {
  const [tab, setTab] = useState('direct');
  const [peerUserId, setPeerUserId] = useState('');
  const [groupName, setGroupName] = useState('');
  const [selectedIds, setSelectedIds] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const others = availableUsers.filter((u) => u.id !== currentUserId && u.userId !== currentUserId);

  const toggleMember = (id) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      if (tab === 'direct') {
        if (!peerUserId) {
          setError('Hãy chọn một người để bắt đầu hội thoại riêng.');
          setSubmitting(false);
          return;
        }
        await onCreateDirect(peerUserId);
      } else {
        if (!groupName.trim()) {
          setError('Hãy nhập tên nhóm.');
          setSubmitting(false);
          return;
        }
        await onCreateGroup(groupName.trim(), selectedIds);
      }
      onClose();
    } catch (err) {
      setError(err.message || 'Không thể tạo hội thoại');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <form className="modal-card" onSubmit={handleSubmit}>
        <div className="modal-header">
          <h3>Tạo hội thoại mới</h3>
          <button type="button" onClick={onClose} className="icon-btn">×</button>
        </div>

        <div className="tabs">
          <button
            type="button"
            className={tab === 'direct' ? 'active' : ''}
            onClick={() => setTab('direct')}
          >
            Hội thoại riêng
          </button>
          <button
            type="button"
            className={tab === 'group' ? 'active' : ''}
            onClick={() => setTab('group')}
          >
            Hội thoại nhóm
          </button>
        </div>

        {error && <div className="banner error">{error}</div>}

        {others.length === 0 && (
          <div className="banner info">
            Chưa có danh sách người dùng khả dụng. Cần backend bổ sung API danh sách người dùng
            (ví dụ <code>GET /api/users</code>) hoặc tạo nhóm chứa thành viên hiện có.
          </div>
        )}

        {tab === 'direct' ? (
          <label>
            Chọn người trò chuyện
            <select
              value={peerUserId}
              onChange={(e) => setPeerUserId(e.target.value)}
              disabled={submitting || others.length === 0}
            >
              <option value="">-- Chọn người dùng --</option>
              {others.map((u) => (
                <option key={u.id || u.userId} value={u.id || u.userId}>
                  {u.username}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <>
            <label>
              Tên nhóm
              <input
                type="text"
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
                placeholder="Ví dụ: Nhóm Đồ án"
                maxLength={100}
                disabled={submitting}
              />
            </label>

            <div className="user-checkbox-list">
              <div className="field-label">Thành viên ban đầu (có thể bỏ trống):</div>
              {others.length === 0 ? (
                <div className="muted">Không có người dùng khác trong danh sách.</div>
              ) : (
                others.map((u) => {
                  const id = u.id || u.userId;
                  return (
                    <label key={id} className="checkbox-row">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(id)}
                        onChange={() => toggleMember(id)}
                        disabled={submitting}
                      />
                      <span>{u.username}</span>
                    </label>
                  );
                })
              )}
            </div>
          </>
        )}

        <div className="modal-footer">
          <button type="button" className="secondary-btn" onClick={onClose} disabled={submitting}>
            Hủy
          </button>
          <button type="submit" className="primary-btn" disabled={submitting}>
            {submitting ? 'Đang tạo...' : 'Tạo'}
          </button>
        </div>
      </form>
    </div>
  );
}