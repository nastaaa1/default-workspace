import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { isValidEmail } from '../lib/auth.js';
import { useAuth } from '../context/AuthContext.jsx';
import PasswordResetRequestForm from './PasswordResetRequestForm.jsx';

export default function LoginPage() {
  const navigate = useNavigate();
  const { isAuthenticated, login, loginError, clearError, loading } = useAuth();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [emailError, setEmailError] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [showResetForm, setShowResetForm] = useState(false);

  // Не показываем ошибку предыдущей попытки при новом открытии экрана.
  useEffect(() => {
    clearError();
  }, [clearError]);

  // Уже авторизованного пользователя не держим на экране входа.
  if (isAuthenticated) {
    return <Navigate to="/" replace />;
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (loading) return;

    setEmailError('');
    setPasswordError('');
    clearError();

    const trimmedEmail = email.trim();
    let valid = true;

    if (!isValidEmail(trimmedEmail)) {
      setEmailError('Введите корректный email');
      valid = false;
    }

    if (!password) {
      setPasswordError('Введите пароль');
      valid = false;
    }

    if (!valid) return;

    const result = await login(trimmedEmail, password);
    if (result.ok) {
      navigate('/', { replace: true });
    }
  }

  return (
    <main className="page page--narrow page--login">
      <h1>Вход в Дневник читателя</h1>

      {showResetForm ? (
        <>
          <PasswordResetRequestForm initialEmail={email} autoFocus />
          <p className="login-helpers">
            <button
              type="button"
              className="link-button"
              onClick={() => setShowResetForm(false)}
            >
              Вернуться ко входу
            </button>
          </p>
        </>
      ) : (
        <form className="login-form" onSubmit={handleSubmit}>
          <p className="login-hint">Войдите с помощью email и пароля.</p>

          <label className="field">
            <span className="field__label">Email</span>
            <input
              className="input"
              type="email"
              value={email}
              placeholder="you@example.com"
              autoComplete="email"
              autoFocus
              disabled={loading}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          {emailError && <p className="field__error">{emailError}</p>}

          <label className="field">
            <span className="field__label">Пароль</span>
            <input
              className="input"
              type="password"
              value={password}
              placeholder="••••••••"
              autoComplete="current-password"
              disabled={loading}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          {passwordError && <p className="field__error">{passwordError}</p>}

          {loginError && <p className="field__error">{loginError}</p>}

          <button type="submit" className="button button--primary" disabled={loading}>
            {loading ? 'Вхожу…' : 'Войти'}
          </button>

          <p className="login-helpers">
            <button
              type="button"
              className="link-button"
              onClick={() => {
                clearError();
                setShowResetForm(true);
              }}
            >
              Забыли пароль?
            </button>
          </p>

          <p className="login-helpers">
            <span className="login-helpers__list">Нет аккаунта?</span>
            <Link to="/register">Зарегистрироваться</Link>
          </p>
        </form>
      )}
    </main>
  );
}
