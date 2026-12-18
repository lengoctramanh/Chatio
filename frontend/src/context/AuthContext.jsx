import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { getMeApi, loginApi, logoutApi, changePasswordApi } from '../api/auth';
import { setCsrfToken, setUnauthorizedHandler } from '../api/client';
import { connectSocket, disconnectSocket } from '../socket/socketClient';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [initializing, setInitializing] = useState(true);
  const [sessionNotice, setSessionNotice] = useState('');

  const clearSession = useCallback((notice = '') => {
    setCsrfToken(null);
    setUser(null);
    disconnectSocket();
    if (notice) setSessionNotice(notice);
  }, []);

  useEffect(() => {
    let active = true;
    let bootstrapped = false;

    setUnauthorizedHandler(() => {
      if (!active) return;
      if (bootstrapped) {
        clearSession('Phiên đăng nhập đã hết hạn hoặc bị thu hồi. Vui lòng đăng nhập lại.');
      } else {
        clearSession();
      }
    });

    getMeApi()
      .then((data) => {
        if (active) setUser(data.user);
      })
      .catch(() => {
        if (active) clearSession();
      })
      .finally(() => {
        bootstrapped = true;
        if (active) setInitializing(false);
      });

    return () => {
      active = false;
    };
  }, [clearSession]);

  useEffect(() => {
    if (!user || user.mustChangePassword || (user.role === 'user' && (!user.emailAllowed || !user.emailVerified)) || (user.role === 'admin' && !user.emailVerified)) {
      disconnectSocket();
      return undefined;
    }

    const s = connectSocket();

    const handleAuthFailure = (notice) => {
      clearSession(notice || 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');
    };

    const handleAuthErrorCode = (codeRaw, statusRaw) => {
      const code = String(codeRaw || '').toUpperCase();
      const status = Number(statusRaw || 0);
      if (code === 'PASSWORD_CHANGE_REQUIRED' || code === 'EMAIL_VERIFICATION_REQUIRED') {
        window.location.reload();
        return true;
      }
      if (code === 'ACCOUNT_INACTIVE') {
        handleAuthFailure('Tài khoản của bạn đã bị khóa. Vui lòng liên hệ quản trị viên.');
        return true;
      }
      if (code === 'UNAUTHENTICATED' || status === 401) {
        handleAuthFailure('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');
        return true;
      }
      return false;
    };

    const onConnectError = (err) => {
      const raw = String(err?.message || '');
      const code = String(err?.data?.code || raw);
      handleAuthErrorCode(code, 0);
    };

    const onSocketError = (err) => {
      handleAuthErrorCode(err?.code, err?.status);
    };

    const onDisconnect = (reason) => {
      if (reason === 'io server disconnect') {
        handleAuthFailure('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');
      }
    };

    s.on('connect_error', onConnectError);
    s.on('socket:error', onSocketError);
    s.on('disconnect', onDisconnect);

    return () => {
      s.off('connect_error', onConnectError);
      s.off('socket:error', onSocketError);
      s.off('disconnect', onDisconnect);
    };
  }, [user, clearSession]);

  const login = useCallback(async (username, password) => {
    setSessionNotice('');
    const data = await loginApi(username, password);
    setUser(data.user);
    return data.user;
  }, []);

  const logout = useCallback(async () => {
    try {
      await logoutApi();
    } finally {
      disconnectSocket();
      clearSession();
    }
  }, [clearSession]);

  const changePassword = useCallback(async (currentPassword, newPassword) => {
    const result = await changePasswordApi(currentPassword, newPassword);
    if (!result?.confirmationRequired) clearSession('Đổi mật khẩu thành công. Vui lòng đăng nhập lại.');
    return result;
  }, [clearSession]);

  const value = useMemo(
    () => ({
      user,
      initializing,
      sessionNotice,
      setSessionNotice,
      login,
      logout,
      changePassword,
    }),
    [user, initializing, sessionNotice, login, logout, changePassword]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth phải dùng bên trong AuthProvider');
  return ctx;
}
