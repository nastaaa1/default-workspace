import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { getCodeForEmail, isValidEmail } from '../lib/auth.js';
import { useAuth } from '../context/AuthContext.jsx';

export default function LoginPage() {
  const navigate = useNavigate();
  const { login, verify, loginError, setLoading } = useAuth();

  const [email, setEmail] = useState('');
  const [emailError, setEmailError] = useState('');
  const [code, setCode] = useState('');
  const [codeHint, setCodeHint] = useState('');
  const [showCode, setShowCode] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [showCodeForm, setShowCodeForm] = useState(false);
  const [loginSuccess, setLoginSuccess] = useState(false);

  // Переход на главную после успешного входа
  useEffect(() => {
    if (!loginSuccess) return;
    const t = setTimeout(() => {
      navigate('/', { replace: true });
    }, 1000);
    return () => clearTimeout(t);
  }, [loginSuccess, navigate]);

  function handleEmailSubmit(e) {
    e.preventDefault();
    setEmailError('');

    const trimmed = email.trim();
    if (!isValidEmail(trimmed)) {
      setEmailError('Введите корректный email');
      return;
    }

    setLoading(true);
    const hint = getCodeForEmail(trimmed);
    setCodeHint(hint);
    setCode('');
    setShowCode(true);

    setTimeout(() => {
      setLoading(false);
      setShowCodeForm(true);
    }, 500);
  }

  function handleCodeSubmit(e) {
    e.preventDefault();
    if (submitting) return;
    if (code.length !== 6) return;

    setSubmitting(true);
    setLoading(true);

    setTimeout(() => {
      const ok = verify(code, email.trim().toLowerCase());
      if (!ok) {
        setSubmitting(false);
        setLoading(false);
        return;
      }
      login(email.trim().toLowerCase());
      setLoginSuccess(true);
    }, 500);
  }

  function handleBack() {
    setShowCodeForm(false);
    setShowCode(false);
    setEmailError('');
    setCode('');
    setCodeHint('');
    setSubmitting(false);
  }

  return (
    <main className="page page--narrow page--login">
      <h1>Вход в Дневник читателя</h1>

      {/* Login success */}
      {loginSuccess && (
        <form className="login-form login-form--code">
          <p className="login-hint login-hint--confirmed">✓ Вход подтверждён</p>
        </form>
      )}

      {/* Email step */}
      {!loginSuccess && !showCodeForm && (
        <form className="login-form" onSubmit={handleEmailSubmit}>
          <p className="login-hint">Введите email — мы покажем код для входа.</p>
          <label className="field">
            <span className="field__label">Email</span>
            <input
              className="input"
              type="email"
              value={email}
              placeholder="user@example.com"
              autoFocus
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          {emailError && <p className="field__error">{emailError}</p>}
          <button type="submit" className="button button--primary">
            Ввести
          </button>
          <div className="login-helpers">
            <span className="login-helpers__label">Тестовые аккаунты:</span>
            <span className="login-helpers__list">user@example.com → 123456</span>
            <span className="login-helpers__separator">·</span>
            <span className="login-helpers__list">reader@example.com → 654321</span>
          </div>
        </form>
      )}

      {/* Code step */}
      {!loginSuccess && showCodeForm && (
        <form className="login-form login-form--code" onSubmit={handleCodeSubmit}>
          <p className="login-hint login-hint--sent">
            Код отправлен на <strong>{email}</strong>
          </p>

          <p className="code-label">Ваш код:</p>

          {showCode && (
            <div className="code-hint">
              <strong>{codeHint}</strong>
            </div>
          )}

          <label className="field">
            <span className="field__label">Введите 6-значный код</span>
            <input
              className="input input--code"
              type="text"
              value={code}
              maxLength={6}
              inputMode="numeric"
              placeholder="000000"
              autoFocus
              onChange={(e) => {
                const val = e.target.value.replace(/\D/g, '').slice(0, 6);
                setCode(val);
              }}
            />
          </label>

          {loginError && <p className="field__error">{loginError}</p>}

          <div className="code-actions">
            <button
              type="submit"
              className="button button--primary"
              disabled={code.length !== 6 || submitting}
            >
              {submitting ? 'Вхожу…' : 'Проверить'}
            </button>
            <button type="button" className="link-button" onClick={handleBack}>
              ← Изменить email
            </button>
          </div>

          <p className="code-disclaimer">
            Это mock-вход: код показывается прямо в интерфейсе.
            Не используйте для реальных данных.
          </p>
        </form>
      )}
    </main>
  );
}
