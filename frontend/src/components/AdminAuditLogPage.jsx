import ChatioBrand from './ChatioBrand';
import { useEffect, useState } from 'react';
import { listAuditLogsApi } from '../api/audit';
import './AdminAuditLogPage.css';

const EVENTS = {
  ADMIN_CREATE: 'Khởi tạo Admin',
  ADMIN_CREATE_REJECTED: 'Từ chối tạo Admin',
  ACCOUNT_CREATE: 'Tạo tài khoản',
  LOGIN: 'Đăng nhập',
  LOGOUT: 'Đăng xuất',
  EMAIL_VERIFICATION_REQUEST: 'Yêu cầu xác minh email',
  EMAIL_VERIFIED: 'Xác minh email',
  EMAIL_CHANGE: 'Đổi email',
  ADMIN_EMAIL_CHANGE: 'Admin cập nhật email User',
  PASSWORD_CHANGE: 'Đổi mật khẩu',
  ADMIN_PASSWORD_CHANGE_REQUEST: 'Yêu cầu đổi mật khẩu Admin',
  PASSWORD_RESET_REQUEST: 'Yêu cầu khôi phục mật khẩu',
  PASSWORD_RESET_SUCCESS: 'Đặt lại mật khẩu',
  PASSWORD_RESET_FAILURE: 'Khôi phục mật khẩu thất bại',
  ADMIN_PASSWORD_RESET: 'Cấp mật khẩu tạm',
  RECOVERY_CODES_ISSUED: 'Cấp mã khôi phục',
  RECOVERY_CODES_REGENERATED: 'Tạo lại mã khôi phục',
  ACCOUNT_LOCK: 'Khóa tài khoản',
  ACCOUNT_UNLOCK: 'Mở khóa tài khoản',
  SESSIONS_REVOKED: 'Thu hồi phiên',
  GROUP_CREATE: 'Tạo nhóm',
  GROUP_MEMBER_ADD: 'Thêm thành viên',
  GROUP_MEMBER_REMOVE: 'Xóa thành viên',
  FILE_UPLOAD: 'Gửi tệp',
  FILE_DOWNLOAD: 'Tải tệp',
  ACCESS_DENIED: 'Từ chối truy cập',
  AUDIT_LOG_VIEW: 'Xem nhật ký bảo mật',
};
const DETAILS = {
  targetUsername: 'Tài khoản đích', targetUserId: 'ID tài khoản đích',
  username: 'Tên được nhập', reason: 'Lý do', action: 'Thao tác',
  method: 'Phương thức', role: 'Vai trò', requiredRole: 'Quyền yêu cầu',
  transport: 'Kết nối', origin: 'Nguồn yêu cầu', conversationId: 'ID hội thoại',
  fileId: 'ID tệp', memberCount: 'Số thành viên', sizeBytes: 'Dung lượng (byte)',
};
const EMPTY = { username: '', eventType: '', outcome: '', from: '', to: '' };
const initialRequest = () => ({ filters: {}, cursors: [null] });

function dayBoundary(date, nextDay = false) {
  if (!date) return '';
  const [year, month, day] = date.split('-').map(Number);
  return new Date(year, month - 1, day + (nextDay ? 1 : 0)).toISOString();
}

export default function AdminAuditLogPage() {
  const [draft, setDraft] = useState(EMPTY);
  const [request, setRequest] = useState(initialRequest);
  const [logs, setLogs] = useState([]);
  const [nextCursor, setNextCursor] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [formError, setFormError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    listAuditLogsApi(request.filters, request.cursors.at(-1), controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        setLogs(data.logs);
        setNextCursor(data.nextCursor);
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setLogs([]);
          setNextCursor(null);
          setError(err.message || 'Không thể tải nhật ký.');
        }
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [request]);

  const navigate = (next) => {
    setLoading(true);
    setError('');
    setLogs([]);
    setNextCursor(null);
    setRequest(next);
  };

  function applyFilters(event) {
    event.preventDefault();
    setFormError('');
    if (draft.from && draft.to && draft.from > draft.to) {
      setFormError('Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.');
      return;
    }
    navigate({
      filters: { ...draft, username: draft.username.trim(),
        from: dayBoundary(draft.from), to: dayBoundary(draft.to, true) },
      cursors: [null],
    });
  }

  const update = (key) => (event) => setDraft((previous) => ({ ...previous, [key]: event.target.value }));

  return (
    <div className="admin-page audit-page">
      <header className="top-bar workspace-top-bar">
        <div className="top-bar-left">
          <ChatioBrand />
        </div>
        <div className="top-bar-right workspace-nav">
          <a className="admin-back" href="/admin/users">Quản lý người dùng</a>
          <a className="admin-back" href="/">← Về trang chủ</a>
        </div>
      </header>
      <div className="workspace-scroll">
      <main className="admin-container">
        <div className="admin-heading">
          <h1>Nhật ký bảo mật</h1>
          <button type="button" className="secondary-btn small" disabled={loading}
            onClick={() => navigate({ ...request, cursors: [null] })}>↻ Làm mới</button>
        </div>
        <section className="admin-panel audit-panel">
          <form className="audit-filters" onSubmit={applyFilters}>
            <label>Tên đăng nhập
              <input value={draft.username} onChange={update('username')} maxLength={50} placeholder="Người thực hiện" />
            </label>
            <label>Sự kiện
              <select value={draft.eventType} onChange={update('eventType')}>
                <option value="">Tất cả sự kiện</option>
                {Object.entries(EVENTS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </select>
            </label>
            <label>Kết quả
              <select value={draft.outcome} onChange={update('outcome')}>
                <option value="">Tất cả</option><option value="success">Thành công</option><option value="failure">Thất bại</option>
              </select>
            </label>
            <label>Từ ngày<input type="date" value={draft.from} onChange={update('from')} /></label>
            <label>Đến ngày<input type="date" value={draft.to} onChange={update('to')} /></label>
            <div className="audit-filter-actions">
              <button type="submit" className="primary-btn small" disabled={loading}>Lọc</button>
              <button type="button" className="secondary-btn small" disabled={loading}
                onClick={() => { setDraft(EMPTY); setFormError(''); navigate(initialRequest()); }}>Xóa lọc</button>
            </div>
          </form>
          {formError && <div className="banner error" role="alert">{formError}</div>}
          {error && <div className="banner error" role="alert">{error}</div>}
          <div className="audit-table-wrap">
            <table className="audit-table">
              <thead><tr><th>Thời gian</th><th>Người thực hiện</th><th>Sự kiện</th><th>Kết quả</th><th>IP</th><th>Chi tiết</th></tr></thead>
              <tbody>
                {loading ? <tr><td colSpan={6} className="audit-empty" role="status">Đang tải nhật ký...</td></tr>
                  : !logs.length ? <tr><td colSpan={6} className="audit-empty">Không có sự kiện phù hợp.</td></tr>
                  : logs.map((log) => (
                    <tr key={log.id}>
                      <td className="audit-time">{new Date(log.createdAt).toLocaleString('vi-VN')}</td>
                      <td>{log.actorUsername || (log.metadata.username ? `Chưa xác thực (${log.metadata.username})` : '—')}</td>
                      <td><strong>{EVENTS[log.eventType] || log.eventType}</strong><small className="audit-event-code">{log.eventType}</small></td>
                      <td><span className={`audit-outcome ${log.outcome}`}>{log.outcome === 'success' ? 'Thành công' : 'Thất bại'}</span></td>
                      <td className="audit-ip">{log.clientIp || '—'}</td>
                      <td>{Object.keys(log.metadata).length ? <details>
                        <summary>Xem chi tiết</summary>
                        <dl>{Object.entries(log.metadata).map(([key, value]) => <div key={key}><dt>{DETAILS[key] || key}</dt><dd>{String(value)}</dd></div>)}</dl>
                      </details> : '—'}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
          <div className="audit-pagination">
            <span>Trang {request.cursors.length} · {logs.length} sự kiện</span>
            <div>
              <button type="button" className="secondary-btn small" disabled={loading || request.cursors.length === 1}
                onClick={() => navigate({ ...request, cursors: request.cursors.slice(0, -1) })}>← Trang trước</button>
              <button type="button" className="secondary-btn small" disabled={loading || !nextCursor}
                onClick={() => navigate({ ...request, cursors: [...request.cursors, nextCursor] })}>Trang sau →</button>
            </div>
          </div>
        </section>
      </main>
      </div>
    </div>
  );
}
