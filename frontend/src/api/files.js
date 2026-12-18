import { apiFetch, ApiError } from './client';

export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
export const ATTACHMENT_ACCEPT = '.pdf,.png,.jpg,.jpeg,.txt';

export function validateSelectedFile(file) {
  if (!file || file.size === 0) return 'Tệp trống, vui lòng chọn tệp khác.';
  if (file.size > MAX_ATTACHMENT_BYTES) return 'Tệp vượt quá giới hạn 10 MB.';
  if (!/\.(pdf|png|jpe?g|txt)$/i.test(file.name)) return 'Chỉ hỗ trợ PDF, PNG, JPG, JPEG và TXT.';
  return '';
}

export function formatFileSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function uploadFileApi(conversationId, file, clientMsgId) {
  return apiFetch(`/conversations/${encodeURIComponent(conversationId)}/files`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/octet-stream',
      'X-File-Name': encodeURIComponent(file.name),
      'X-Client-Msg-Id': clientMsgId,
    },
    body: file,
  });
}

export async function downloadFileApi(fileId) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(fileId)) {
    throw new Error('Tệp không hợp lệ.');
  }
  // Use the authenticated same-origin endpoint, never an arbitrary URL.
  let res;
  try {
    res = await fetch(`/api/files/${fileId}/download`, { credentials: 'include', cache: 'no-store' });
  } catch {
    throw new Error('Không thể kết nối máy chủ. Vui lòng thử lại.');
  }
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new ApiError({ status: res.status, code: data?.error?.code,
      message: res.status === 404 || res.status === 403 ? 'Tệp không tồn tại hoặc bạn không còn quyền tải.' :
        res.status === 401 ? 'Phiên đăng nhập đã hết hạn.' : data?.error?.message || 'Không tải được tệp.' });
  }
  return res.blob();
}
