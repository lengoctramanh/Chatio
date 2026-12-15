import { apiFetch, ApiError } from './client';

export async function listSelectableUsersApi() {
  try {
    const data = await apiFetch('/users');
    return Array.isArray(data?.users) ? data.users : [];
  } catch (err) {
    if (err instanceof ApiError && (err.status === 404 || err.status === 403)) {
      return [];
    }
    throw err;
  }
}