import './AdminSupportNotice.css';

const contact = import.meta.env.VITE_IT_SUPPORT_CONTACT?.trim();
const isEmail = Boolean(contact && /^[a-zA-Z0-9._+%-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(contact));

export default function AdminSupportNotice({ fromForgotPassword = false }) {
  return (
    <p className="auth-support-link">
      {fromForgotPassword ? 'Không nhận được email? ' : ''}
      <a href={fromForgotPassword ? '/support?from=forgot-password' : '/support'}>
        Liên hệ bộ phận IT
      </a>
    </p>
  );
}

export function SupportPage({ fromForgotPassword = false }) {
  return (
    <div className="auth-page">
      <section className="auth-card" aria-labelledby="support-title">
        <h1 id="support-title">Hỗ trợ tài khoản</h1>
        <p className="auth-subtitle">
          Liên hệ bộ phận IT để được hỗ trợ xác minh danh tính và khôi phục tài khoản.
        </p>
        <div className="auth-support-contact">
          <strong>Thông tin liên hệ</strong>
          {isEmail ? (
            <a href={`mailto:${contact}`}>{contact}</a>
          ) : (
            <span>{contact || 'Liên hệ bộ phận IT qua kênh hỗ trợ nội bộ của doanh nghiệp.'}</span>
          )}
        </div>
        <p className="auth-support-note">
          Cung cấp tên đăng nhập và mô tả sự cố. Không gửi mật khẩu, token hoặc mã khôi phục.
        </p>
        <button
          type="button"
          className="secondary-btn"
          onClick={() => { window.location.href = fromForgotPassword ? '/forgot-password' : '/'; }}
        >
          Quay lại
        </button>
      </section>
    </div>
  );
}
