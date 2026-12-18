import { useState } from 'react';
import { confirmAdminPasswordChangeApi } from '../api/auth';

export default function ConfirmAdminPasswordPage({ token }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  async function confirm() {
    if (busy || !token || done) return;
    setBusy(true);
    setError('');
    try {
      await confirmAdminPasswordChangeApi(token);
      setDone(true);
      window.location.replace('/?notice=password-changed');
    } catch (err) {
      setError(err.message || 'Không thể xác nhận yêu cầu.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-page">
      <section className="auth-card">
        <h1>Xác nhận đổi mật khẩu</h1>
        {done ? <div className="banner info" role="status">Đổi mật khẩu thành công. Vui lòng đăng nhập lại.</div> :
          <p className="auth-subtitle">Chỉ xác nhận nếu chính bạn đã yêu cầu đổi mật khẩu Admin.</p>}
        {error && <div className="banner error" role="alert">{error}</div>}
        {done ? <button type="button" className="primary-btn" onClick={() => { window.location.replace('/'); }}>Đăng nhập lại</button> :
          <>
            <button type="button" className="primary-btn" disabled={busy || !token} onClick={confirm}>{busy ? 'Đang xác nhận...' : 'Xác nhận đổi mật khẩu'}</button>
            <button type="button" className="secondary-btn" disabled={busy} onClick={() => { window.location.href = '/'; }}>Hủy</button>
          </>}
      </section>
    </div>
  );
}
