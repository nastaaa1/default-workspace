import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { AUTH_TOKEN_KEY, verifyCode } from '../lib/auth.js';

const AuthContext = createContext(null);

/**
 * Проверяет, активен ли токен в sessionStorage.
 */
function isTokenActive() {
  try {
    const raw = sessionStorage.getItem(AUTH_TOKEN_KEY);
    if (!raw) return false;
    const token = JSON.parse(raw);
    if (!token.expiresAt) return false;
    return new Date(token.expiresAt) > new Date();
  } catch {
    return false;
  }
}

export function AuthProvider({ children }) {
  const [isAuthenticated, setIsAuthenticated] = useState(() => isTokenActive());
  const [email, setEmail] = useState(() => {
    try {
      const raw = sessionStorage.getItem(AUTH_TOKEN_KEY);
      if (!raw) return null;
      return JSON.parse(raw).email ?? null;
    } catch {
      return null;
    }
  });
  const [loginError, setLoginError] = useState('');
  const [loading, setLoading] = useState(false);

  // При монтировании проверяем токен (на случай если sessionStorage был повреждён)
  useEffect(() => {
    if (!isTokenActive() && isAuthenticated) {
      setIsAuthenticated(false);
      setEmail(null);
    }
  }, []);

  const login = useCallback((userEmail) => {
    const now = new Date();
    const expires = new Date(now.getTime() + 24 * 60 * 60 * 1000); // 24 часа

    const token = {
      email: userEmail.toLowerCase(),
      expiresAt: expires.toISOString(),
    };

    sessionStorage.setItem(AUTH_TOKEN_KEY, JSON.stringify(token));
    setIsAuthenticated(true);
    setEmail(token.email);
    setLoginError('');
  }, []);

  const logout = useCallback(() => {
    sessionStorage.removeItem(AUTH_TOKEN_KEY);
    setIsAuthenticated(false);
    setEmail(null);
    setLoginError('');
  }, []);

  const verify = useCallback(
    (code, userEmail) => {
      const targetEmail = userEmail ?? email;
      if (!targetEmail) {
        setLoginError('Сначала введите email');
        return false;
      }
      const ok = verifyCode(targetEmail, code);
      if (!ok) {
        setLoginError('Неверный код. Попробуйте ещё раз');
        return false;
      }
      setLoginError('');
      return true;
    },
    [email],
  );

  const clearError = useCallback(() => setLoginError(''), []);

  const value = useMemo(
    () => ({ isAuthenticated, email, login, logout, verify, loginError, loading, setLoading, clearError }),
    [isAuthenticated, email, login, logout, verify, loginError, loading, clearError],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth должен вызываться внутри AuthProvider');
  }
  return context;
}
