import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { getAuthErrorMessage } from '../lib/auth.js';
import { supabase } from '../lib/supabase.js';

const AuthContext = createContext(null);

const LOADING_TEXT = 'Загрузка…';
const LOGIN_FALLBACK_ERROR = 'Не удалось войти. Попробуйте ещё раз';

/**
 * Возвращает email пользователя в нижнем регистре.
 * Lowercase обязателен: email участвует в ключе localStorage книг
 * (`reader-diary:user:{email}:...`), поэтому контракт нельзя менять.
 */
function toEmail(session) {
  const value = session?.user?.email;
  return typeof value === 'string' && value ? value.toLowerCase() : null;
}

/**
 * Возвращает идентификатор пользователя Supabase (auth.users.id).
 * Используется как владелец книг в public.books (user_id).
 */
function toUserId(session) {
  const value = session?.user?.id;
  return typeof value === 'string' && value ? value : null;
}

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [initializing, setInitializing] = useState(true);
  const [loading, setLoading] = useState(false);
  const [loginError, setLoginError] = useState('');

  useEffect(() => {
    let cancelled = false;

    // Первичное восстановление сессии. Ошибка означает «не авторизован»:
    // инициализация завершается, приложение показывает экран входа.
    supabase.auth
      .getSession()
      .then(({ data, error }) => {
        if (cancelled) return;
        setSession(error ? null : (data?.session ?? null));
      })
      .catch(() => {
        if (cancelled) return;
        setSession(null);
      })
      .finally(() => {
        if (cancelled) return;
        setInitializing(false);
      });

    // В callback только синхронное обновление состояния — никаких async-операций.
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (cancelled) return;
      setSession(nextSession ?? null);
    });

    return () => {
      cancelled = true;
      subscription.unsubscribe();
    };
  }, []);

  const login = useCallback(async (userEmail, password) => {
    const normalizedEmail = String(userEmail ?? '')
      .trim()
      .toLowerCase();

    setLoading(true);
    setLoginError('');

    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: normalizedEmail,
        password,
      });

      if (error) {
        const message = getAuthErrorMessage(error);
        setLoginError(message);
        return { ok: false, error: message };
      }

      // Не ждём события onAuthStateChange: сразу фиксируем сессию.
      setSession(data?.session ?? null);
      setLoginError('');
      return { ok: true, error: null };
    } catch {
      // Исходную ошибку не логируем: в ней могут быть данные запроса.
      setLoginError(LOGIN_FALLBACK_ERROR);
      return { ok: false, error: LOGIN_FALLBACK_ERROR };
    } finally {
      setLoading(false);
    }
  }, []);

  const logout = useCallback(async () => {
    setLoading(true);
    setLoginError('');

    try {
      // scope: 'local' удаляет сессию на этом устройстве даже без сети,
      // чтобы защищённые страницы сразу стали недоступны. Refresh-токен
      // при этом отзывается на сервере, когда соединение доступно.
      await supabase.auth.signOut({ scope: 'local' });
    } catch {
      // Локальную сессию всё равно сбрасываем ниже.
    } finally {
      setSession(null);
      setLoading(false);
    }
  }, []);

  const clearError = useCallback(() => setLoginError(''), []);

  const email = useMemo(() => toEmail(session), [session]);
  const userId = useMemo(() => toUserId(session), [session]);
  const isAuthenticated = Boolean(session?.user);

  const value = useMemo(
    () => ({
      isAuthenticated,
      email,
      userId,
      login,
      logout,
      loginError,
      loading,
      initializing,
      clearError,
    }),
    [
      isAuthenticated,
      email,
      userId,
      login,
      logout,
      loginError,
      loading,
      initializing,
      clearError,
    ],
  );

  return (
    <AuthContext.Provider value={value}>
      {initializing ? (
        <main className="page page--narrow">
          <p className="login-hint">{LOADING_TEXT}</p>
        </main>
      ) : (
        children
      )}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth должен вызываться внутри AuthProvider');
  }
  return context;
}
