import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { clearAuthRedirectErrorFromUrl, readAuthRedirectError } from '../lib/auth.js';

const INVALID_LINK_MESSAGE =
  'Ссылка подтверждения недействительна или уже использована. Запросите новое письмо.';

/**
 * Экран завершения подтверждения email.
 * Supabase обрабатывает токены из URL сам (detectSessionInUrl); страница
 * только ждёт восстановления сессии через AuthContext и показывает итог.
 */
export default function AuthCallbackPage() {
  const { initializing, isAuthenticated } = useAuth();
  const [urlError] = useState(() => readAuthRedirectError());

  // Ошибку читаем один раз при открытии, затем убираем из адреса, чтобы
  // повторный рендер или F5 не показывали её снова.
  useEffect(() => {
    if (urlError) clearAuthRedirectErrorFromUrl();
  }, [urlError]);

  if (initializing) {
    return (
      <main className="page page--narrow page--login">
        <h1>Подтверждение email</h1>
        <p className="login-hint">Проверяем ссылку…</p>
      </main>
    );
  }

  if (urlError) {
    return (
      <main className="page page--narrow page--login">
        <h1>Ссылка недействительна</h1>
        <div className="login-form">
          <p className="login-hint">{urlError.message || INVALID_LINK_MESSAGE}</p>
          <p className="login-hint">
            Возможно, ссылка уже использована или срок её действия истёк.
          </p>
          <div className="auth-actions">
            <Link className="button button--primary" to="/login">
              Войти
            </Link>
            <Link className="button button--secondary" to="/register">
              Зарегистрироваться
            </Link>
          </div>
        </div>
      </main>
    );
  }

  if (!isAuthenticated) {
    return (
      <main className="page page--narrow page--login">
        <h1>Ссылка недействительна</h1>
        <div className="login-form">
          <p className="login-hint">{INVALID_LINK_MESSAGE}</p>
          <p className="login-hint">
            Если вы уже подтверждали email, просто войдите в аккаунт.
          </p>
          <div className="auth-actions">
            <Link className="button button--primary" to="/login">
              Войти
            </Link>
            <Link className="button button--secondary" to="/register">
              Зарегистрироваться
            </Link>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="page page--narrow page--login">
      <h1>Email подтверждён</h1>
      <div className="login-form">
        <p className="login-hint login-hint--sent" role="status">
          Почта подтверждена. Аккаунт готов — можно перейти в дневник.
        </p>
        <div className="auth-actions">
          <Link className="button button--primary" to="/">
            Перейти в дневник
          </Link>
        </div>
      </div>
    </main>
  );
}
