import { apiFetch } from './client';

export function forgotPasswordApi(usernameOrEmail) {
  return apiFetch('/auth/forgot-password', {
    method: 'POST',
    body: JSON.stringify({ usernameOrEmail }),
  });
}

export function resetPasswordApi({ token, newPassword, recoveryCode }) {
  return apiFetch('/auth/reset-password', {
    method: 'POST',
    body: JSON.stringify({
      token,
      newPassword,
      ...(recoveryCode ? { recoveryCode } : {}),
    }),
  });
}

export function resetPasswordOptionsApi(token) {
  return apiFetch('/auth/reset-password/options', {
    method: 'POST',
    body: JSON.stringify({ token }),
  });
}

export function sendVerificationApi() {
  return apiFetch('/auth/email/send-verification', {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export function verifyEmailApi(token) {
  return apiFetch('/auth/email/verify', {
    method: 'POST',
    body: JSON.stringify({ token }),
  });
}

export function verifyUserEmailLinkApi(token) {
  return apiFetch('/auth/email/verify-link', {
    method: 'POST',
    body: JSON.stringify({ token }),
  });
}

export function changeEmailApi({ newEmail, currentPassword }) {
  return apiFetch('/auth/email/change', {
    method: 'POST',
    body: JSON.stringify({ newEmail, currentPassword }),
  });
}

export function registerUserApi({ username, password, email }) {
  return apiFetch('/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      username,
      password,
      role: 'user',
      email,
    }),
  });
}

export function getRecoveryCodesStatusApi() {
  return apiFetch('/admin/recovery-codes/status');
}

export function regenerateRecoveryCodesApi(currentPassword) {
  return apiFetch('/auth/recovery-codes/regenerate', {
    method: 'POST',
    body: JSON.stringify({ currentPassword }),
  });
}

export function listAdminUsersApi() {
  return apiFetch('/admin/users');
}

export function updateUserStatusApi(id, status) {
  return apiFetch(`/admin/users/${id}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  });
}

export function adminResetPasswordApi(id, newPassword) {
  return apiFetch(`/admin/users/${id}/reset-password`, {
    method: 'POST',
    body: JSON.stringify({ newPassword }),
  });
}

export function revokeUserSessionsApi(id) {
  return apiFetch(`/admin/users/${id}/revoke-sessions`, {
    method: 'POST',
  });
}
export function adminUpdateUserEmailApi(id, email) {
  return apiFetch(`/admin/users/${id}/email`, {
    method: 'PATCH',
    body: JSON.stringify({ email }),
  });
}
