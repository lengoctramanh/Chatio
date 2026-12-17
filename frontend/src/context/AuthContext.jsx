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
    if (!user || user.mustChangePassword) {
      disconnectSocket();
      return undefined;
    }

    const s = connectSocket();

    const handleAuthFailure = (notice) => {
      clearSession(notice || 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');
    };

    const onConnectError = (err) => {
      const raw = String(err?.message || '').toUpperCase();
      const code = String(err?.data?.code || '').toUpperCase();
      const text = `${raw} ${code}`;

      if (text.includes('PASSWORD_CHANGE_REQUIRED')) {
        window.location.reload();
        return;
      }
      if (
        text.includes('UNAUTHENTICATED') ||
        text.includes('ACCOUNT_INACTIVE') ||
        text.includes('401') ||
        text.includes('403')
      ) {
        handleAuthFailure();
      }
    };

    const onDisconnect = (reason) => {
      if (reason === 'io server disconnect') {
        handleAuthFailure();
      }
    };

    s.on('connect_error', onConnectError);
    s.on('disconnect', onDisconnect);

    return () => {
      s.off('connect_error', onConnectError);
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
    clearSession('Đổi mật khẩu thành công. Vui lòng đăng nhập lại.');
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