import { apiFetch } from './client';

export function listConversationsApi() {
  return apiFetch('/conversations');
}

export function getConversationApi(id) {
  return apiFetch(`/conversations/${id}`);
}

export function listMessagesApi(conversationId, { limit = 30, before } = {}) {
  const params = new URLSearchParams();
  params.set('limit', String(limit));
  if (before) params.set('before', before);
  return apiFetch(`/conversations/${conversationId}/messages?${params.toString()}`);
}

export function sendMessageApi(conversationId, { clientMsgId, bodyText }) {
  return apiFetch(`/conversations/${conversationId}/messages`, {
    method: 'POST',
    body: JSON.stringify({ clientMsgId, bodyText }),
  });
}

export function createDirectApi(peerUserId) {
  return apiFetch('/conversations/direct', {
    method: 'POST',
    body: JSON.stringify({ peerUserId }),
  });
}

export function createGroupApi(name, memberIds) {
  return apiFetch('/conversations/groups', {
    method: 'POST',
    body: JSON.stringify({ name, memberIds }),
  });
}

export function listMembersApi(conversationId) {
  return apiFetch(`/conversations/${conversationId}/members`);
}

export function addMemberApi(conversationId, userId) {
  return apiFetch(`/conversations/${conversationId}/members`, {
    method: 'POST',
    body: JSON.stringify({ userId }),
  });
}

export function removeMemberApi(conversationId, userId) {
  return apiFetch(`/conversations/${conversationId}/members/${userId}`, {
    method: 'DELETE',
  });
}