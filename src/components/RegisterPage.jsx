import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { MIN_PASSWORD_LENGTH, isValidEmail, isValidPassword } from '../lib/auth.js';

const RESEND_COOLDOWN_SECONDS = 60;
const REGISTER_FALLBACK_ERROR = 'Не удалось зарегистрироваться. Попробуйте ещё раз';
const RESEND_FALLBACK_ERROR = 'Не удалось отправить письмо. Попробуйте ещё раз';
const NEUTRAL_RESEND_SUCCESS =
  'Если аккаунт с таким email существует, письмо отправлено повторно.';

// Эти коды не должны раскрывать, зарегистрирован ли email.
// Даже если Supabase вернул их, показываем тот же экран «Проверьте почту».
const EXISTING_ACCOUNT_CODES = new Set(['user_already_exists', 'email_exists']);

// При повторной отправке ответ «пользователь не найден» тоже не должен
// отличаться от успешного: существование аккаунта не раскрываем.
const NEUTRAL_RESEND_CODES = new Set(['user_not_found', 'user_already_exists', 'email_exists']);

export default function RegisterPage() {
  const navigate = useNavigate();
  const { isAuthenticated, register, resendConfirmation } = useAuth();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);

  const [pendingEmail, setPendingEmail] = useState(null);
  const [resending, setResending] = useState(false);
  const resendingRef = useRef(false);
  const [resendError, setResendError] = useState('');
  const [resendSuccess, setResendSuccess] = useState('');
  const [cooldown, setCooldown] = useState(0);

  // Кулдаун повторной отправки: одно значение в секунду, не больше 60.
  useEffect(() => {
    if (cooldown <= 0) return undefined;

    const timer = setTimeout(() => {
      setCooldown((value) => Math.max(0, value - 1));
    }, 1000);

    return () => clearTimeout(timer);
  }, [cooldown]);

  // Уже авторизованного пользователя не держим на экране регистрации.
  // Во время отправки не перенаправляем: сессию мог создать сам register()
  // при выключенном подтверждении email — тогда переход делает handleSubmit.
  if (isAuthenticated && !submitting) {
    return <Navigate to="/" replace />;
  }

  function clearFieldError(name) {
    setFieldErrors((previous) => {
      if (!previous[name]) return previous;
      return { ...previous, [name]: '' };
    });

    if (formError) setFormError('');
  }

  function validate() {
    const errors = {};
    const trimmedEmail = email.trim();

    if (!trimmedEmail) {
      errors.email = 'Введите email';
    } else if (!isValidEmail(trimmedEmail)) {
      errors.email = 'Введите корректный email';
    }

    if (!password) {
      errors.password = 'Введите пароль';
    } else if (!isValidPassword(password)) {
      errors.password = `Пароль должен содержать не меньше ${MIN_PASSWORD_LENGTH} символов`;
    }

    if (!confirmPassword) {
      errors.confirmPassword = 'Повторите пароль';
    } else if (password !== confirmPassword) {
      errors.confirmPassword = 'Пароли не совпадают';
    }

    return errors;
  }

  function showPendingScreen(value) {
    setPendingEmail(value);
    // Письмо при регистрации уже отправлено, поэтому повторная отправка
    // становится доступна не сразу, а через 60 секунд.
    setCooldown(RESEND_COOLDOWN_SECONDS);
    setResendError('');
    setResendSuccess('');
  }

  async function handleSubmit(event) {
    event.preventDefault();

    // Синхронный замок до первого await: повторный клик/Enter не отправит
    // второй signUp.
    if (submittingRef.current) return;

    setFormError('');

    const errors = validate();
    setFieldErrors(errors);

    if (Object.keys(errors).length > 0) return;

    submittingRef.current = true;
    setSubmitting(true);

    try {
      const result = await register(email.trim(), password);

      if (!result?.ok) {
        if (EXISTING_ACCOUNT_CODES.has(result?.code)) {
          // Существование аккаунта не раскрываем: экран такой же, как после
          // обычной регистрации с подтверждением email.
          showPendingScreen(email.trim());
          return;
        }

        setFormError(result?.error || REGISTER_FALLBACK_ERROR);
        return;
      }

      if (result.needsEmailConfirmation) {
        showPendingScreen(email.trim());
        return;
      }

      // Подтверждение email выключено, сессия уже создана register().
      navigate('/', { replace: true });
    } catch {
      setFormError(REGISTER_FALLBACK_ERROR);
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  async function handleResend() {
    if (!pendingEmail || resendingRef.current || cooldown > 0) return;

    resendingRef.current = true;
    setResending(true);
    setResendError('');
    setResendSuccess('');

    try {
      const result = await resendConfirmation(pendingEmail);

      if (!result?.ok && !NEUTRAL_RESEND_CODES.has(result?.code)) {
        setResendError(result?.error || RESEND_FALLBACK_ERROR);
        return;
      }

      setCooldown(RESEND_COOLDOWN_SECONDS);
      setResendSuccess(NEUTRAL_RESEND_SUCCESS);
    } catch {
      setResendError(RESEND_FALLBACK_ERROR);
    } finally {
      resendingRef.current = false;
      setResending(false);
    }
  }

  if (pendingEmail) {
    const resendDisabled = resending || cooldown > 0;
    const resendLabel = resending
      ? 'Отправляю…'
      : cooldown > 0
        ? `Отправить повторно через ${cooldown} с`
        : 'Отправить письмо повторно';

    return (
      <main className="page page--narrow page--login">
        <h1>Проверьте почту</h1>

        <div className="login-form">
          <p className="login-hint">
            Если адрес указан верно и регистрация доступна, мы отправили письмо
            на <strong>{pendingEmail}</strong>. Перейдите по ссылке из письма,
            чтобы подтвердить email.
          </p>
          <p className="login-hint">
            Письма нет? Проверьте папку «Спам» и запросите отправку повторно.
          </p>

          {resendSuccess && (
            <p className="login-hint login-hint--sent" role="status">
              {resendSuccess}
            </p>
          )}

          {resendError && (
            <p className="field__error" role="alert">
              {resendError}
            </p>
          )}

          <div className="auth-actions">
            <button
              type="button"
              className="button button--secondary"
              onClick={handleResend}
              disabled={resendDisabled}
            >
              {resendLabel}
            </button>
            <button
              type="button"
              className="button button--secondary"
              onClick={() => {
                setPendingEmail(null);
                setCooldown(0);
                setResendError('');
                setResendSuccess('');
              }}
            >
              Указать другой email
            </button>
            <Link className="button button--primary" to="/login">
              Войти
            </Link>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="page page--narrow page--login">
      <h1>Регистрация</h1>

      <form className="login-form" onSubmit={handleSubmit} noValidate>
        <p className="login-hint">
          Создайте аккаунт, чтобы сохранять книги в дневнике.
        </p>

        <label className="field">
          <span className="field__label">Email</span>
          <input
            className="input"
            type="email"
            name="email"
            value={email}
            placeholder="you@example.com"
            autoComplete="email"
            autoFocus
            disabled={submitting}
            aria-invalid={Boolean(fieldErrors.email)}
            aria-describedby={fieldErrors.email ? 'register-email-error' : undefined}
            onChange={(event) => {
              setEmail(event.target.value);
              clearFieldError('email');
            }}
          />
          {fieldErrors.email && (
            <span className="field__error" id="register-email-error">
              {fieldErrors.email}
            </span>
          )}
        </label>

        <label className="field">
          <span className="field__label">Пароль</span>
          <input
            className="input"
            type="password"
            name="password"
            value={password}
            placeholder="••••••••"
            autoComplete="new-password"
            disabled={submitting}
            aria-invalid={Boolean(fieldErrors.password)}
            aria-describedby={
              fieldErrors.password ? 'register-password-error' : 'register-password-hint'
            }
            onChange={(event) => {
              setPassword(event.target.value);
              clearFieldError('password');
            }}
          />
          {fieldErrors.password ? (
            <span className="field__error" id="register-password-error">
              {fieldErrors.password}
            </span>
          ) : (
            <span className="field__hint" id="register-password-hint">
              Не меньше {MIN_PASSWORD_LENGTH} символов
            </span>
          )}
        </label>

        <label className="field">
          <span className="field__label">Повторите пароль</span>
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
              fieldErrors.confirmPassword ? 'register-confirm-error' : undefined
            }
            onChange={(event) => {
              setConfirmPassword(event.target.value);
              clearFieldError('confirmPassword');
            }}
          />
          {fieldErrors.confirmPassword && (
            <span className="field__error" id="register-confirm-error">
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
          {submitting ? 'Регистрируюсь…' : 'Зарегистрироваться'}
        </button>

        <p className="login-helpers">
          <span className="login-helpers__list">Уже есть аккаунт?</span>
          <Link to="/login">Войти</Link>
        </p>
      </form>
    </main>
  );
}
