import { useEffect, useState } from 'react';
import {
  listAdminUsersApi,
  updateUserStatusApi,
  adminResetPasswordApi,
  revokeUserSessionsApi,
} from '../api/authExtra';

export default function AdminUserList({ refreshKey }) {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [selectedUser, setSelectedUser] = useState(null);
  const [newPassword, setNewPassword] = useState('');

  async function loadUsers() {
    const data = await listAdminUsersApi();
    setUsers(data.users || []);
  }

  useEffect(() => {
    let active = true;

    listAdminUsersApi()
      .then((data) => {
        if (active) setUsers(data.users || []);
      })
      .catch((err) => {
        if (active) setError(err.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [refreshKey]);

  async function runAction(action, successMessage) {
    setBusy(true);
    setError('');
    setMessage('');

    try {
      await action();
      setMessage(successMessage);
      await loadUsers();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function handleStatus(user) {
    const status = user.status === 'active'
      ? 'locked'
      : 'active';

    const label = status === 'locked'
      ? 'khóa'
      : 'mở khóa';

    if (!window.confirm(
      `Bạn có muốn ${label} ${user.username}?`
    )) return;

    runAction(
      () => updateUserStatusApi(user.id, status),
      `Đã ${label} tài khoản ${user.username}`
    );
  }

  function handleRevoke(user) {
    if (!window.confirm(
      `Thu hồi toàn bộ phiên của ${user.username}?`
    )) return;

    runAction(
      () => revokeUserSessionsApi(user.id),
      'Đã thu hồi phiên đăng nhập'
    );
  }

  async function handleReset(e) {
    e.preventDefault();

    if (!selectedUser || newPassword.length < 15) {
      setError('Mật khẩu phải có ít nhất 15 ký tự');
      return;
    }

    await runAction(async () => {
      await adminResetPasswordApi(
        selectedUser.id,
        newPassword
      );

      setSelectedUser(null);
      setNewPassword('');
    }, 'Đã cấp lại mật khẩu tạm');
  }

  return (
    <section>
      <h3>Danh sách tài khoản ({users.length})</h3>

      {error && <div className="banner error">{error}</div>}
      {message && <div className="banner info">{message}</div>}

      {loading && <p>Đang tải danh sách...</p>}

      <div style={{ overflowX: 'auto' }}>
        <table className="admin-user-table">
          <thead>
            <tr>
              <th>Username</th>
              <th>Vai trò</th>
              <th>Trạng thái</th>
              <th>Thao tác</th>
            </tr>
          </thead>

          <tbody>
            {users.map((user) => (
              <tr key={user.id}>
                <td>{user.username}</td>

                <td>{user.role}</td>

                <td>
                  <span className={`account-status ${user.status}`}>
                    {user.status === 'active'
                      ? 'Hoạt động'
                      : user.status === 'locked'
                        ? 'Đã khóa'
                        : 'Vô hiệu hóa'}
                  </span>
                </td>

                <td>
                  {user.role === 'user' ? (
                    <div className="admin-actions">
                      <button
                        type="button"
                        className="secondary-btn small"
                        disabled={busy}
                        onClick={() => handleStatus(user)}
                      >
                        {user.status === 'active'
                          ? 'Khóa'
                          : 'Mở khóa'}
                      </button>

                      <button
                        type="button"
                        className="secondary-btn small"
                        disabled={busy}
                        onClick={() => {
                          setSelectedUser(user);
                          setNewPassword('');
                        }}
                      >
                        Reset mật khẩu
                      </button>

                      <button
                        type="button"
                        className="danger-btn small"
                        disabled={busy}
                        onClick={() => handleRevoke(user)}
                      >
                        Thu hồi phiên
                      </button>
                    </div>
                  ) : (
                    <span>Quản trị viên</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {selectedUser && (
        <form
          onSubmit={handleReset}
          style={{ marginTop: 16 }}
        >
          <h3>
            Cấp lại mật khẩu cho {selectedUser.username}
          </h3>

          <label>
            Mật khẩu tạm (ít nhất 15 ký tự)
            <input
              type="password"
              autoComplete="new-password"
              minLength={15}
              maxLength={256}
              required
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
            />
          </label>

          <div className="admin-actions">
            <button
              className="primary-btn"
              type="submit"
              disabled={busy}
            >
              Xác nhận
            </button>

            <button
              className="secondary-btn"
              type="button"
              disabled={busy}
              onClick={() => {
                setSelectedUser(null);
                setNewPassword('');
              }}
            >
              Hủy
            </button>
          </div>
        </form>
      )}
    </section>
  );
}