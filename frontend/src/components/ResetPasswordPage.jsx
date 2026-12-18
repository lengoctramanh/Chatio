import { useEffect, useRef, useState } from 'react';
import { resetPasswordApi, resetPasswordOptionsApi } from '../api/authExtra';

export default function ResetPasswordPage({ initialToken = '', onDone }) {
  const started = useRef(false);
  const [newPassword, setNewPassword] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [requiresRecoveryCode, setRequiresRecoveryCode] = useState(null);
  const [loading, setLoading] = useState(Boolean(initialToken));
  const [submitting, setSubmitting] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [error, setError] = useState(initialToken ? '' : 'Liên kết đặt lại mật khẩu không hợp lệ.');
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!initialToken || started.current) return;
    started.current = true;
    resetPasswordOptionsApi(initialToken)
      .then((options) => setRequiresRecoveryCode(options.requiresRecoveryCode))
      .catch((err) => setError(err.message || 'Liên kết đặt lại mật khẩu không hợp lệ hoặc đã hết hạn.'))
      .finally(() => setLoading(false));
  }, [initialToken]);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const result = await resetPasswordApi({
        token: initialToken,
        newPassword,
        ...(requiresRecoveryCode ? { recoveryCode: recoveryCode.trim() } : {}),
      });
      setMessage(result?.message || 'Đặt lại mật khẩu thành công.');
      setCompleted(true);
      window.history.replaceState(null, '', '/reset-password');
    } catch (err) {
      setError(err.message || 'Không thể đặt lại mật khẩu.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-page">
      <form className="auth-card" onSubmit={handleSubmit}>
        <h1>Đặt lại mật khẩu</h1>
        {loading && <p className="auth-subtitle" role="status">Đang kiểm tra liên kết...</p>}
        {message && <div className="banner info" role="status">{message}</div>}
        {error && <div className="banner error" role="alert">{error}</div>}

        {!loading && requiresRecoveryCode !== null && !completed && (
          <>
            <label htmlFor="reset-new-password">Mật khẩu mới (tối thiểu 15 ký tự)
              <input id="reset-new-password" type="password" autoComplete="new-password" minLength={15} maxLength={256} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} required disabled={submitting} />
            </label>

            {requiresRecoveryCode && (
              <label htmlFor="reset-recovery-code">Mã khôi phục admin
                <input id="reset-recovery-code" type="text" autoComplete="off" value={recoveryCode} onChange={(event) => setRecoveryCode(event.target.value)} required disabled={submitting} />
              </label>
            )}

            <button type="submit" className="primary-btn" disabled={submitting}>
              {submitting ? 'Đang xử lý...' : 'Đặt lại mật khẩu'}
            </button>
          </>
        )}

        <button type="button" className="secondary-btn" onClick={onDone}>
          Về đăng nhập
        </button>
      </form>
    </div>
  );
}
