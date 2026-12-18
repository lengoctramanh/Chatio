import { useEffect, useMemo, useState } from 'react';
import {
  listAdminUsersApi, updateUserStatusApi, adminResetPasswordApi, revokeUserSessionsApi, adminUpdateUserEmailApi,
} from '../api/authExtra';

export default function AdminUserList({ refreshKey }) {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [selectedUser, setSelectedUser] = useState(null);
  const [newPassword, setNewPassword] = useState('');
  const [emailUser, setEmailUser] = useState(null);
  const [newEmail, setNewEmail] = useState('');

  const counts = useMemo(() => ({
    total: users.filter((user) => user.role === 'user').length,
    active: users.filter((user) => user.role === 'user' && user.status === 'active').length,
    locked: users.filter((user) => user.role === 'user' && user.status === 'locked').length,
  }), [users]);

  const filteredUsers = useMemo(() => users.filter((user) => {
    const matchesName = user.username.toLowerCase().includes(query.trim().toLowerCase());
    const matchesStatus = filter === 'all' || user.status === filter;
    return matchesName && matchesStatus;
  }), [users, query, filter]);

  useEffect(() => {
    let active = true;
    listAdminUsersApi()
      .then((data) => {
        if (active) {
          setUsers(data.users || []);
          setError('');
        }
      })
      .catch((err) => { if (active) setError(err.message || 'Không tải được danh sách tài khoản.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [refreshKey]);

  async function loadUsers() {
    const data = await listAdminUsersApi();
    setUsers(data.users || []);
  }

  async function runAction(action, successMessage, refresh = true) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await action();
      setMessage(successMessage);
      if (refresh) await loadUsers();
    } catch (err) {
      setError(err.message || 'Thao tác không thành công.');
    } finally {
      setBusy(false);
    }
  }

  function handleStatus(user) {
    if (user.status === 'disabled') return;
    const status = user.status === 'active' ? 'locked' : 'active';
    const label = status === 'locked' ? 'khóa' : 'mở khóa';
    if (!window.confirm(`Bạn có muốn ${label} tài khoản ${user.username}?${status === 'locked' ? ' Các phiên đăng nhập hiện tại sẽ bị thu hồi.' : ''}`)) return;
    runAction(() => updateUserStatusApi(user.id, status), `Đã ${label} tài khoản ${user.username}.`);
  }

  function handleRevoke(user) {
    if (!window.confirm(`Thu hồi toàn bộ phiên đăng nhập của ${user.username}? Người dùng sẽ phải đăng nhập lại.`)) return;
    runAction(() => revokeUserSessionsApi(user.id), `Đã thu hồi phiên đăng nhập của ${user.username}.`);
  }

  async function handleEmailUpdate(event) {
    event.preventDefault();
    if (!emailUser || !newEmail.trim()) return;
    await runAction(async () => {
      await adminUpdateUserEmailApi(emailUser.id, newEmail.trim());
      setEmailUser(null);
      setNewEmail('');
    }, 'Đã cập nhật email. Người dùng phải đăng nhập lại và xác minh email mới.');
  }

  async function handleReset(event) {
    event.preventDefault();
    if (!selectedUser || newPassword.length < 15) {
      setError('Mật khẩu tạm phải có ít nhất 15 ký tự.');
      return;
    }
    const targetName = selectedUser.username;
    await runAction(async () => {
      await adminResetPasswordApi(selectedUser.id, newPassword);
      setSelectedUser(null);
      setNewPassword('');
    }, `Đã cấp mật khẩu tạm cho ${targetName}. Hãy chuyển mật khẩu qua kênh riêng.`);
  }

  return (
    <>
      <div className="admin-stats" aria-label="Tổng quan tài khoản">
        <div className="admin-stat"><span>Tài khoản người dùng</span><strong>{loading ? '—' : counts.total}</strong><small>Không tính admin</small></div>
        <div className="admin-stat"><span>Đang hoạt động</span><strong>{loading ? '—' : counts.active}</strong><small>Có thể đăng nhập</small></div>
        <div className="admin-stat"><span>Đã khóa</span><strong>{loading ? '—' : counts.locked}</strong><small>Không thể đăng nhập</small></div>
      </div>

      <section className="admin-panel admin-list-panel" aria-labelledby="admin-list-title">
        <div className="admin-list-header">
          <div><h2 id="admin-list-title">Danh sách tài khoản</h2><p>Xem trạng thái và quản lý quyền truy cập của từng người dùng.</p></div>
          <button type="button" className="admin-refresh" disabled={busy || loading} onClick={() => runAction(loadUsers, 'Đã cập nhật danh sách tài khoản.', false)}>↻ Làm mới</button>
        </div>
        {error && <div className="admin-notice error" role="alert">{error}</div>}
        {message && <div className="admin-notice success" role="status">{message}</div>}

        <div className="admin-list-tools">
          <label className="admin-search" htmlFor="admin-user-search">
            <span aria-hidden="true">⌕</span>
            <input id="admin-user-search" type="search" placeholder="Tìm theo tên đăng nhập..." value={query} onChange={(event) => setQuery(event.target.value)} />
          </label>
          <label className="admin-filter" htmlFor="admin-user-filter">
            <span>Trạng thái</span>
            <select id="admin-user-filter" value={filter} onChange={(event) => setFilter(event.target.value)}>
              <option value="all">Tất cả</option>
              <option value="active">Hoạt động</option>
              <option value="locked">Đã khóa</option>
              <option value="disabled">Vô hiệu hóa</option>
            </select>
          </label>
        </div>

        {loading ? <p className="admin-empty">Đang tải danh sách...</p> : filteredUsers.length === 0 ? (
          <p className="admin-empty">{users.length === 0 && !error ? 'Chưa có tài khoản nào. Hãy tạo người dùng ở khung bên phải.' : 'Không tìm thấy tài khoản phù hợp.'}</p>
        ) : (
          <div className="admin-table-wrap">
            <table className="admin-user-table">
              <thead><tr><th scope="col">Tài khoản</th><th scope="col">Email doanh nghiệp</th><th scope="col">Vai trò</th><th scope="col">Trạng thái</th><th scope="col">Mật khẩu</th><th scope="col">Thao tác</th></tr></thead>
              <tbody>{filteredUsers.map((user) => (
                <tr key={user.id}>
                  <td><div className="admin-user-cell"><span className="admin-avatar" aria-hidden="true">{user.username.slice(0, 1).toUpperCase()}</span><strong>{user.username}</strong></div></td>
                  <td><div>{user.email || 'Chưa thiết lập'}</div><small className="admin-muted">{!user.emailAllowed ? 'Cần cập nhật email' : user.emailVerified ? 'Đã xác minh' : 'Chưa xác minh'}</small></td>
                  <td>{user.role === 'admin' ? 'Quản trị viên' : 'Người dùng'}</td>
                  <td><span className={`account-status ${user.status}`}>{user.status === 'active' ? 'Hoạt động' : user.status === 'locked' ? 'Đã khóa' : 'Vô hiệu hóa'}</span></td>
                  <td>{user.mustChangePassword ? <span className="admin-password-state">Chờ đổi lần đầu</span> : <span className="admin-muted">Đã đổi</span>}</td>
                  <td>{user.role === 'user' ? (
                    <div className="admin-actions">
                      {user.status !== 'disabled' && <button type="button" className={user.status === 'active' ? 'admin-action danger' : 'admin-action'} disabled={busy} onClick={() => handleStatus(user)}>{user.status === 'active' ? 'Khóa' : 'Mở khóa'}</button>}
                      <button type="button" className="admin-action" disabled={busy} onClick={() => { setError(''); setEmailUser(user); setNewEmail(user.email || ''); }}>Cập nhật email</button>
                      <button type="button" className="admin-action" disabled={busy} onClick={() => { setError(''); setSelectedUser(user); setNewPassword(''); }}>Cấp mật khẩu tạm</button>
                      <button type="button" className="admin-action" disabled={busy} onClick={() => handleRevoke(user)}>Thu hồi phiên</button>
                    </div>
                  ) : <span className="admin-muted">Tài khoản admin</span>}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
        <div className="admin-list-footer">Hiển thị {filteredUsers.length} / {users.length} tài khoản</div>
      </section>

      {emailUser && <div className="admin-dialog-backdrop">
        <section className="admin-dialog" role="dialog" aria-modal="true" aria-labelledby="admin-email-title">
          <h2 id="admin-email-title">Cập nhật email doanh nghiệp</h2>
          <p>Tài khoản <strong>{emailUser.username}</strong> sẽ bị đăng xuất và phải xác minh email mới.</p>
          {error && <div className="admin-notice error" role="alert">{error}</div>}
          <form className="admin-form" onSubmit={handleEmailUpdate}>
            <label htmlFor="admin-update-email">Email doanh nghiệp mới
              <input id="admin-update-email" type="email" maxLength={254} required value={newEmail} onChange={(event) => setNewEmail(event.target.value)} disabled={busy} />
            </label>
            <div className="admin-dialog-actions">
              <button type="button" className="admin-outline-button" disabled={busy} onClick={() => { setEmailUser(null); setNewEmail(''); setError(''); }}>Hủy</button>
              <button type="submit" className="admin-submit" disabled={busy}>{busy ? 'Đang xử lý...' : 'Lưu email'}</button>
            </div>
          </form>
        </section>
      </div>}

      {selectedUser && <div className="admin-dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) { setSelectedUser(null); setNewPassword(''); } }}>
        <section className="admin-dialog" role="dialog" aria-modal="true" aria-labelledby="admin-reset-title">
          <div className="admin-dialog-header"><span className="admin-section-icon blue">↺</span><button type="button" aria-label="Đóng" className="admin-dialog-close" disabled={busy} onClick={() => { setSelectedUser(null); setNewPassword(''); }}>×</button></div>
          <h2 id="admin-reset-title">Cấp mật khẩu tạm</h2>
          <p>Tài khoản <strong>{selectedUser.username}</strong> sẽ bị đăng xuất khỏi mọi phiên và phải đổi mật khẩu sau khi đăng nhập lại.</p>
          {error && <div className="admin-notice error" role="alert">{error}</div>}
          <form className="admin-form" onSubmit={handleReset}>
            <label htmlFor="admin-reset-password">Mật khẩu tạm mới
              <input id="admin-reset-password" type="password" autoComplete="new-password" minLength={15} maxLength={256} required value={newPassword} onChange={(event) => setNewPassword(event.target.value)} disabled={busy} placeholder="Tối thiểu 15 ký tự" />
            </label>
            <div className="admin-dialog-actions">
              <button type="button" className="admin-outline-button" disabled={busy} onClick={() => { setSelectedUser(null); setNewPassword(''); }}>Hủy</button>
              <button type="submit" className="admin-submit" disabled={busy}>{busy ? 'Đang xử lý...' : 'Xác nhận cấp lại'}</button>
            </div>
          </form>
        </section>
      </div>}
    </>
  );
}
