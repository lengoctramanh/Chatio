import { useEffect, useRef, useState } from 'react';
import AdminSupportNotice from './AdminSupportNotice';
import { useAuth } from '../context/AuthContext';
import { sendVerificationApi, verifyEmailApi } from '../api/authExtra';

function clearVerificationQuery() {
  const url = new URL(window.location.href);
  url.searchParams.delete('token');
  url.searchParams.delete('send');
  window.history.replaceState(window.history.state, '', url);
}

export default function VerifyEmailPage({
  initialToken = '', autoSend = false, onBack, required = false,
}) {
  const { user, logout } = useAuth();
  const alreadyVerified = Boolean(user?.emailVerified && (user?.role === 'admin' || user?.emailAllowed));
  const [verified, setVerified] = useState(alreadyVerified);
  const [phase, setPhase] = useState(() =>
    alreadyVerified ? 'verified' : initialToken ? 'verifying' : autoSend ? 'sending' : 'idle'
  );
  const [error, setError] = useState('');
  const [codes, setCodes] = useState(null);
  const started = useRef(false);
  const sending = useRef(false);
  const hasEmail = Boolean(user?.email && user.emailAllowed);
  const busy = phase === 'verifying' || phase === 'sending';

  useEffect(() => {
    // StrictMode mounts effects twice in development. A token or auto-send
    // instruction must be handled just once per view.
    if (started.current) return;
    started.current = true;
    if (alreadyVerified) {
      clearVerificationQuery();
      return;
    }
    if (!hasEmail || (!initialToken && !autoSend)) return;
    if (initialToken) {
      verifyEmailApi(initialToken.trim())
        .then((result) => {
          clearVerificationQuery();
          if (result?.recoveryCodes?.length) setCodes(result.recoveryCodes);
          setVerified(true);
          setPhase('verified');
        })
        .catch((err) => {
          setError(err.message || 'Liên kết xác minh không hợp lệ hoặc đã hết hạn.');
          setPhase('error');
        });
    } else {
      clearVerificationQuery();
      sendVerificationApi()
        .then(() => setPhase('sent'))
        .catch((err) => {
          setError(err.message || 'Không gửi được email xác minh.');
          setPhase('error');
        });
    }
  }, [alreadyVerified, autoSend, hasEmail, initialToken]);

  async function handleSend() {
    if (sending.current || busy || verified || !hasEmail) return;
    sending.current = true;
    clearVerificationQuery();
    setError('');
    setPhase('sending');
    try {
      await sendVerificationApi();
      setPhase('sent');
    } catch (err) {
      setError(err.message || 'Không gửi được email xác minh.');
      setPhase('error');
    } finally {
      sending.current = false;
    }
  }

  return (
    <div className="auth-page">
      <section className="auth-card">
        <h1>Xác minh email</h1>
        {user?.email && <p className="auth-subtitle">{user.email}</p>}

        {verified ? (
          <div className="banner info" role="status">Email của tài khoản đã được xác minh.</div>
        ) : (
          <>
            {hasEmail ? (
              <>
                {phase === 'idle' && <p className="auth-subtitle">Bấm xác minh email để nhận liên kết. {required && 'Bạn cần hoàn thành xác minh trước khi sử dụng hội thoại.'}</p>}
                {phase === 'sending' && <p role="status" className="auth-subtitle">Đang gửi email xác minh...</p>}
                {phase === 'verifying' && <p role="status" className="auth-subtitle">Đang xác minh email...</p>}
                {phase === 'sent' && <div className="banner info" role="status">Đã gửi email. Hãy mở liên kết trong hộp thư để xác minh tự động. Liên kết có hiệu lực 15 phút.</div>}
                {error && <div className="banner error" role="alert">{error}</div>}
                {!busy && <button type="button" className="primary-btn" onClick={handleSend}>
                  {phase === 'sent' || phase === 'error' ? 'Gửi lại email xác minh' : 'Xác minh email'}
                </button>}
              </>
            ) : (
              <p className="auth-subtitle">Chưa có email doanh nghiệp hợp lệ.</p>
            )}
            {required && !busy && <AdminSupportNotice />}
            {!required && !busy && <button type="button" className="secondary-btn" onClick={onBack}>Quay lại</button>}
            <button type="button" className="secondary-btn" disabled={busy} onClick={() => logout()}>Đăng xuất</button>
          </>
        )}

        {codes && (
          <div className="banner warning" style={{ display: 'block' }}>
            <strong>Mã khôi phục Admin (lưu ở nơi an toàn)</strong>
            <p>Các mã chỉ hiển thị một lần. Hãy lưu lại trước khi tiếp tục.</p>
            <ul>
              {codes.map((code) => <li key={code}><code>{code}</code></li>)}
            </ul>
          </div>
        )}

        {verified && (
          <button type="button" className="primary-btn" onClick={() => { window.location.href = '/'; }}>Vào hội thoại</button>
        )}
      </section>
    </div>
  );
}
