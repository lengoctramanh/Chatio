import dotenv from 'dotenv';

// Chạy ngoài Docker: đọc file .env ở thư mục gốc Chatio.
// Trong Docker, biến môi trường đến từ compose.yaml; dotenv không ghi đè biến đã có.
dotenv.config({ path: new URL('../../.env', import.meta.url), quiet: true });

const toInt = (value, fallback) => {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

const isProduction = process.env.NODE_ENV === 'production';
if (isProduction && (!process.env.APP_PUBLIC_URL || process.env.COOKIE_SECURE === 'false')) {
  throw new Error('Production requires APP_PUBLIC_URL and secure session cookies');
}
const appPublicUrl = new URL(
  process.env.APP_PUBLIC_URL || (
    isProduction
      ? 'https://chat.congty.local'
      : 'http://localhost:5173'
  )
);

const isLocalDevelopment =
  !isProduction &&
  appPublicUrl.protocol === 'http:' &&
  ['localhost', '127.0.0.1'].includes(appPublicUrl.hostname);

if (appPublicUrl.protocol !== 'https:' && !isLocalDevelopment) {
  throw new Error('APP_PUBLIC_URL phải sử dụng HTTPS');
}

const csrfSecret = process.env.CSRF_SECRET ?? '';
if (csrfSecret.length < 32) {
  throw new Error('CSRF_SECRET phải được đặt trong .env và dài ít nhất 32 ký tự');
}

// Origin của frontend được phép gửi request thay đổi dữ liệu (chống CSRF, kể cả login CSRF).
// Mặc định là Vite dev server; khi triển khai, đặt ALLOWED_ORIGINS=https://chat.noi-bo.local
const allowedOrigins = (process.env.ALLOWED_ORIGINS || (isProduction ? appPublicUrl.origin : 'http://localhost:5173'))
  .split(',')
  .map((origin) => origin.trim().replace(/\/+$/, ''))
  .filter(Boolean);

if (isProduction && (
  !allowedOrigins.includes(appPublicUrl.origin) ||
  allowedOrigins.some((origin) => {
    const url = new URL(origin);
    return url.protocol !== 'https:' || url.origin !== origin;
  })
)) {
  throw new Error('Production requires explicit HTTPS frontend origins');
}

export const config = Object.freeze({
  isProduction,
  appPublicUrl: appPublicUrl.origin,
  port: toInt(process.env.PORT, 3000),
  allowedOrigins,
  allowedEmailDomains: Object.freeze((process.env.ALLOWED_EMAIL_DOMAINS || '')
    .split(',').map((domain) => domain.trim().toLowerCase()).filter(Boolean)),

  session: {
    cookieName: 'chatio_sid',
    // SEC-02: hết hạn sau 15 phút không hoạt động.
    idleMinutes: toInt(process.env.SESSION_IDLE_MINUTES, 15),
    // Thời hạn tuyệt đối của một phiên, dù vẫn hoạt động.
    absoluteHours: toInt(process.env.SESSION_ABSOLUTE_HOURS, 8),
    // Chỉ đặt COOKIE_SECURE=false khi chạy thử qua HTTP trên LAN.
    cookieSecure: process.env.COOKIE_SECURE !== 'false',
  },

  csrfSecret,

  password: {
    // SEC-01: tối thiểu 15 ký tự.
    minLength: 15,
    maxLength: 256,
  },

  loginLimit: {
    windowMinutes: toInt(process.env.LOGIN_LIMIT_WINDOW_MINUTES, 15),
    maxFailuresPerAccount: toInt(process.env.LOGIN_LIMIT_PER_ACCOUNT, 5),
    maxFailuresPerIp: toInt(process.env.LOGIN_LIMIT_PER_IP, 20),
  },
});
