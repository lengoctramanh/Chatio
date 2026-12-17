import { useState } from 'react';
import { useAuth } from '../context/AuthContext';

export default function ChangePasswordPage() {
  const { user, changePassword, logout } = useAuth();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (newPassword.length < 15) {
      setError('Mật khẩu mới phải tối thiểu 15 ký tự.');
      return;
    }
    if (newPassword === currentPassword) {
      setError('Mật khẩu mới phải khác mật khẩu hiện tại.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Xác nhận mật khẩu mới không khớp.');
      return;
    }

    setSubmitting(true);
    try {
      await changePassword(currentPassword, newPassword);
    } catch (err) {
      setError(err.message || 'Đổi mật khẩu thất bại');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-page">
      <form className="auth-card" onSubmit={handleSubmit}>
        <h1>Đổi mật khẩu lần đầu</h1>
        <p className="auth-subtitle">
          Tài khoản <strong>{user?.username}</strong> cần đổi mật khẩu trước khi sử dụng Chatio.
        </p>

        {error && <div className="banner error">{error}</div>}

        <label>
          Mật khẩu hiện tại
          <input
            type="password"
            autoComplete="current-password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            required
            disabled={submitting}
          />
        </label>

        <label>
          Mật khẩu mới (tối thiểu 15 ký tự)
          <input
            type="password"
            autoComplete="new-password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            required
            disabled={submitting}
          />
        </label>

        <label>
          Xác nhận mật khẩu mới
          <input
            type="password"
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            required
            disabled={submitting}
          />
        </label>

        <button type="submit" className="primary-btn" disabled={submitting}>
          {submitting ? 'Đang cập nhật...' : 'Đổi mật khẩu'}
        </button>
        <button type="button" className="secondary-btn" onClick={() => logout()}>
          Đăng xuất
        </button>
      </form>
    </div>
  );
}