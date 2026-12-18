import { apiFetch, setCsrfToken } from './client';

export async function loginApi(username, password) {
  const data = await apiFetch('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });
  if (data?.csrfToken) setCsrfToken(data.csrfToken);
  return data;
}

export async function logoutApi() {
  try {
    await apiFetch('/auth/logout', { method: 'POST' });
  } finally {
    setCsrfToken(null);
  }
}

export async function getMeApi() {
  const data = await apiFetch('/auth/me');
  if (data?.csrfToken) setCsrfToken(data.csrfToken);
  return data;
}

export async function changePasswordApi(currentPassword, newPassword) {
  return apiFetch('/auth/change-password', {
    method: 'POST',
    body: JSON.stringify({ currentPassword, newPassword }),
  });
}
export async function confirmAdminPasswordChangeApi(token) {
  return apiFetch('/auth/confirm-admin-password-change', {
    method: 'POST',
    body: JSON.stringify({ token }),
  });
}
