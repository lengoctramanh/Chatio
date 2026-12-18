const contact = import.meta.env.VITE_IT_SUPPORT_CONTACT?.trim();

export default function AdminSupportNotice() {
  return (
    <div className="banner info">
      <strong>Liên hệ quản trị viên</strong>
      <div>{contact || 'Liên hệ bộ phận IT qua kênh hỗ trợ nội bộ của doanh nghiệp.'}</div>
      <div>Cung cấp tên đăng nhập để IT xác minh danh tính. Không cung cấp mật khẩu hiện tại.</div>
    </div>
  );
}
