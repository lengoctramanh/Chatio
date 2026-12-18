import { useCallback, useEffect, useState } from 'react';
import AdminUserList from './AdminUserList';
import { registerUserApi, getRecoveryCodesStatusApi, regenerateRecoveryCodesApi } from '../api/authExtra';

export default function AdminUsersPage({ onBack }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [email, setEmail] = useState('');
  const [emailError, setEmailError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const [recoveryStatus, setRecoveryStatus] = useState(null);
  const [recoveryError, setRecoveryError] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [codes, setCodes] = useState(null);
  const [showRecoveryForm, setShowRecoveryForm] = useState(false);

  const refreshRecoveryStatus = useCallback(async () => {
    try {
      setRecoveryStatus(await getRecoveryCodesStatusApi());
      setRecoveryError('');
    } catch (err) {
      setRecoveryError(err.message || 'Không tải được trạng thái mã khôi phục.');
    }
  }, []);

  useEffect(() => {
    getRecoveryCodesStatusApi().then(setRecoveryStatus)
      .catch((err) => setRecoveryError(err.message || 'Không tải được trạng thái mã khôi phục.'));
  }, []);

  const handleCreate = async (event) => {
    event.preventDefault();
    setError('');
    setMessage('');
    if (!email.trim()) {
      setEmailError('Vui lòng nhập email doanh nghiệp.');
      document.getElementById('admin-new-email')?.focus();
      return;
    }
    setEmailError('');
    setSubmitting(true);
    try {
      const result = await registerUserApi({
        username: username.trim(), password, email: email.trim(),
      });
      setMessage(`Đã tạo tài khoản ${result.user?.username || username}. Hãy gửi mật khẩu khởi tạo qua kênh riêng.`);
      setUsername('');
      setPassword('');
      setEmail('');
      setRefreshKey((value) => value + 1);
    } catch (err) {
      setError(err.message || 'Không tạo được tài khoản.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegenerate = async (event) => {
    event.preventDefault();
    setRecoveryError('');
    setCodes(null);
    setSubmitting(true);
    try {
      const result = await regenerateRecoveryCodesApi(currentPassword);
      setCodes(result.recoveryCodes || []);
      setCurrentPassword('');
      setShowRecoveryForm(false);
      await refreshRecoveryStatus();
    } catch (err) {
      setRecoveryError(err.message || 'Không tạo được mã khôi phục.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="admin-page">
      <header className="admin-topbar">
        <div className="admin-topbar-inner">
          <div className="admin-brand"><span className="admin-brand-mark">C</span> Chatio <span className="admin-brand-divider" /> Quản trị</div>
          <button type="button" className="admin-back" onClick={onBack}>← Về trang chat</button>
        </div>
      </header>

      <main className="admin-container">
        <div className="admin-heading">
          <div>
            <span className="admin-eyebrow">TRUNG TÂM QUẢN TRỊ</span>
            <h1>Quản lý người dùng</h1>
            <p>Tạo tài khoản, kiểm soát quyền truy cập và quản lý mã khôi phục của admin.</p>
          </div>
          <a className="admin-heading-link" href="#create-user">+ Tạo tài khoản</a>
        </div>

        <div className="admin-grid">
          <div className="admin-main-column"><AdminUserList refreshKey={refreshKey} /></div>
          <aside className="admin-side-column">
            <section className="admin-panel" id="create-user" aria-labelledby="create-user-title">
              <div className="admin-panel-heading">
                <div className="admin-section-icon blue">+</div>
                <div><h2 id="create-user-title">Tạo tài khoản</h2><p>Chỉ admin mới có thể tạo người dùng mới.</p></div>
              </div>
              {message && <div className="admin-notice success" role="status">{message}</div>}
              {error && <div className="admin-notice error" role="alert">{error}</div>}
              <form className="admin-form" onSubmit={handleCreate}>
                <label htmlFor="admin-new-username">Tên đăng nhập
                  <input id="admin-new-username" value={username} onChange={(event) => setUsername(event.target.value)} placeholder="Ví dụ: baoan" autoComplete="off" minLength={3} maxLength={50} required disabled={submitting} />
                </label>
                <label htmlFor="admin-new-email">Email doanh nghiệp (bắt buộc)
                  <input id="admin-new-email" type="email" value={email} onChange={(event) => { setEmail(event.target.value); if (emailError) setEmailError(''); }} placeholder="ten@congty.com" autoComplete="off" maxLength={254} aria-invalid={Boolean(emailError)} aria-describedby={emailError ? 'admin-new-email-error' : undefined} disabled={submitting} />
                  {emailError && <span id="admin-new-email-error" className="admin-field-error" role="alert">{emailError}</span>}
                </label>
                <label htmlFor="admin-new-password">Mật khẩu khởi tạo
                  <input id="admin-new-password" type="password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Tối thiểu 15 ký tự" autoComplete="new-password" minLength={15} maxLength={256} required disabled={submitting} />
                </label>
                <p className="admin-field-hint">Người dùng phải đổi mật khẩu lần đầu và xác minh email trước khi sử dụng Chatio.</p>
                <button type="submit" className="admin-submit" disabled={submitting}>{submitting ? 'Đang tạo...' : 'Tạo người dùng'}</button>
              </form>
            </section>

            <section className="admin-panel admin-recovery" aria-labelledby="recovery-title">
              <div className="admin-panel-heading">
                <div className="admin-section-icon amber">✦</div>
                <div><h2 id="recovery-title">Mã khôi phục admin</h2><p>Dùng khi cần đặt lại mật khẩu quản trị.</p></div>
              </div>
              {recoveryError && <div className="admin-notice error" role="alert">{recoveryError}</div>}
              <div className="admin-recovery-status">
                <span>Mã còn sử dụng được</span>
                <strong>{recoveryStatus ? recoveryStatus.remaining : '—'}</strong>
              </div>
              {recoveryStatus?.warning && <p className="admin-recovery-warning">{recoveryStatus.warning}</p>}
              {codes && <div className="admin-codes" role="status">
                <strong>Lưu bộ mã mới ngay bây giờ</strong>
                <p>Mỗi mã chỉ dùng một lần. Bộ mã cũ đã hết hiệu lực; các mã này sẽ không hiện lại sau khi rời trang.</p>
                <ul>{codes.map((code) => <li key={code}><code>{code}</code></li>)}</ul>
              </div>}
              {showRecoveryForm ? (
                <form className="admin-form" onSubmit={handleRegenerate}>
                  <label htmlFor="admin-current-password">Mật khẩu admin hiện tại
                    <input id="admin-current-password" type="password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} autoComplete="current-password" required disabled={submitting} />
                  </label>
                  <p className="admin-field-hint">Tạo bộ mã mới sẽ làm mất hiệu lực toàn bộ mã cũ.</p>
                  <div className="admin-inline-actions">
                    <button type="submit" className="admin-submit" disabled={submitting}>{submitting ? 'Đang tạo...' : 'Xác nhận tạo mã'}</button>
                    <button type="button" className="admin-text-button" disabled={submitting} onClick={() => { setShowRecoveryForm(false); setCurrentPassword(''); }}>Hủy</button>
                  </div>
                </form>
              ) : (
                <button type="button" className="admin-outline-button" onClick={() => setShowRecoveryForm(true)}>Tạo bộ mã khôi phục mới</button>
              )}
            </section>
          </aside>
        </div>
      </main>
    </div>
  );
}
