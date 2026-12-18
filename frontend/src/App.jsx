import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import './App.css';
import ChatioBrand from './components/ChatioBrand';
import {
  listConversationsApi,
  createDirectApi,
  createGroupApi,
} from './api/conversations';
import { listSelectableUsersApi } from './api/users';
import { AuthProvider, useAuth } from './context/AuthContext';
import { getSocket } from './socket/socketClient';
import ChangePasswordPage from './components/ChangePasswordPage';
import ConfirmAdminPasswordPage from './components/ConfirmAdminPasswordPage';
import ChatWindow from './components/ChatWindow';
import ConversationList from './components/ConversationList';
import CreateChatModal from './components/CreateChatModal';
import LoginPage from './components/LoginPage';
import AdminUsersPage from './components/AdminUsersPage';
import AdminAuditLogPage from './components/AdminAuditLogPage';
import ForgotPasswordPage from './components/ForgotPasswordPage';
import ResetPasswordPage from './components/ResetPasswordPage';
import AdminSupportNotice, { SupportPage } from './components/AdminSupportNotice';
import VerifyEmailPage from './components/VerifyEmailPage';
import AccountSettingsPage from './components/AccountSettingsPage';

function ChatApp() {
  const { user, logout, setSessionNotice, sessionNotice } = useAuth();

  const [conversations, setConversations] = useState([]);
  const [loadingConvs, setLoadingConvs] = useState(false);
  const [convError, setConvError] = useState('');
  const [activeConvId, setActiveConvId] = useState(null);
  const [showCreate, setShowCreate] = useState(false);
  const [availableUsers, setAvailableUsers] = useState([]);
  const [online, setOnline] = useState(navigator.onLine);
  const accountMenuRef = useRef(null);
  const conversationRequestRef = useRef(0);

  useEffect(() => {
    const closeOutside = (event) => {
      const menu = accountMenuRef.current;
      if (menu?.open && !menu.contains(event.target)) {
        menu.open = false;
      }
    };

    const closeOnEscape = (event) => {
      const menu = accountMenuRef.current;
      if (event.key === 'Escape' && menu?.open) {
        menu.open = false;
        menu.querySelector('summary')?.focus();
      }
    };

    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('keydown', closeOnEscape);

    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, []);


  useEffect(() => {
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const loadConversations = useCallback(async ({ background = false } = {}) => {
    const requestId = ++conversationRequestRef.current;
    if (!background) {
      setLoadingConvs(true);
      setConvError('');
      setSessionNotice('');
    }

    try {
      const data = await listConversationsApi();
      const list = data.conversations || [];

      if (requestId !== conversationRequestRef.current) return list;
      setConversations(list);
      setConvError('');

      setActiveConvId((prev) =>
        prev && list.some((c) => c.id === prev) ? prev : null
      );

      return list;
    } catch (err) {
      if (requestId !== conversationRequestRef.current) return [];
      setConvError(
        err.message || 'Không tải được danh sách hội thoại'
      );

      return [];
    } finally {
      if (requestId === conversationRequestRef.current) {
        setLoadingConvs(false);
      }
    }
  }, [setSessionNotice]);

  const collectKnownUsers = useCallback((list, extraUsers = []) => {
    const map = new Map();

    for (const c of list) {
      for (const m of c.members || []) {
        if (m.userId && m.username) {
          map.set(m.userId, {
            id: m.userId,
            userId: m.userId,
            username: m.username,
          });
        }
      }
    }

    for (const u of extraUsers) {
      const id = u.id || u.userId;

      if (id && u.username) {
        map.set(id, {
          id,
          userId: id,
          username: u.username,
        });
      }
    }

    return Array.from(map.values());
  }, []);

  useEffect(() => {
    if (!user || user.mustChangePassword) return undefined;

    let active = true;

    (async () => {
      const [list, usersFromApi] = await Promise.all([
        loadConversations(),
        listSelectableUsersApi().catch(() => []),
      ]);

      if (!active) return;

      setAvailableUsers(
        collectKnownUsers(list, usersFromApi)
      );
    })();

    return () => {
      active = false;
    };
  }, [user, loadConversations, collectKnownUsers]);

  const activeConversation = useMemo(
    () =>
      conversations.find((c) => c.id === activeConvId) || null,
    [conversations, activeConvId]
  );

  const handleAccessRevoked = useCallback(
    (conversationId, message) => {
      // Discard pending list responses that may contain a removed conversation.
      conversationRequestRef.current += 1;
      setLoadingConvs(false);
      setConversations((prev) =>
        prev.filter((c) => c.id !== conversationId)
      );

      setActiveConvId((prev) =>
        prev === conversationId ? null : prev
      );

      setSessionNotice(
        message || 'Bạn không còn quyền truy cập hội thoại này.'
      );
    },
    [setSessionNotice]
  );

  useEffect(() => {
    if (!user || user.mustChangePassword) return undefined;

    const s = getSocket();
    const refreshEvents = [
      'conversation:created',
      'conversation:updated',
      'conversation:member_added',
      'conversation:members_changed',
      'message:created',
      'connect',
    ];
    let refreshTimer = null;

    // Socket events are refresh signals; the authorized REST API is authoritative.
    // Coalesce simultaneous events without clearing the visible conversation list.
    const scheduleRefresh = () => {
      if (refreshTimer !== null) return;
      refreshTimer = setTimeout(() => {
        refreshTimer = null;
        void loadConversations({ background: true });
      }, 100);
    };

    const onConversationRemoved = (payload) => {
      const cid = payload?.conversationId ?? payload?.id;

      if (!cid) return;
      if (payload?.userId && payload.userId !== user.id) return;

      handleAccessRevoked(
        cid,
        'Bạn đã bị xóa khỏi hội thoại này.'
      );
    };

    refreshEvents.forEach((event) => s.on(event, scheduleRefresh));
    s.on('conversation:removed', onConversationRemoved);

    return () => {
      refreshEvents.forEach((event) => s.off(event, scheduleRefresh));
      s.off('conversation:removed', onConversationRemoved);
      if (refreshTimer !== null) clearTimeout(refreshTimer);
    };
  }, [user, handleAccessRevoked, loadConversations]);

  const handleMembersChanged = useCallback(
    (conversationId, members) => {
      setConversations((prev) =>
        prev.map((c) =>
          c.id === conversationId ? { ...c, members } : c
        )
      );
    },
    []
  );

  const handleBack = useCallback(
    () => setActiveConvId(null),
    []
  );

  const handleOpenCreate = useCallback(
    () => setShowCreate(true),
    []
  );

  const handleCloseCreate = useCallback(
    () => setShowCreate(false),
    []
  );

  const handleSelectConversation = useCallback(
    (c) => {
      setSessionNotice('');
      setActiveConvId(c.id);
    },
    [setSessionNotice]
  );

  const handlePasswordChangeRequired = useCallback(() => {
    window.location.reload();
  }, []);

  const handleCreateDirect = useCallback(
    async (peerUserId) => {
      const data = await createDirectApi(peerUserId);
      const conv = data.conversation;

      setSessionNotice('');

      setConversations((prev) => {
        const exists = prev.some((c) => c.id === conv.id);

        return exists
          ? prev.map((c) => (c.id === conv.id ? conv : c))
          : [conv, ...prev];
      });

      setActiveConvId(conv.id);
    },
    [setSessionNotice]
  );

  const handleCreateGroup = useCallback(
    async (name, memberIds) => {
      const data = await createGroupApi(name, memberIds);
      const conv = data.conversation;

      setSessionNotice('');
      setConversations((prev) => [conv, ...prev.filter((c) => c.id !== conv.id)]);
      setActiveConvId(conv.id);
    },
    [setSessionNotice]
  );

  if (user.mustChangePassword) {
    return <ChangePasswordPage />;
  }

  return (
    <div className="chat-layout">
      <header className="top-bar">
        <div className="top-bar-left">
          <ChatioBrand />
        </div>

        <div className="top-bar-right">
          <details className="account-dropdown" ref={accountMenuRef}>
            <summary className="user-chip account-dropdown-trigger">
              <span className="user-avatar">
                {user.username.slice(0, 1).toUpperCase()}
              </span>
              <span>{user.username}</span>
              <span className="account-dropdown-arrow" aria-hidden="true">
                ▾
              </span>
            </summary>

            <div className="account-dropdown-panel">
              <button
                type="button"
                className="account-dropdown-item"
                onClick={() => {
                  window.location.href = '/account';
                }}
              >
                Cài đặt tài khoản
              </button>

              {user.role === 'admin' && (
                <button
                  type="button"
                  className="account-dropdown-item"
                  onClick={() => {
                    window.location.href = '/admin/users';
                  }}
                >
                  Quản lý người dùng
                </button>
              )}

              {user.role === 'admin' && (
                <button
                  type="button"
                  className="account-dropdown-item"
                  onClick={() => { window.location.href = '/admin/audit-logs'; }}
                >
                  Nhật ký bảo mật
                </button>
              )}

              <div className="account-dropdown-divider" />

              <button
                type="button"
                className="account-dropdown-item logout-item"
                onClick={() => {
                  if (accountMenuRef.current) accountMenuRef.current.open = false;
                  void logout();
                }}
              >
                Đăng xuất
              </button>
            </div>
          </details>
        </div>
      </header>
      {sessionNotice && (
        <div
          className="banner info"
          style={{ margin: '10px 14px 0' }}
        >
          <span>{sessionNotice}</span>

          <button
            type="button"
            onClick={() => setSessionNotice('')}
          >
            ×
          </button>
        </div>
      )}

      {user.email && user.emailVerified === false && (
        <div
          className="banner warning"
          style={{
            margin: '10px 14px 0',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
          }}
        >
          <span>
            Tài khoản của bạn chưa xác minh email.
            Vui lòng xác minh để dùng tính năng khôi phục mật khẩu.
          </span>

          <button
            type="button"
            className="secondary-btn small"
            onClick={() => {
              window.location.href = '/verify-email?send=1';
            }}
          >
            Xác minh ngay
          </button>
        </div>
      )}

      <div
        className={`chat-main ${
          activeConversation ? 'has-active' : ''
        }`}
      >
        <ConversationList
          conversations={conversations}
          loading={loadingConvs}
          error={convError}
          activeId={activeConvId}
          currentUserId={user.id}
          onSelect={handleSelectConversation}
          onOpenCreate={handleOpenCreate}
          onRefresh={() => loadConversations()}
        />

        {activeConversation ? (
          <ChatWindow
            key={activeConversation.id}
            conversation={activeConversation}
            currentUser={user}
            online={online}
            availableUsers={availableUsers}
            onBack={handleBack}
            onAccessRevoked={handleAccessRevoked}
            onPasswordChangeRequired={
              handlePasswordChangeRequired
            }
            onMembersChanged={handleMembersChanged}
          />
        ) : (
          <main className="chat-window placeholder-pane">
            <div className="empty-state">
              Chọn một hội thoại bên trái hoặc bấm{' '}
              <strong>+ Hội thoại mới</strong>{' '}
              để bắt đầu nhắn tin.
            </div>
          </main>
        )}
      </div>

      {showCreate && (
        <CreateChatModal
          availableUsers={availableUsers}
          currentUserId={user.id}
          onClose={handleCloseCreate}
          onCreateDirect={handleCreateDirect}
          onCreateGroup={handleCreateGroup}
        />
      )}
    </div>
  );
}

function Gate() {
  const { user, initializing, logout } = useAuth();

  const path = window.location.pathname;
  const params = new URLSearchParams(window.location.search);

  if (initializing) {
    return (
      <div className="auth-page">
        Đang kiểm tra phiên đăng nhập...
      </div>
    );
  }

  if (path === '/support') {
    return <SupportPage fromForgotPassword={params.get('from') === 'forgot-password'} />;
  }

  const publicRecovery = path === '/reset-password' || path === '/forgot-password';
  if (user && !publicRecovery && user.mustChangePassword) {
    return <ChangePasswordPage />;
  }
  if (path === '/verify-email' && params.has('token') && (!user || user.role === 'user')) {
    return <VerifyEmailPage initialToken={params.get('token') || ''} required={Boolean(user)} />;
  }
  if (user?.role === 'user' && !publicRecovery && (!user.emailAllowed || !user.emailVerified)) {
    if (!user.emailAllowed) {
      return (
        <div className="auth-page">
          <section className="auth-card">
            <h1>Email doanh nghiệp</h1>
            <p className="auth-subtitle">Tài khoản chưa có email doanh nghiệp hợp lệ.</p>
            <AdminSupportNotice />
            <button type="button" className="secondary-btn" onClick={() => logout()}>Đăng xuất</button>
          </section>
        </div>
      );
    }
    return <VerifyEmailPage required initialToken={path === '/verify-email' ? params.get('token') || '' : ''} autoSend={path === '/verify-email' && params.get('send') === '1'} />;
  }

  if (path === '/verify-email') {
    if (!user) return <LoginPage />;

    if (user.mustChangePassword) {
      return <ChangePasswordPage />;
    }

    return (
      <VerifyEmailPage
        initialToken={params.get('token') || ''}
        autoSend={params.get('send') === '1'}
        onBack={() => {
          window.location.href = user.role === 'admin' && !user.emailVerified ? '/account' : '/';
        }}
      />
    );
  }

  if (path === '/reset-password') {
    return (
      <ResetPasswordPage
        initialToken={params.get('token') || ''}
        onDone={() => {
          window.location.href = '/';
        }}
      />
    );
  }

  if (path === '/forgot-password') {
    return (
      <ForgotPasswordPage
        onBack={() => {
          window.location.href = '/';
        }}
      />
    );
  }

  if (path === '/account') {
    if (!user) return <LoginPage />;

    if (user.mustChangePassword) {
      return <ChangePasswordPage />;
    }

    return <AccountSettingsPage />;
  }

  if (path === '/confirm-password-change') {
    if (!user) return <LoginPage />;
    if (user.role !== 'admin' || !user.emailVerified) {
      return <div className="auth-page"><section className="auth-card">
        <p>Vui lòng đăng nhập bằng tài khoản Admin đã xác minh email.</p>
        <button type="button" className="secondary-btn" onClick={() => logout()}>Đăng xuất</button>
      </section></div>;
    }
    return <ConfirmAdminPasswordPage token={params.get('token') || ''} />;
  }

  if (path === '/change-password') {
    if (!user) return <LoginPage />;

    return <ChangePasswordPage />;
  }

  if (user?.role === 'admin' && !user.emailVerified && !user.mustChangePassword) {
    if (!user.emailAllowed) return <AccountSettingsPage />;
    return (
      <VerifyEmailPage
        initialToken={params.get('token') || ''}
        onBack={() => { window.location.href = '/account'; }}
      />
    );
  }

  if (path === '/admin/audit-logs') {
    if (!user) return <LoginPage />;
    if (user.role !== 'admin') {
      return <div className="auth-page">Bạn không có quyền truy cập trang quản trị.</div>;
    }
    return <AdminAuditLogPage />;
  }

  if (path === '/admin/users') {
    if (!user) return <LoginPage />;

    if (user.mustChangePassword) {
      return <ChangePasswordPage />;
    }

    if (user.role !== 'admin') {
      return (
        <div className="auth-page">
          Bạn không có quyền truy cập trang quản trị.
        </div>
      );
    }

    return (
      <AdminUsersPage
        onBack={() => {
          window.location.href = '/';
        }}
      />
    );
  }

  if (!user) return <LoginPage />;

  if (user.mustChangePassword) {
    return <ChangePasswordPage />;
  }

  return <ChatApp />;
}

export default function App() {
  return (
    <AuthProvider>
      <Gate />
    </AuthProvider>
  );
}
