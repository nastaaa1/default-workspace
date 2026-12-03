import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  AUTH_NETWORK_ERROR,
  PASSWORD_UPDATE_IN_PROGRESS_ERROR,
  RECOVERY_REQUIRED_ERROR,
  SESSION_CHANGED_ERROR,
  SESSION_INVALID_ERROR,
  getAuthErrorMessage,
  getAuthRedirectUrl,
  isValidPassword,
} from '../lib/auth.js';
import {
  clearRecoverySession,
  completeRecoverySession,
  isRecoveryActive,
  readRecoverySession,
} from '../lib/recovery-session.js';
import { subscribeToRecoverySignal } from '../lib/recovery-signal.js';
import { supabase } from '../lib/supabase.js';

const AuthContext = createContext(null);

const LOADING_TEXT = 'Загрузка…';
const LOGIN_FALLBACK_ERROR = 'Не удалось войти. Попробуйте ещё раз';
const REGISTER_FALLBACK_ERROR = 'Не удалось зарегистрироваться. Попробуйте ещё раз';
const RESEND_FALLBACK_ERROR = 'Не удалось отправить письмо. Попробуйте ещё раз';
const RESET_FALLBACK_ERROR = 'Не удалось отправить письмо. Попробуйте ещё раз';
const UPDATE_PASSWORD_FALLBACK_ERROR = 'Не удалось изменить пароль. Попробуйте ещё раз';

function normalizeEmail(value) {
  return String(value ?? '')
    .trim()
    .toLowerCase();
}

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
  const [recoverySessionState, setRecoverySessionState] = useState(() => readRecoverySession());
  const [recoveryChecked, setRecoveryChecked] = useState(false);
  const settleTimerRef = useRef(null);
  const passwordUpdateInFlightRef = useRef(false);

  const email = useMemo(() => toEmail(session), [session]);
  const userId = useMemo(() => toUserId(session), [session]);

  // Маркер показывается наружу только для текущего пользователя. Даже если
  // состояние ещё не очищено после смены аккаунта, чужой маркер не виден.
  const recoverySession = useMemo(() => {
    if (!recoverySessionState || !userId) return null;
    return recoverySessionState.userId === userId ? recoverySessionState : null;
  }, [recoverySessionState, userId]);

  useEffect(() => {
    let cancelled = false;

    // Первичное восстановление сессии. Ошибка означает «не авторизован»:
    // инициализация завершается, приложение показывает экран входа.
    supabase.auth
      .getSession()
      .then(({ data, error }) => {
        if (cancelled) return;

        const nextSession = error ? null : (data?.session ?? null);
        setSession(nextSession);
      })
      .catch(() => {
        if (cancelled) return;
        setSession(null);
      })
      .finally(() => {
        if (cancelled) return;
        setInitializing(false);

        // Supabase сообщает PASSWORD_RECOVERY в setTimeout(0) после разбора URL.
        // Даём событию шанс прийти до того, как страница решит, что recovery нет.
        settleTimerRef.current = setTimeout(() => {
          if (!cancelled) setRecoveryChecked(true);
        }, 0);
      });

    // В callback только синхронные операции — никаких async-операций.
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (cancelled) return;
      setSession(nextSession ?? null);

      if (event === 'SIGNED_OUT') {
        clearRecoverySession();
        setRecoverySessionState(null);
        setRecoveryChecked(true);
      }
    });

    return () => {
      cancelled = true;
      if (settleTimerRef.current) clearTimeout(settleTimerRef.current);
      subscription.unsubscribe();
    };
  }, []);

  // Recovery-событие перехватывается recovery-signal.js ещё до монтирования
  // React. Здесь только синхронизируем состояние и не пишем active-маркер.
  useEffect(() => {
    let cancelled = false;

    const unsubscribe = subscribeToRecoverySignal((marker) => {
      if (cancelled) return;
      setRecoverySessionState(marker);
      if (marker) setRecoveryChecked(true);
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  // Маркер recovery-режима принадлежит конкретному пользователю.
  // При выходе или смене аккаунта он больше не действует.
  useEffect(() => {
    if (initializing || !recoverySessionState) return;

    if (!userId || recoverySessionState.userId !== userId) {
      clearRecoverySession();
      setRecoverySessionState(null);
    }
  }, [initializing, userId, recoverySessionState]);

  const login = useCallback(async (userEmail, password) => {
    const normalizedEmail = normalizeEmail(userEmail);

    setLoading(true);
    setLoginError('');

    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: normalizedEmail,
        password,
      });

      if (error) {
        const message = getAuthErrorMessage(error, {
          fallback: LOGIN_FALLBACK_ERROR,
          invalidCredentialsFallback: 'Неверный email или пароль',
        });
        setLoginError(message);
        return { ok: false, error: message, code: error.code ?? null };
      }

      // Не ждём события onAuthStateChange: сразу фиксируем сессию.
      setSession(data?.session ?? null);
      setLoginError('');
      return { ok: true, error: null, code: null };
    } catch {
      // Исходную ошибку не логируем: в ней могут быть данные запроса.
      setLoginError(LOGIN_FALLBACK_ERROR);
      return { ok: false, error: LOGIN_FALLBACK_ERROR, code: null };
    } finally {
      setLoading(false);
    }
  }, []);

  const register = useCallback(async (userEmail, password) => {
    const normalizedEmail = normalizeEmail(userEmail);

    try {
      const { data, error } = await supabase.auth.signUp({
        email: normalizedEmail,
        password,
        options: {
          emailRedirectTo: getAuthRedirectUrl('/auth/callback'),
        },
      });

      if (error) {
        const message = getAuthErrorMessage(error, {
          fallback: REGISTER_FALLBACK_ERROR,
        });
        return { ok: false, error: message, code: error.code ?? null, needsEmailConfirmation: false };
      }

      // Confirm email выключен: Supabase сразу возвращает сессию.
      if (data?.session) {
        setSession(data.session);
      }

      // session === null означает, что нужно подтвердить email.
      // Для существующего аккаунта Supabase может вернуть обфусцированного
      // пользователя — интерфейс не должен раскрывать это различие.
      return {
        ok: true,
        error: null,
        code: null,
        needsEmailConfirmation: !data?.session,
      };
    } catch {
      return {
        ok: false,
        error: AUTH_NETWORK_ERROR,
        code: null,
        needsEmailConfirmation: false,
      };
    }
  }, []);

  const resendConfirmation = useCallback(async (userEmail) => {
    const normalizedEmail = normalizeEmail(userEmail);

    try {
      const { error } = await supabase.auth.resend({
        type: 'signup',
        email: normalizedEmail,
        options: {
          emailRedirectTo: getAuthRedirectUrl('/auth/callback'),
        },
      });

      if (error) {
        const message = getAuthErrorMessage(error, {
          fallback: RESEND_FALLBACK_ERROR,
        });
        return { ok: false, error: message, code: error.code ?? null };
      }

      return { ok: true, error: null, code: null };
    } catch {
      return { ok: false, error: AUTH_NETWORK_ERROR, code: null };
    }
  }, []);

  const requestPasswordReset = useCallback(async (userEmail) => {
    const normalizedEmail = normalizeEmail(userEmail);

    try {
      const { error } = await supabase.auth.resetPasswordForEmail(normalizedEmail, {
        redirectTo: getAuthRedirectUrl('/reset-password'),
      });

      if (error) {
        const message = getAuthErrorMessage(error, {
          fallback: RESET_FALLBACK_ERROR,
        });
        return { ok: false, error: message, code: error.code ?? null };
      }

      // Для несуществующего email Supabase также отвечает успешно:
      // интерфейс не должен раскрывать наличие аккаунта.
      return { ok: true, error: null, code: null };
    } catch {
      return { ok: false, error: AUTH_NETWORK_ERROR, code: null };
    }
  }, []);

  const updatePassword = useCallback(async (password) => {
    // Синхронная блокировка до первого await: второй клик/вызов не отправит
    // параллельный PUT /user. Снимается в finally при любом исходе.
    if (passwordUpdateInFlightRef.current) {
      return {
        ok: false,
        error: PASSWORD_UPDATE_IN_PROGRESS_ERROR,
        code: 'password_update_in_progress',
      };
    }

    passwordUpdateInFlightRef.current = true;

    try {
      // Не отправляем undefined/null/не-строку: updateUser без поля password
      // мог бы вернуть успех, не изменив пароль.
      if (!isValidPassword(password)) {
        return {
          ok: false,
          error: getAuthErrorMessage({ code: 'weak_password' }),
          code: 'weak_password',
        };
      }

      // Ранний локальный фильтр. Окончательная сверка с серверным
      // пользователем выполняется ниже.
      const initialMarker = readRecoverySession();
      if (!isRecoveryActive(initialMarker, userId)) {
        return { ok: false, error: RECOVERY_REQUIRED_ERROR, code: 'recovery_required' };
      }

      // getSession() не является серверной проверкой: пользователя
      // подтверждает только getUser().
      const { data: userData, error: userError } = await supabase.auth.getUser();

      if (userError || !userData?.user?.id) {
        const isNetworkError = userError?.name === 'AuthRetryableFetchError';
        return {
          ok: false,
          error: getAuthErrorMessage(userError, { fallback: SESSION_INVALID_ERROR }),
          code: isNetworkError ? null : (userError?.code ?? 'session_invalid'),
        };
      }

      const serverUserId = userData.user.id;

      // Повторное чтение непосредственно перед updateUser(): между этой
      // проверкой и вызовом нет await. Маркер должен принадлежать
      // пользователю, подтверждённому сервером.
      const marker = readRecoverySession();
      if (!isRecoveryActive(marker, serverUserId)) {
        return { ok: false, error: RECOVERY_REQUIRED_ERROR, code: 'recovery_required' };
      }

      const { data, error } = await supabase.auth.updateUser({ password });

      if (error) {
        // Ошибка не завершает recovery: маркер остаётся active до TTL,
        // выхода или смены пользователя.
        const code =
          error?.name === 'AuthSessionMissingError' ? 'session_invalid' : (error.code ?? null);

        return {
          ok: false,
          error: getAuthErrorMessage(error, { fallback: UPDATE_PASSWORD_FALLBACK_ERROR }),
          code,
        };
      }

      // Защита от смены пользователя во время запроса.
      if (data?.user?.id && data.user.id !== serverUserId) {
        return { ok: false, error: SESSION_CHANGED_ERROR, code: 'session_changed' };
      }

      // Только подтверждённый успех завершает recovery. Если маркер уже
      // истёк/отсутствует, completeRecoverySession() вернёт null — наружу
      // отдаём null, а не старый active-маркер. Сбой этой синхронизации
      // не отменяет уже состоявшуюся смену пароля.
      let completed = null;

      try {
        const current = readRecoverySession();

        if (current && current.userId === serverUserId) {
          completed = current.status === 'completed' ? current : completeRecoverySession();
        }

        if (
          completed &&
          (completed.userId !== serverUserId || completed.status !== 'completed')
        ) {
          completed = null;
        }
      } catch {
        completed = null;
      }

      setRecoverySessionState(completed);
      return { ok: true, error: null, code: null };
    } catch (error) {
      if (error?.name === 'AuthRetryableFetchError') {
        return { ok: false, error: AUTH_NETWORK_ERROR, code: null };
      }

      if (error?.name === 'AuthSessionMissingError') {
        return { ok: false, error: SESSION_INVALID_ERROR, code: 'session_invalid' };
      }

      // Не выдаём произвольное программное исключение за сетевую ошибку.
      return { ok: false, error: UPDATE_PASSWORD_FALLBACK_ERROR, code: null };
    } finally {
      passwordUpdateInFlightRef.current = false;
    }
  }, [userId]);

  const completePasswordRecovery = useCallback(() => {
    const marker = completeRecoverySession();
    if (marker) setRecoverySessionState(marker);
  }, []);

  const clearPasswordRecovery = useCallback(() => {
    clearRecoverySession();
    setRecoverySessionState(null);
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
      clearRecoverySession();
      setRecoverySessionState(null);
      setLoading(false);
    }
  }, []);

  const clearError = useCallback(() => setLoginError(''), []);

  const isAuthenticated = Boolean(session?.user);

  const value = useMemo(
    () => ({
      isAuthenticated,
      email,
      userId,
      login,
      register,
      resendConfirmation,
      requestPasswordReset,
      updatePassword,
      logout,
      loginError,
      loading,
      initializing,
      clearError,
      recoverySession,
      recoveryChecked,
      completePasswordRecovery,
      clearPasswordRecovery,
    }),
    [
      isAuthenticated,
      email,
      userId,
      login,
      register,
      resendConfirmation,
      requestPasswordReset,
      updatePassword,
      logout,
      loginError,
      loading,
      initializing,
      clearError,
      recoverySession,
      recoveryChecked,
      completePasswordRecovery,
      clearPasswordRecovery,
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
