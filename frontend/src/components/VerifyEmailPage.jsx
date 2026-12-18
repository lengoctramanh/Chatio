import { useState } from 'react';
import { sendVerificationApi, verifyEmailApi } from '../api/authExtra';

export default function VerifyEmailPage({ initialToken = '', onBack }) {
  const [token, setToken] = useState(initialToken);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [codes, setCodes] = useState(null);

  const handleSend = async () => {
    setError('');
    setMessage('');
    setSubmitting(true);
    try {
      const res = await sendVerificationApi();
      setMessage(res?.message || 'Đã gửi email xác minh.');
    } catch (err) {
      setError(err.message || 'Không gửi được email xác minh');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerify = async (e) => {
    e.preventDefault();
    setError('');
    setMessage('');
    setSubmitting(true);
    try {
      const res = await verifyEmailApi(token.trim());
      setMessage(res?.message || 'Xác minh email thành công');
      if (res?.recoveryCodes?.length) setCodes(res.recoveryCodes);
    } catch (err) {
      setError(err.message || 'Token xác minh không hợp lệ hoặc đã hết hạn');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-page">
      <form className="auth-card" onSubmit={handleVerify}>
        <h1>Xác minh email</h1>

        {message && <div className="banner info">{message}</div>}
        {error && <div className="banner error">{error}</div>}

        <label>
          Token xác minh
          <input
            type="text"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            disabled={submitting}
          />
        </label>

        <button type="submit" className="primary-btn" disabled={submitting || !token.trim()}>
          {submitting ? 'Đang xác minh...' : 'Xác minh'}
        </button>

        <button type="button" className="secondary-btn" onClick={handleSend} disabled={submitting}>
          Gửi lại email xác minh
        </button>

        {codes && (
          <div className="banner warning" style={{ display: 'block' }}>
            <div><strong>Mã khôi phục (lưu nơi an toàn):</strong></div>
            <ul>
              {codes.map((c) => <li key={c}><code>{c}</code></li>)}
            </ul>
          </div>
        )}

        <button type="button" className="secondary-btn" onClick={onBack}>
          Quay lại
        </button>
      </form>
    </div>
  );
}