# API xác thực, phiên và phân quyền

Theo SRS: FR-01, SEC-01, SEC-02, SEC-03, SEC-04, ACC-01 → ACC-04.

## Thiết kế

- **Định danh tài khoản bằng `username`:** Username dài 3–50 ký tự, chỉ gồm chữ, số và `. _ -`, không được trùng (ràng buộc `UNIQUE` trong bảng `users`). Tài khoản có thể lưu thêm email để xác minh và khôi phục mật khẩu. API đăng nhập dùng `username`.
- **Phiên lưu trong CSDL** (bảng `sessions`), không dùng JWT. Khi đăng nhập, backend sinh token ngẫu nhiên 32 byte, đặt vào cookie `chatio_sid` (`HttpOnly`, `Secure`, `SameSite=Strict`). CSDL chỉ lưu SHA-256 của token.
- **Hết hạn:** sau 15 phút không hoạt động (`last_activity_at`, tự gia hạn mỗi request), và tối đa 8 giờ kể từ lúc đăng nhập (`expires_at`).
- **Thu hồi:** đặt `revoked_at`. Đăng xuất thu hồi phiên hiện tại. Đổi mật khẩu thu hồi mọi phiên của user. Phiên của tài khoản có `status` khác `active` bị từ chối ngay ở request kế tiếp.
- **Không có `/auth/refresh`:** phiên trong CSDL tự gia hạn khi người dùng còn hoạt động nên không cần cặp access/refresh token.
- **Mật khẩu:** Argon2id, tối thiểu 15 ký tự.
- **Chống dò mật khẩu:** tối đa 5 lần sai/tài khoản và 20 lần sai/IP trong 15 phút, vượt quá trả `429` kèm `Retry-After`. Bộ đếm nằm trong bộ nhớ tiến trình (đủ cho một instance backend).
- **CSRF, hai lớp:**
  1. Mọi request `POST/PUT/PATCH/DELETE` tới `/api` đến từ trang web khác đều bị chặn bằng `403 CROSS_SITE_REQUEST`, kể cả `/login` (chống login CSRF). Điều kiện chặn: trình duyệt gửi `Sec-Fetch-Site: cross-site`, hoặc `Origin` là `null`, hoặc `Origin` không phải origin của backend và không nằm trong `ALLOWED_ORIGINS` (mặc định `http://localhost:5173`). Lần bị chặn được ghi `ACCESS_DENIED`.
  2. Request đã có phiên phải gửi thêm header `X-CSRF-Token`. Token lấy từ response của `/login` hoặc `/me`, gắn với phiên hiện tại.
  - Ngoài ra, `/login`, `/register`, `/change-password` chỉ nhận `Content-Type: application/json` (`415` nếu khác), nên form HTML của trang khác không gửi được dữ liệu hợp lệ. Backend không bật CORS nên trang khác cũng không gửi được JSON kèm cookie.
- **Chống SQL Injection:** mọi truy vấn dùng tham số `$1, $2…` của `pg`, không ghép chuỗi. Ví dụ tìm tài khoản khi đăng nhập (`src/models/user.js`):

  ```js
  db.query(`SELECT ... FROM users WHERE username = $1`, [username]);
  ```

  Mật khẩu gốc được kiểm tra bằng Argon2 và không được truyền vào câu SQL.
- **Không đăng ký công khai:** `/api/auth/register` chỉ cho admin tạo user thường. Tài khoản mới có `must_change_password = true`.
- **Nhật ký:** ghi `LOGIN`, `LOGOUT`, `PASSWORD_CHANGE`, `ACCOUNT_CREATE`, `ADMIN_CREATE_REJECTED` và `ACCESS_DENIED` vào `audit_logs`.

Định dạng lỗi chung là `{ "error": { "code": "...", "message": "..." } }`.

## Endpoint

| Method & path | Yêu cầu | Mô tả |
|---|---|---|
| `POST /api/auth/login` | — | Đăng nhập |
| `POST /api/auth/logout` | cookie + CSRF | Thu hồi phiên hiện tại |
| `GET /api/auth/me` | cookie | Thông tin user + CSRF token |
| `POST /api/auth/change-password` | cookie + CSRF | Đổi mật khẩu, thu hồi mọi phiên |
| `POST /api/auth/register` | admin + CSRF | Admin tạo tài khoản user thường |
| `GET /api/admin/ping` | admin | API thử middleware phân quyền |

### `POST /api/auth/login`

```json
{ "username": "alice", "password": "mat-khau-it-nhat-15-ky-tu" }
```

- `200`: set cookie `chatio_sid`, trả `{ user, csrfToken, expiresAt }`. Nếu `user.mustChangePassword` là `true`, frontend chuyển sang trang đổi mật khẩu.
- `400`: thiếu username/password.
- `401 INVALID_CREDENTIALS`: sai thông tin, tài khoản không tồn tại hoặc bị khóa (cùng một thông báo). Username chứa câu lệnh SQL cũng chỉ được xử lý như một username không tồn tại.
- `403 CROSS_SITE_REQUEST`: request đến từ trang web khác (login CSRF).
- `415 UNSUPPORTED_MEDIA_TYPE`: body không phải JSON.
- `429 TOO_MANY_ATTEMPTS`: vượt giới hạn thử sai.

### `POST /api/auth/logout`

Gửi header `X-CSRF-Token`. API trả `204` và xóa cookie. Nếu phiên hợp lệ nhưng sai token, API trả `403 CSRF_INVALID` và giữ phiên. Nếu phiên đã hết hiệu lực, API xóa cookie và trả `204`.

### `GET /api/auth/me`

- `200`: trả `{ user, csrfToken }`.
- `401`: chưa đăng nhập, phiên hết hạn hoặc đã bị thu hồi.

### `POST /api/auth/change-password`

```json
{ "currentPassword": "...", "newPassword": "..." }
```

- `200`: đổi thành công, mọi phiên bị thu hồi, phải đăng nhập lại.
- `400`: mật khẩu mới ngắn hơn 15 ký tự hoặc trùng mật khẩu cũ.
- `401 INVALID_CURRENT_PASSWORD`: sai mật khẩu hiện tại.

### `POST /api/auth/register` (admin)

```json
{ "username": "alice", "password": "mat-khau-khoi-tao-15-ky-tu", "role": "user" }
```

Admin phải có phiên hợp lệ, đã đổi mật khẩu lần đầu và gửi `X-CSRF-Token` hợp lệ. API chỉ tạo tài khoản có vai trò `user`. Có thể bỏ `role` vì mặc định là `user`. Trường `email` là tùy chọn. Tài khoản mới phải đổi mật khẩu ở lần đăng nhập đầu tiên.

| Mã HTTP | Kết quả |
|---|---|
| `201` | Tạo user thành công, trả `{ user }` |
| `400 VALIDATION_ERROR` | Dữ liệu không hợp lệ hoặc `role` khác `user` và `admin` |
| `401 UNAUTHENTICATED` | Phiên đăng nhập không hợp lệ hoặc đã hết hạn |
| `403 PASSWORD_CHANGE_REQUIRED` | Tài khoản gọi API chưa đổi mật khẩu lần đầu |
| `403 FORBIDDEN` | Tài khoản gọi API không có quyền admin |
| `403 CSRF_INVALID` | Thiếu hoặc sai CSRF token |
| `403 ROLE_NOT_ALLOWED` | Gửi `"role": "admin"` với dữ liệu hợp lệ |
| `409 USERNAME_TAKEN` | Username đã tồn tại |
| `409 EMAIL_TAKEN` | Email đã được sử dụng |
| `415 UNSUPPORTED_MEDIA_TYPE` | Body không phải JSON |

## Dùng middleware trong module khác

```js
import { requireAuth, requireCsrf, requireRole } from '../middleware/auth.js';

router.get('/conversations', requireAuth, handler);          // đã đăng nhập
router.post('/messages', requireAuth, requireCsrf, handler);  // thay đổi dữ liệu
router.post('/admin/users/:id/lock', requireAuth, requireRole('admin'), requireCsrf, handler);
```

- `rejectCrossSiteRequests` áp dụng cho toàn bộ `/api` trong `src/app.js`.
- Sau `requireAuth`, request có `req.user = { id, username, role, status, mustChangePassword }` và `req.sessionId`.
- `requireAuth` trả `401` khi không có phiên hợp lệ và `403 PASSWORD_CHANGE_REQUIRED` khi tài khoản chưa đổi mật khẩu lần đầu.
- `requireRole('admin')` trả `403` và ghi `ACCESS_DENIED` vào nhật ký.
- Khi khóa tài khoản hoặc admin đặt lại mật khẩu, gọi `revokeAllUserSessions(userId, client)` trong `src/lib/sessions.js` (ACC-03).
- Socket.IO lấy cookie `chatio_sid` từ handshake, gọi `findActiveSession(token)` để xác thực và kiểm tra lại ở từng event.

## Thử nhanh bằng curl

```bash
curl -c cj -X POST http://localhost:3000/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"username":"admin","password":"..."}'
# Lấy csrfToken trong response
curl -b cj http://localhost:3000/api/auth/me
curl -b cj -X POST http://localhost:3000/api/auth/logout -H "X-CSRF-Token: <csrfToken>"
```

Trên Windows PowerShell, dùng `curl.exe` để gọi chương trình curl.