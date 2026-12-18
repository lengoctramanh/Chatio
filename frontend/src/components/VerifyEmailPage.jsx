import { useEffect, useRef, useState } from 'react';
import { sendVerificationApi, verifyEmailApi } from '../api/authExtra';

export default function VerifyEmailPage({ initialToken = '', onBack }) {
  const started = useRef(false);
  const [submitting, setSubmitting] = useState(true);
  const [requestKind, setRequestKind] = useState(initialToken ? 'verify' : 'send');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [codes, setCodes] = useState(null);
  const [verified, setVerified] = useState(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;

    if (initialToken) {
      verifyEmailApi(initialToken.trim())
        .then((res) => {
          setVerified(true);
          setMessage(res?.message || 'Xác minh email thành công.');
          if (res?.recoveryCodes?.length) setCodes(res.recoveryCodes);
          window.history.replaceState(null, '', '/verify-email');
        })
        .catch((err) => setError(err.message || 'Liên kết xác minh không hợp lệ hoặc đã hết hạn.'))
        .finally(() => setSubmitting(false));
      return;
    }

    sendVerificationApi()
      .then((res) => setMessage(res?.message || 'Đã gửi liên kết xác minh đến email của bạn.'))
      .catch((err) => setError(err.message || 'Không gửi được email xác minh.'))
      .finally(() => setSubmitting(false));
  }, [initialToken]);

  const handleResend = async () => {
    setError('');
    setMessage('');
    setRequestKind('send');
    setSubmitting(true);
    try {
      const res = await sendVerificationApi();
      setMessage(res?.message || 'Đã gửi lại liên kết xác minh đến email của bạn.');
      window.history.replaceState(null, '', '/verify-email');
    } catch (err) {
      setError(err.message || 'Không gửi được email xác minh.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-card">
        <h1>Xác minh email</h1>

        {submitting && <p className="auth-subtitle" role="status">{requestKind === 'verify' ? 'Đang xác minh...' : 'Đang gửi email xác minh...'}</p>}
        {message && <div className="banner info" role="status">{message}</div>}
        {error && <div className="banner error" role="alert">{error}</div>}

        {!verified && !submitting && (
          <button type="button" className="secondary-btn" onClick={handleResend}>
            Gửi lại email xác minh
          </button>
        )}

        {codes && (
          <div className="banner warning" style={{ display: 'block' }}>
            <div><strong>Mã khôi phục admin (lưu ở nơi an toàn):</strong></div>
            <ul>{codes.map((code) => <li key={code}><code>{code}</code></li>)}</ul>
          </div>
        )}

        <button type="button" className="secondary-btn" onClick={onBack}>
          Về trang chủ
        </button>
      </div>
    </div>
  );
}
