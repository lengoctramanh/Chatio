import { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { changeEmailApi } from '../api/authExtra';

export default function AccountSettingsPage() {
  const { user } = useAuth();
  const email = user.email || '';
  const verified = Boolean(user.emailVerified);
  const [newEmail, setNewEmail] = useState('');
  const [currentEmail, setCurrentEmail] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [showEmailForm, setShowEmailForm] = useState(false);
  const [error, setError] = useState('');

  const roleName = user.role === 'admin' ? 'Quản trị viên' : 'Người dùng';

  const closeEmailForm = () => {
    setShowEmailForm(false);
    setNewEmail('');
    setCurrentEmail('');
    setCurrentPassword('');
    setError('');
  };

  const handleChangeEmail = async (event) => {
    event.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await changeEmailApi({ newEmail: newEmail.trim(), currentEmail: currentEmail.trim(), currentPassword });
      window.location.href = '/?notice=email-changed';
    } catch (err) {
      setError(err.message || 'Không thể thay đổi email.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="account-page">
      <header className="account-topbar">
        <div className="account-topbar-inner">
          <div className="account-brand">
            <span className="account-brand-mark" aria-hidden="true">C</span>
            <span>Chatio</span>
          </div>
          <a className="account-back" href="/">← Về trang chủ</a>
        </div>
      </header>

      <main className="account-container">
        <div className="account-heading">
          <h1>Thông tin & bảo mật</h1>
        </div>

        <div className="account-grid">
          <aside className="account-profile-card" aria-labelledby="account-profile-title">
            <div className="account-profile-top">
              <div className="account-avatar" aria-hidden="true">{user.username.slice(0, 1).toUpperCase()}</div>
              <div>
                <h2 id="account-profile-title">{user.username}</h2>
                <span className="account-role">{roleName}</span>
              </div>
            </div>
            <div className="account-detail"><span>Tên đăng nhập</span><strong>{user.username}</strong></div>
            <div className="account-detail"><span>Email hiện tại</span><strong>{email || 'Chưa thêm email'}</strong></div>
            <div className="account-detail"><span>Trạng thái email</span>
              {email ? (
                <span className={`account-state ${verified ? 'verified' : 'pending'}`}>
                  {verified ? 'Đã xác minh' : 'Chưa xác minh'}
                </span>
              ) : <span className="account-state empty">Chưa thiết lập</span>}
            </div>
          </aside>

          <div className="account-settings-column">
            <section className="account-card" aria-labelledby="account-email-title">
              <div className="account-card-heading">
                <span className="account-card-icon mail" aria-hidden="true">✉</span>
                <div><h2 id="account-email-title">Địa chỉ email</h2></div>
              </div>
              <div className="account-email-current">
                <div><span>Email đang sử dụng</span><strong>{email || 'Chưa có email'}</strong></div>
                {email && <span className={`account-state ${verified ? 'verified' : 'pending'}`}>{verified ? 'Đã xác minh' : 'Cần xác minh'}</span>}
              </div>
              {email && !verified && <div className="account-callout">
                <div><strong>Hoàn tất xác minh email</strong><p>Bấm xác minh để nhận liên kết qua email.</p></div>
                <a href="/verify-email?send=1">Xác minh email →</a>
              </div>}
              {user.role === 'user' && <p className="account-form-hint">Email do quản trị viên quản lý. Liên hệ Admin nếu cần cập nhật.</p>}
              {user.role === 'admin' && (!showEmailForm ? (
                <button type="button" className="account-outline-button" onClick={() => { setError(''); setShowEmailForm(true); }}>
                  {email ? 'Thay đổi email' : 'Thêm email'}
                </button>
              ) : (
                <form className="account-email-form" onSubmit={handleChangeEmail}>
                  <div className="account-form-title"><h3>{email ? 'Thay đổi email' : 'Thêm email'}</h3><p>Nhập mật khẩu hiện tại để xác nhận đây là tài khoản của bạn.</p></div>
                  {error && <div className="account-notice error" role="alert">{error}</div>}
                  {email && <label htmlFor="account-current-email">Email hiện tại
                    <input id="account-current-email" type="email" value={currentEmail} onChange={(event) => setCurrentEmail(event.target.value)} required maxLength={254} disabled={submitting} />
                  </label>}
                  <label htmlFor="account-new-email">Email mới
                    <input id="account-new-email" type="email" autoComplete="email" placeholder="ten@congty.com" value={newEmail} onChange={(event) => setNewEmail(event.target.value)} required maxLength={254} disabled={submitting} />
                  </label>
                  <label htmlFor="account-current-password">Mật khẩu hiện tại
                    <input id="account-current-password" type="password" autoComplete="current-password" placeholder="Nhập mật khẩu của bạn" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} required maxLength={256} disabled={submitting} />
                  </label>
                  <p className="account-form-hint">Sau khi lưu, bạn cần xác minh email mới để tiếp tục dùng tính năng khôi phục mật khẩu.</p>
                  <div className="account-form-actions">
                    <button type="submit" className="account-primary-button" disabled={submitting}>{submitting ? 'Đang lưu...' : 'Lưu email mới'}</button>
                    <button type="button" className="account-text-button" onClick={closeEmailForm} disabled={submitting}>Hủy</button>
                  </div>
                </form>
              ))}
            </section>

            <section className="account-card" aria-labelledby="account-security-title">
              <div className="account-card-heading">
                <span className="account-card-icon lock" aria-hidden="true">✦</span>
                <div><h2 id="account-security-title">Bảo mật đăng nhập</h2></div>
              </div>
              <div className="account-security-action">
                <div><strong>Mật khẩu</strong></div>
                <a className="account-outline-button" href="/change-password">Đổi mật khẩu →</a>
              </div>
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}
