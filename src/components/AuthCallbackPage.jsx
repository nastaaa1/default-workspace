import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { clearAuthRedirectErrorFromUrl, readAuthRedirectError } from '../lib/auth.js';

const INVALID_LINK_MESSAGE =
  'Ссылка подтверждения недействительна или уже использована. Запросите новое письмо.';

/**
 * Читает одноразовый payload подтверждения email из адреса.
 *
 * Клиент Supabase Auth работает в implicit-режиме (flowType по умолчанию),
 * поэтому переход по письму Supabase приводит на `/auth/callback` с
 * `#access_token=…&type=signup`. Сам по себе активный сеанс (например, после
 * обычного входа) такого payload не содержит, поэтому его наличие — признак
 * именно перехода по ссылке подтверждения.
 *
 * @returns {{ type: string, accessToken: string } | null}
 */
function readSignupConfirmationPayload() {
  if (typeof window === 'undefined') return null;

  try {
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const search = new URLSearchParams(window.location.search);

    // Ошибка в адресе означает, что подтверждение не состоялось.
    if (
      hash.get('error') ||
      hash.get('error_code') ||
      search.get('error') ||
      search.get('error_code')
    ) {
      return null;
    }

    const type = hash.get('type') || search.get('type');
    const accessToken = hash.get('access_token') || search.get('access_token');

    if (type !== 'signup' || !accessToken) return null;

    return { type, accessToken };
  } catch {
    return null;
  }
}

/**
 * Запоминаем payload на этапе загрузки модуля — до того, как клиент Supabase
 * обработает токены и очистит адрес. При успешном обмене Supabase удаляет
 * hash, поэтому в момент рендера ни исходного payload, ни сессии «из воздуха»
 * уже нет.
 *
 * Такой захват нужен только для того, чтобы отличить подтверждение email от
 * обычной активной сессии; авторизацию по-прежнему выполняет AuthContext.
 */
const initialSignupPayload = readSignupConfirmationPayload();

/**
 * Экран завершения подтверждения email.
 * Supabase обрабатывает токены из URL сам (detectSessionInUrl); страница
 * только ждёт восстановления сессии через AuthContext и показывает итог.
 * Успех подтверждения показывается лишь тогда, когда в адресе действительно
 * был signup-payload и Supabase его использовал (hash очищен).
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

  // Обычная активная сессия (или заход без ссылки подтверждения) — это ещё
  // не подтверждение email. Не выдаём её за успех.
  if (!initialSignupPayload) {
    return (
      <main className="page page--narrow page--login">
        <h1>Подтверждение email</h1>
        <div className="login-form">
          <p className="login-hint">
            По этой ссылке не удалось найти подтверждение email.
          </p>
          <p className="login-hint">
            Если вы уже подтвердили почту, войдите в аккаунт. Если нет — откройте
            ссылку из письма ещё раз или зарегистрируйтесь.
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

  // Payload был, но Supabase его не использовал (например, токен не принят):
  // адрес не очищен или сессия не появилась. Успех не показываем.
  const confirmationConsumed = readSignupConfirmationPayload() === null;

  if (!confirmationConsumed || !isAuthenticated) {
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
