import { useState } from 'react';
import { useAuth } from '../context/AuthContext';

export default function ChangePasswordPage() {
  const { user, changePassword, logout } = useAuth();

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const mustChangePassword = user?.mustChangePassword;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setMessage('');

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
      const result = await changePassword(currentPassword, newPassword);
      if (result?.confirmationRequired) {
        setCurrentPassword('');
        setNewPassword('');
        setConfirmPassword('');
        setMessage(result.message || 'Hãy mở email để xác nhận yêu cầu trong 15 phút.');
        return;
      }
      window.location.replace('/');
    } catch (err) {
      setError(err.message || 'Đổi mật khẩu thất bại');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-page">
      <form className="auth-card" onSubmit={handleSubmit}>
        <h1>
          {mustChangePassword
            ? 'Đổi mật khẩu lần đầu'
            : 'Đổi mật khẩu'}
        </h1>

        <p className="auth-subtitle">
          {mustChangePassword
            ? 'Bạn cần đổi mật khẩu trước khi sử dụng Chatio.'
            : 'Thay đổi mật khẩu để bảo vệ tài khoản của bạn.'}
        </p>

        {message && <div className="banner info" role="status">{message} Liên kết có hiệu lực 15 phút.</div>}

        {error && (
          <div className="banner error">
            {error}
          </div>
        )}

        <label>
          Mật khẩu hiện tại
          <input
            type="password"
            autoComplete="current-password"
            value={currentPassword}
            onChange={(e) => {
              setCurrentPassword(e.target.value);
            }}
            required
            maxLength={256}
            disabled={submitting}
          />
        </label>

        <label>
          Mật khẩu mới (tối thiểu 15 ký tự)
          <input
            type="password"
            autoComplete="new-password"
            value={newPassword}
            onChange={(e) => {
              setNewPassword(e.target.value);
            }}
            required
            minLength={15}
            maxLength={256}
            disabled={submitting}
          />
        </label>

        <label>
          Xác nhận mật khẩu mới
          <input
            type="password"
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => {
              setConfirmPassword(e.target.value);
            }}
            required
            minLength={15}
            maxLength={256}
            disabled={submitting}
          />
        </label>

        <button
          type="submit"
          className="primary-btn"
          disabled={submitting}
        >
          {submitting
            ? 'Đang cập nhật...'
            : 'Đổi mật khẩu'}
        </button>

        {!mustChangePassword && (
          <button
            type="button"
            className="secondary-btn"
            disabled={submitting}
            onClick={() => {
              window.location.href = '/account';
            }}
          >
            Quay lại cài đặt
          </button>
        )}

        <button
          type="button"
          className="secondary-btn"
          onClick={() => logout()}
          disabled={submitting}
        >
          Đăng xuất
        </button>
      </form>
    </div>
  );
}