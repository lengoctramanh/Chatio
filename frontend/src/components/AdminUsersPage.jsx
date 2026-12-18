import AdminUserList from './AdminUserList';
import { useCallback, useEffect, useState } from 'react';
import {
  registerUserApi,
  getRecoveryCodesStatusApi,
  regenerateRecoveryCodesApi,
} from '../api/authExtra';

export default function AdminUsersPage({ onBack }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);

  const [recoveryStatus, setRecoveryStatus] = useState(null);
  const [currentPassword, setCurrentPassword] = useState('');
  const [codes, setCodes] = useState(null);

  const refreshRecoveryStatus = useCallback(() => {
    return getRecoveryCodesStatusApi()
      .then((data) => setRecoveryStatus(data))
      .catch(() => setRecoveryStatus(null));
  }, []);

  useEffect(() => {
    let active = true;
    getRecoveryCodesStatusApi()
      .then((data) => {
        if (active) setRecoveryStatus(data);
      })
      .catch(() => {
        if (active) setRecoveryStatus(null);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleCreate = async (e) => {
    e.preventDefault();
    setError('');
    setMessage('');
    setSubmitting(true);
    try {
      const res = await registerUserApi({
        username: username.trim(),
        password,
        email: email.trim() || undefined,
      });
      setMessage(`Đã tạo tài khoản ${res.user?.username || username}.`);
      setUsername('');
      setPassword('');
      setEmail('');
      setRefreshKey((prev) => prev + 1);
    } catch (err) {
      setError(err.message || 'Không tạo được tài khoản');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegenerate = async (e) => {
    e.preventDefault();
    setError('');
    setMessage('');
    setSubmitting(true);
    try {
      const res = await regenerateRecoveryCodesApi(currentPassword);
      setCodes(res.recoveryCodes || []);
      setMessage(res.message || 'Đã tạo bộ mã khôi phục mới.');
      setCurrentPassword('');
      refreshRecoveryStatus();
    } catch (err) {
      setError(err.message || 'Không tạo được mã khôi phục');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-card" style={{ maxWidth: 1000 }}>
        <h1>Quản trị tài khoản</h1>

        {message && <div className="banner info">{message}</div>}
        {error && <div className="banner error">{error}</div>}

        <form onSubmit={handleCreate} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <label>
            Username
            <input value={username} onChange={(e) => setUsername(e.target.value)} required disabled={submitting} />
          </label>
          <label>
            Mật khẩu khởi tạo (≥ 15 ký tự)
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required disabled={submitting} />
          </label>
          <label>
            Email (tùy chọn)
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} disabled={submitting} />
          </label>
          <button type="submit" className="primary-btn" disabled={submitting}>Tạo người dùng</button>
       </form>

<AdminUserList refreshKey={refreshKey} />

<hr style={{ border: 0, borderTop: '1px solid #e2e8f0', margin: '8px 0' }} />

        <h3 style={{ margin: 0 }}>Mã khôi phục quản trị</h3>
        {recoveryStatus ? (
          <div className="banner info">
            Còn lại {recoveryStatus.remaining} mã.
            {recoveryStatus.warning ? ` ${recoveryStatus.warning}` : ''}
          </div>
        ) : (
          <div className="muted">Không đọc được trạng thái mã khôi phục (có thể bạn không phải admin).</div>
        )}

        <form onSubmit={handleRegenerate} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <label>
            Mật khẩu hiện tại để tạo bộ mã mới
            <input type="password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} required disabled={submitting} />
          </label>
          <button type="submit" className="primary-btn" disabled={submitting}>Tạo lại mã khôi phục</button>
        </form>

        {codes && (
          <div className="banner warning" style={{ display: 'block' }}>
            <div><strong>Bộ mã mới (lưu ngay):</strong></div>
            <ul>
              {codes.map((c) => <li key={c}><code>{c}</code></li>)}
            </ul>
          </div>
        )}

        <button type="button" className="secondary-btn" onClick={onBack}>Quay lại chat</button>
      </div>
    </div>
  );
}