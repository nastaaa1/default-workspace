import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import {
  MIN_PASSWORD_LENGTH,
  SESSION_INVALID_ERROR,
  clearAuthRedirectErrorFromUrl,
  getAuthErrorMessage,
  isValidPassword,
  readAuthRedirectError,
} from '../lib/auth.js';
import { isRecoveryActive } from '../lib/recovery-session.js';
import PasswordResetRequestForm from './PasswordResetRequestForm.jsx';

const INVALID_RECOVERY_MESSAGE = 'Ссылка для восстановления недействительна или истекла.';
const UPDATE_PASSWORD_FALLBACK_ERROR = 'Не удалось изменить пароль. Попробуйте ещё раз';

// Коды, которыми Supabase подтверждает, что сессии больше нет.
// Сетевые ошибки и rate limit сюда не входят: маркер при них не очищается.
const SESSION_ERROR_CODES = new Set([
  'session_invalid',
  'session_changed',
  'session_not_found',
  'refresh_token_not_found',
  'session_expired',
  'user_not_found',
  'bad_jwt',
  'invalid_jwt',
]);

export default function ResetPasswordPage() {
  const {
    isAuthenticated,
    email,
    userId,
    recoverySession,
    recoveryChecked,
    updatePassword,
    clearPasswordRecovery,
  } = useAuth();

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const mountedRef = useRef(true);
  const [localSuccess, setLocalSuccess] = useState(false);
  const [terminalError, setTerminalError] = useState(null);
  const [now, setNow] = useState(() => Date.now());
  const [urlError] = useState(() => readAuthRedirectError());

  useEffect(() => {
    mountedRef.current = true;

    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Ошибка из URL (например, otp_expired) читается один раз при открытии
  // страницы, после чего убирается из адреса. Источник истины о recovery —
  // по-прежнему маркер в AuthContext.
  useEffect(() => {
    if (!urlError) return;
    clearAuthRedirectErrorFromUrl();
  }, [urlError]);

  // AuthContext не пересчитывает истечение маркера сам. Локальный таймер
  // перерисовывает страницу в момент expiresAt, чтобы форма исчезла сразу.
  useEffect(() => {
    if (!recoverySession || localSuccess) return;

    const delay = recoverySession.expiresAt - Date.now();

    if (delay <= 0) {
      setNow(Date.now());
      return;
    }

    const timer = setTimeout(() => setNow(Date.now()), delay + 50);
    return () => clearTimeout(timer);
  }, [recoverySession, localSuccess]);

  // Таймеры в фоновой вкладке могут быть приостановлены браузером.
  // При возвращении пересчитываем время, чтобы не показывать форму по
  // уже истёкшему маркеру.
  useEffect(() => {
    function handleVisibilityChange() {
      if (document.visibilityState === 'visible') {
        setNow(Date.now());
      }
    }

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, []);

  const markerAlive = Boolean(recoverySession && recoverySession.expiresAt > now);

  const activeRecovery = Boolean(
    isAuthenticated &&
      userId &&
      recoverySession?.status === 'active' &&
      isRecoveryActive(recoverySession, userId),
  );

  const completedRecovery = Boolean(
    localSuccess || (recoverySession?.status === 'completed' && markerAlive),
  );

  const unavailableMessage = useMemo(() => {
    if (terminalError) return terminalError.message;
    if (urlError?.message) return urlError.message;
    return INVALID_RECOVERY_MESSAGE;
  }, [terminalError, urlError]);

  const isSessionError = terminalError?.kind === 'session';
  const view = completedRecovery
    ? 'success'
    : terminalError
      ? 'unavailable'
      : !recoveryChecked
        ? 'checking'
        : activeRecovery
          ? 'form'
          : 'unavailable';

  function clearFieldError(name) {
    setFieldErrors((previous) => {
      if (!previous[name]) return previous;
      return { ...previous, [name]: '' };
    });

    if (formError) setFormError('');
  }

  function validate() {
    const errors = {};

    if (!password) {
      errors.password = 'Введите новый пароль';
    } else if (!isValidPassword(password)) {
      errors.password = getAuthErrorMessage({ code: 'weak_password' });
    }

    if (!confirmPassword) {
      errors.confirmPassword = 'Повторите новый пароль';
    } else if (password !== confirmPassword) {
      errors.confirmPassword = 'Пароли не совпадают';
    }

    return errors;
  }

  async function handleSubmit(event) {
    event.preventDefault();

    // Синхронный замок до первого await: второй клик/Enter не отправит
    // параллельный запрос. updatePassword() дополнительно защищён своим lock.
    if (submittingRef.current || localSuccess || terminalError) return;

    setFormError('');

    const errors = validate();
    setFieldErrors(errors);

    if (Object.keys(errors).length > 0) return;

    if (!isAuthenticated || !isRecoveryActive(recoverySession, userId)) {
      clearPasswordRecovery();
      setTerminalError({ kind: 'recovery', message: INVALID_RECOVERY_MESSAGE });
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);

    try {
      const result = await updatePassword(password);

      if (!mountedRef.current) return;

      if (result?.ok) {
        // Локальный успех важнее маркера: updatePassword() может сменить
        // пароль, но не суметь записать completed-маркер.
        setLocalSuccess(true);
        setPassword('');
        setConfirmPassword('');
        setFieldErrors({});
        setFormError('');
        return;
      }

      if (result?.code === 'recovery_required') {
        // Маркер уже истёк или недействителен — это подтверждённый отказ.
        clearPasswordRecovery();
        setTerminalError({ kind: 'recovery', message: INVALID_RECOVERY_MESSAGE });
        return;
      }

      if (SESSION_ERROR_CODES.has(result?.code)) {
        // Только подтверждённо недействительная/истёкшая сессия или смена
        // пользователя очищает маркер. Сеть, rate limit и weak_password
        // оставляют recovery-режим активным для повторной попытки.
        clearPasswordRecovery();
        setTerminalError({
          kind: 'session',
          message: result.error || SESSION_INVALID_ERROR,
        });
        return;
      }

      // Сеть, слабый/совпадающий пароль, rate limit: форма остаётся,
      // повторная попытка возможна, пока recovery-маркер активен.
      setFormError(result?.error || UPDATE_PASSWORD_FALLBACK_ERROR);
    } catch {
      if (mountedRef.current) {
        setFormError(UPDATE_PASSWORD_FALLBACK_ERROR);
      }
    } finally {
      submittingRef.current = false;

      if (mountedRef.current) {
        setSubmitting(false);
      }
    }
  }

  if (view === 'checking') {
    return (
      <main className="page page--narrow page--login">
        <h1>Восстановление пароля</h1>
        <p className="login-hint">Проверяем ссылку…</p>
      </main>
    );
  }

  if (view === 'success') {
    return (
      <main className="page page--narrow page--login">
        <h1>Пароль изменён</h1>
        <div className="login-form">
          <p className="login-hint">
            Новый пароль сохранён. Используйте его при следующем входе.
          </p>
          <div className="auth-actions">
            <Link className="button button--primary" to={isAuthenticated ? '/' : '/login'}>
              {isAuthenticated ? 'Перейти в дневник' : 'Войти'}
            </Link>
          </div>
        </div>
      </main>
    );
  }

  if (view === 'unavailable') {
    return (
      <main className="page page--narrow page--login">
        <h1>{isSessionError ? 'Сессия истекла' : 'Ссылка недействительна'}</h1>
        <div className="login-form">
          <p className="login-hint">{unavailableMessage}</p>
        </div>
        <PasswordResetRequestForm initialEmail={email ?? ''} />
        <div className="auth-actions">
          <Link className="button button--secondary" to="/login">
            Вернуться ко входу
          </Link>
        </div>
      </main>
    );
  }

  return (
    <main className="page page--narrow page--login">
      <h1>Новый пароль</h1>

      <form className="login-form" onSubmit={handleSubmit} noValidate>
        <p className="login-hint">Придумайте новый пароль для входа в дневник.</p>

        {urlError && (
          <p className="auth-warning" role="status">
            Ссылка уже использована или устарела. Можно продолжить в этой вкладке.
          </p>
        )}

        <label className="field">
          <span className="field__label">Новый пароль</span>
          <input
            className="input"
            type="password"
            name="new-password"
            value={password}
            placeholder="••••••••"
            autoComplete="new-password"
            autoFocus
            disabled={submitting}
            aria-invalid={Boolean(fieldErrors.password)}
            aria-describedby={fieldErrors.password ? 'reset-password-error' : 'reset-password-hint'}
            onChange={(event) => {
              setPassword(event.target.value);
              clearFieldError('password');
            }}
          />
          {fieldErrors.password ? (
            <span className="field__error" id="reset-password-error">
              {fieldErrors.password}
            </span>
          ) : (
            <span className="field__hint" id="reset-password-hint">
              Не меньше {MIN_PASSWORD_LENGTH} символов
            </span>
          )}
        </label>

        <label className="field">
          <span className="field__label">Повторите новый пароль</span>
          <input
            className="input"
            type="password"
            name="confirm-password"
            value={confirmPassword}
            placeholder="••••••••"
            autoComplete="new-password"
            disabled={submitting}
            aria-invalid={Boolean(fieldErrors.confirmPassword)}
            aria-describedby={
              fieldErrors.confirmPassword ? 'reset-password-confirm-error' : undefined
            }
            onChange={(event) => {
              setConfirmPassword(event.target.value);
              clearFieldError('confirmPassword');
            }}
          />
          {fieldErrors.confirmPassword && (
            <span className="field__error" id="reset-password-confirm-error">
              {fieldErrors.confirmPassword}
            </span>
          )}
        </label>

        {formError && (
          <p className="field__error" role="alert">
            {formError}
          </p>
        )}

        <button type="submit" className="button button--primary" disabled={submitting}>
          {submitting ? 'Сохраняю…' : 'Сохранить пароль'}
        </button>
      </form>
    </main>
  );
}
