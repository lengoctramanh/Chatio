import { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';

export default function LoginPage() {
  const { login, sessionNotice, setSessionNotice } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [retryAfter, setRetryAfter] = useState(0);

  const locked = retryAfter > 0;

  useEffect(() => {
    if (!locked) return undefined;
    const timer = setInterval(() => {
      setRetryAfter((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [locked]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting || locked) return;
    setError('');
    setSubmitting(true);
    try {
      await login(username.trim(), password);
    } catch (err) {
      if (err.status === 429) {
        const wait = err.retryAfter || 15;
        setRetryAfter(wait);
        setError(`Thử quá nhiều lần. Vui lòng đợi ${wait} giây.`);
      } else {
        setError(err.message || 'Đăng nhập thất bại');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-page">
      <form className="auth-card" onSubmit={handleSubmit}>
        <h1>Chatio</h1>

        {new URLSearchParams(window.location.search).get('notice') === 'password-changed' && (
          <div className="banner info" role="status">Đổi mật khẩu thành công. Vui lòng đăng nhập lại.</div>
        )}
        {new URLSearchParams(window.location.search).get('notice') === 'email-changed' && (
          <div className="banner info" role="status">Email đã thay đổi. Vui lòng đăng nhập lại và xác minh email mới.</div>
        )}
        {new URLSearchParams(window.location.search).get('notice') === 'email-verified' && (
          <div className="banner info" role="status">Xác minh email thành công. Đăng nhập bằng username và mật khẩu đã đổi.</div>
        )}

        {sessionNotice && (
          <div className="banner info">
            <span>{sessionNotice}</span>
            <button type="button" onClick={() => setSessionNotice('')}>×</button>
          </div>
        )}

        {error && <div className="banner error">{error}</div>}

        <label>
          Username
          <input
            type="text"
            autoComplete="username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            required
            disabled={submitting}
          />
        </label>

        <label>
          Mật khẩu
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            disabled={submitting}
          />
        </label>

        <button type="submit" className="primary-btn" disabled={submitting || locked}>
          {submitting ? 'Đang đăng nhập...' : locked ? `Thử lại sau ${retryAfter}s` : 'Đăng nhập'}
        </button>

        <div style={{ textAlign: 'left', marginTop: 4 }}>
          <button
            type="button"
            onClick={() => { window.location.href = '/forgot-password'; }}
            disabled={submitting}
            style={{
              background: 'none',
              border: 'none',
              padding: 0,
              color: '#0068ff',
              textDecoration: 'underline',
              cursor: 'pointer',
              fontSize: '0.88rem',
              fontWeight: 500,
            }}
          >
            Quên mật khẩu?
          </button>
        </div>
      </form>
    </div>
  );
}
