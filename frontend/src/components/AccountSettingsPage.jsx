import { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { changeEmailApi } from '../api/authExtra';

export default function AccountSettingsPage() {
  const { user } = useAuth();

  const [email, setEmail] = useState(user.email || '');
  const [verified, setVerified] = useState(user.emailVerified);
  const [newEmail, setNewEmail] = useState('');
  const [currentEmail, setCurrentEmail] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [showEmailForm, setShowEmailForm] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const roleName = user.role === 'admin'
    ? 'Quản trị viên'
    : 'Người dùng';

  const handleChangeEmail = async (e) => {
    e.preventDefault();

    setError('');
    setMessage('');
    setSubmitting(true);

    try {
      const result = await changeEmailApi({
        newEmail: newEmail.trim(),
        currentPassword,
        currentEmail: currentEmail.trim(),
      });

      setEmail(newEmail.trim().toLowerCase());
      setVerified(false);
      setCurrentEmail('');
      setNewEmail('');
      setCurrentPassword('');
      setShowEmailForm(false);

      setMessage(
        result.message ||
        'Đã thay đổi email. Vui lòng đăng nhập lại và xác minh email mới.'
      );
      window.location.replace('/');
    } catch (err) {
      setError(err.message || 'Không thể thay đổi email');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="settings-page">

      {/* Thanh tiêu đề */}
      <header className="top-bar settings-top-bar">

        <div className="top-bar-left">
          <div className="brand">

            <span className="brand-logo">
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
              </svg>
            </span>

            <span>Chatio</span>
          </div>

        </div>

        <div className="top-bar-right">
          <button
            type="button"
            className="secondary-btn small"
            onClick={() => {
              window.location.href = '/';
            }}
          >
            ← Trang chủ
          </button>
        </div>

      </header>

      <main className="settings-main">

        <div className="settings-heading">
          <h1>Cài đặt tài khoản</h1>
        </div>

        {message && (
          <div className="banner info" role="status">
            {message}
          </div>
        )}

        {error && (
          <div className="banner error" role="alert">
            {error}
          </div>
        )}

        <div className="settings-grid">

          {/* CỘT TRÁI: CHỈ HIỂN THỊ THÔNG TIN */}
          <aside className="settings-sidebar">

            <section className="settings-card">
              <h2>Thông tin tài khoản</h2>


              <div className="settings-info-row">
                <span>Tên đăng nhập</span>
                <strong>{user.username}</strong>
              </div>

              <div className="settings-info-row">
                <span>Vai trò</span>
                <strong>{roleName}</strong>
              </div>

              <div className="settings-info-row">
                <span>Email</span>
                <strong>
                  {email || 'Chưa thiết lập'}
                </strong>
              </div>

              <div className="settings-info-row">
                <span>Trạng thái email</span>

                <span
                  className={`settings-status ${
                    verified ? 'verified' : 'unverified'
                  }`}
                >
                  {verified
                    ? 'Đã xác minh'
                    : 'Chưa xác minh'}
                </span>
              </div>

            </section>

          </aside>

          {/* CỘT PHẢI: CÁC CHỨC NĂNG */}
          <div className="settings-content">
            <section className="settings-card">

              <h2>Quản lý tài khoản</h2>

              <div className="settings-action-list">

                {user.role === 'admin' && <>
                <button
                  type="button"
                  className="settings-action-btn"
                  disabled={submitting}
                  aria-expanded={showEmailForm}
                  onClick={() => {
                    if (showEmailForm) {
                      setCurrentPassword('');
                      setCurrentEmail('');
                      setNewEmail('');
                      setError('');
                    }
                    setShowEmailForm(!showEmailForm);
                  }}
                >
                  <span>Thay đổi email</span>
                  <span>{showEmailForm ? '⌄' : '›'}</span>
                </button>

                {showEmailForm && (
                  <form
                    className="settings-form settings-inline-form"
                    onSubmit={handleChangeEmail}
                  >

                    {user.email && (
                      <label>
                        Email hiện tại
                        <input type="email" value={currentEmail} onChange={(e) => setCurrentEmail(e.target.value)} required maxLength={254} disabled={submitting} />
                      </label>
                    )}
                    <label>
                      Email mới
                      <input
                        type="email"
                        placeholder="Nhập email mới"
                        value={newEmail}
                        onChange={(e) => {
                          setNewEmail(e.target.value);
                        }}
                        required
                        maxLength={254}
                        disabled={submitting}
                      />
                    </label>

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

                    <div className="settings-form-footer">

                      <button
                        type="submit"
                        className="primary-btn"
                        disabled={submitting}
                      >
                        {submitting
                          ? 'Đang xử lý...'
                          : 'Lưu thay đổi'}
                      </button>

                      <button
                        type="button"
                        className="secondary-btn"
                        disabled={submitting}
                        onClick={() => {
                          setShowEmailForm(false);
                          setNewEmail('');
                          setCurrentPassword('');
                          setCurrentEmail('');
                          setError('');
                        }}
                      >
                        Hủy
                      </button>

                    </div>

                  </form>
                )}

                </>}

                {user.role === 'user' && (
                  <p className="auth-subtitle">Email do quản trị viên quản lý. Liên hệ bộ phận IT/Admin nếu cần cập nhật.</p>
                )}

                {email && !verified && (
                  <button
                    type="button"
                    className="settings-action-btn"
                    disabled={submitting}
                    onClick={() => {
                      window.location.href = '/verify-email?send=1';
                    }}
                  >
                    <span>Xác minh email</span>
                    <span>›</span>
                  </button>
                )}

                <button
                  type="button"
                  className="settings-action-btn"
                  disabled={submitting}
                  onClick={() => {
                    window.location.href = '/change-password';
                  }}
                >
                  <span>Đổi mật khẩu</span>
                  <span>›</span>
                </button>

              </div>

            </section>
          </div>

        </div>
      </main>
    </div>
  );
}