import { useState } from 'react';
import AdminSupportNotice from './AdminSupportNotice';
import { forgotPasswordApi } from '../api/authExtra';

export default function ForgotPasswordPage({ onBack }) {
  const [value, setValue] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setMessage('');
    setSubmitting(true);
    try {
      const res = await forgotPasswordApi(value.trim());
      setMessage(res?.message || 'Nếu tài khoản tồn tại và có email xác minh, hướng dẫn đặt lại mật khẩu sẽ được gửi.');
    } catch (err) {
      setError(err.message || 'Không gửi được yêu cầu');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-page">
      <form className="auth-card" onSubmit={handleSubmit}>
        <h1>Quên mật khẩu</h1>
        <p className="auth-subtitle">Nhập tên đăng nhập hoặc email doanh nghiệp để nhận liên kết đặt lại mật khẩu.</p>

        {message && <div className="banner info">{message}</div>}
        {error && <div className="banner error">{error}</div>}

        <label>
          Username hoặc Email
          <input
            type="text"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            required
            disabled={submitting}
          />
        </label>

        <button type="submit" className="primary-btn" disabled={submitting || !value.trim()}>
          {submitting ? 'Đang gửi...' : 'Gửi yêu cầu'}
        </button>
        <p className="auth-subtitle">Không nhận được email? IT có thể xác minh danh tính và cấp mật khẩu tạm.</p>
        <AdminSupportNotice />
        <button type="button" className="secondary-btn" onClick={onBack}>
          Quay lại đăng nhập
        </button>
      </form>
    </div>
  );
}