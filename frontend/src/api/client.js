const API_BASE = '/api';

let csrfToken = null;
let unauthorizedHandler = null;

export function setCsrfToken(token) {
  csrfToken = token || null;
}

export function getCsrfToken() {
  return csrfToken;
}

export function setUnauthorizedHandler(handler) {
  unauthorizedHandler = handler;
}

export class ApiError extends Error {
  constructor({ status, code, message, retryAfter }) {
    super(message || `HTTP ${status}`);
    this.name = 'ApiError';
    this.status = status;
    this.code = code || 'UNKNOWN_ERROR';
    this.retryAfter = retryAfter ?? null;
  }
}

export async function apiFetch(path, options = {}) {
  const method = (options.method || 'GET').toUpperCase();
  const headers = {
    Accept: 'application/json',
    ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    ...(options.headers || {}),
  };

  if (method !== 'GET' && method !== 'HEAD' && csrfToken) {
    headers['X-CSRF-Token'] = csrfToken;
  }

  let res;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      credentials: 'include',
      ...options,
      method,
      headers,
    });
  } catch {
    throw new ApiError({
      status: 0,
      code: 'NETWORK_ERROR',
      message: 'Không thể kết nối máy chủ. Kiểm tra mạng và thử lại.',
    });
  }

  if (res.status === 204) return null;

  let data;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (!res.ok) {
    const retryHeader = res.headers.get('Retry-After');
    const retryAfter = retryHeader ? Number(retryHeader) : null;
    const err = new ApiError({
      status: res.status,
      code: data?.error?.code,
      message: data?.error?.message || `Lỗi máy chủ (${res.status})`,
      retryAfter: Number.isFinite(retryAfter) ? retryAfter : null,
    });

    if (
      res.status === 401 &&
      err.code !== 'INVALID_CURRENT_PASSWORD' &&
      err.code !== 'INVALID_CREDENTIALS' &&
      typeof unauthorizedHandler === 'function') {
        unauthorizedHandler(err);
      }
    throw err;
  }

  return data;
}