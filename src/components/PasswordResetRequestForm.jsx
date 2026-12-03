import { useState } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import { isValidEmail } from '../lib/auth.js';

const NEUTRAL_SUCCESS = 'Если аккаунт с таким email существует, письмо отправлено.';
const REQUEST_FALLBACK_ERROR = 'Не удалось отправить письмо. Попробуйте ещё раз';

/**
 * Форма запроса письма для восстановления пароля.
 * Вся работа с Supabase остаётся в AuthContext.requestPasswordReset().
 */
export default function PasswordResetRequestForm({ initialEmail = '', autoFocus = false }) {
  const { requestPasswordReset } = useAuth();

  const [email, setEmail] = useState(initialEmail);
  const [emailError, setEmailError] = useState('');
  const [formError, setFormError] = useState('');
  const [success, setSuccess] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    if (submitting) return;

    setEmailError('');
    setFormError('');

    const trimmedEmail = email.trim();

    if (!isValidEmail(trimmedEmail)) {
      setEmailError('Введите корректный email');
      return;
    }

    setSubmitting(true);

    try {
      const result = await requestPasswordReset(trimmedEmail);

      if (!result?.ok) {
        setFormError(result?.error || REQUEST_FALLBACK_ERROR);
        return;
      }

      setSuccess(true);
    } catch {
      setFormError(REQUEST_FALLBACK_ERROR);
    } finally {
      setSubmitting(false);
    }
  }

  if (success) {
    return (
      <div className="login-form">
        <p className="login-hint login-hint--sent" role="status">
          {NEUTRAL_SUCCESS}
        </p>
        <button
          type="button"
          className="button button--secondary"
          onClick={() => setSuccess(false)}
        >
          Отправить ещё раз
        </button>
      </div>
    );
  }

  return (
    <form className="login-form" onSubmit={handleSubmit} noValidate>
      <p className="login-hint">
        Укажите email, и мы отправим ссылку для восстановления пароля.
      </p>

      <label className="field">
        <span className="field__label">Email</span>
        <input
          className="input"
          type="email"
          value={email}
          placeholder="you@example.com"
          autoComplete="email"
          autoFocus={autoFocus}
          disabled={submitting}
          onChange={(event) => {
            setEmail(event.target.value);
            if (emailError) setEmailError('');
            if (formError) setFormError('');
          }}
        />
      </label>

      {emailError && <p className="field__error">{emailError}</p>}
      {formError && (
        <p className="field__error" role="alert">
          {formError}
        </p>
      )}

      <button type="submit" className="button button--primary" disabled={submitting}>
        {submitting ? 'Отправляю…' : 'Отправить письмо'}
      </button>
    </form>
  );
}
