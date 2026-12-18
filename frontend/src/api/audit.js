import { apiFetch } from './client';

export function listAuditLogsApi(filters, before, signal) {
  const params = new URLSearchParams({ limit: '30' });
  for (const [key, value] of Object.entries(filters)) {
    if (value) params.set(key, value);
  }
  if (before) params.set('before', before);
  return apiFetch(`/admin/audit-logs?${params}`, { signal });
}
