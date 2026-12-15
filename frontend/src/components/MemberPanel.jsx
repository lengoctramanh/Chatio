import { useEffect, useState } from 'react';
import {
  addMemberApi,
  listMembersApi,
  removeMemberApi,
} from '../api/conversations';

export default function MemberPanel({
  conversation,
  currentUserId,
  availableUsers,
  onMembersChanged,
  onClose,
}) {
  const conversationId = conversation.id;
  const conversationType = conversation.type;
  const conversationCreatedBy = conversation.createdBy;

  const [members, setMembers] = useState(conversation.members || []);
  const [loading, setLoading] = useState(conversationType === 'group');
  const [error, setError] = useState('');
  const [selectedUserId, setSelectedUserId] = useState('');
  const [busy, setBusy] = useState(false);

  const isOwner =
    conversationType === 'group' &&
    (members.some((m) => m.userId === currentUserId && m.memberRole === 'owner') ||
      conversationCreatedBy === currentUserId);

  useEffect(() => {
    if (conversationType !== 'group') return undefined;
    let active = true;
    listMembersApi(conversationId)
      .then((data) => {
        if (!active) return;
        const list = data.members || [];
        setMembers(list);
        setError('');
        onMembersChanged?.(conversationId, list);
      })
      .catch((err) => {
        if (!active) return;
        setError(err.message || 'Không tải được thành viên');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [conversationId, conversationType, onMembersChanged]);

  const memberIds = new Set(members.map((m) => m.userId));
  const candidates = availableUsers.filter(
    (u) => !memberIds.has(u.id || u.userId)
  );

  const handleAdd = async (e) => {
    e.preventDefault();
    if (!selectedUserId) return;
    setBusy(true);
    setError('');
    try {
      const data = await addMemberApi(conversationId, selectedUserId);
      setMembers(data.members || []);
      onMembersChanged?.(conversationId, data.members || []);
      setSelectedUserId('');
    } catch (err) {
      setError(err.message || 'Không thêm được thành viên');
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = async (userId) => {
    setBusy(true);
    setError('');
    try {
      const data = await removeMemberApi(conversationId, userId);
      setMembers(data.members || []);
      onMembersChanged?.(conversationId, data.members || []);
    } catch (err) {
      setError(err.message || 'Không xóa được thành viên');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="member-panel">
      <div className="panel-header">
        <h3>Thành viên ({members.length})</h3>
        <button type="button" className="icon-btn" onClick={onClose}>×</button>
      </div>

      {loading && <div className="muted">Đang tải thành viên...</div>}
      {error && <div className="banner error">{error}</div>}

      <ul className="member-list">
        {members.map((m) => (
          <li key={m.userId} className="member-row">
            <span>
              {m.username}{' '}
              {m.memberRole === 'owner' && <span className="badge">Chủ nhóm</span>}
              {m.userId === currentUserId && <span className="muted"> (Bạn)</span>}
            </span>
            {isOwner && m.userId !== currentUserId && (
              <button
                type="button"
                className="danger-btn small"
                disabled={busy}
                onClick={() => handleRemove(m.userId)}
              >
                Xóa
              </button>
            )}
          </li>
        ))}
      </ul>

      {isOwner && (
        <form className="add-member-form" onSubmit={handleAdd}>
          <select
            value={selectedUserId}
            onChange={(e) => setSelectedUserId(e.target.value)}
            disabled={busy || candidates.length === 0}
          >
            <option value="">-- Thêm thành viên --</option>
            {candidates.map((u) => (
              <option key={u.id || u.userId} value={u.id || u.userId}>
                {u.username}
              </option>
            ))}
          </select>
          <button type="submit" className="primary-btn small" disabled={busy || !selectedUserId}>
            Thêm
          </button>
        </form>
      )}
    </div>
  );
}