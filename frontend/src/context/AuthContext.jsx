import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { getMeApi, loginApi, logoutApi, changePasswordApi } from '../api/auth';
import { setCsrfToken, setUnauthorizedHandler } from '../api/client';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [initializing, setInitializing] = useState(true);
  const [sessionNotice, setSessionNotice] = useState('');

  const clearSession = useCallback((notice = '') => {
    setCsrfToken(null);
    setUser(null);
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