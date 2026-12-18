import { useState } from 'react';
import { resetPasswordApi } from '../api/authExtra';

export default function ResetPasswordPage({ initialToken = '', onDone }) {
  const [token, setToken] = useState(initialToken);
  const [newPassword, setNewPassword] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setMessage('');
    setSubmitting(true);
    try {
      const res = await resetPasswordApi({
        token: token.trim(),
        newPassword,
        recoveryCode: recoveryCode.trim() || undefined,
      });
      setMessage(res?.message || 'Đặt lại mật khẩu thành công.');
      onDone?.();
    } catch (err) {
      setError(err.message || 'Đặt lại mật khẩu thất bại');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-page">
      <form className="auth-card" onSubmit={handleSubmit}>
        <h1>Đặt lại mật khẩu</h1>
        <p className="auth-subtitle">Mật khẩu mới tối thiểu 15 ký tự.</p>

        {message && <div className="banner info">{message}</div>}
        {error && <div className="banner error">{error}</div>}

        <label>
          Token
          <input
            type="text"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            required
            disabled={submitting}
          />
        </label>

        <label>
          Mã khôi phục (chỉ bắt buộc với admin)
          <input
            type="text"
            value={recoveryCode}
            onChange={(e) => setRecoveryCode(e.target.value)}
            disabled={submitting}
          />
        </label>

        <label>
          Mật khẩu mới
          <input
            type="password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            required
            disabled={submitting}
          />
        </label>

        <button type="submit" className="primary-btn" disabled={submitting}>
          {submitting ? 'Đang xử lý...' : 'Đặt lại mật khẩu'}
        </button>
      </form>
    </div>
  );
}