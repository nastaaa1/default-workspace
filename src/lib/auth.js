/**
 * Валидация email и пароля, redirect URL и тексты ошибок Supabase Auth.
 *
 * Здесь намеренно нет mock-данных: вход выполняется через Supabase Auth.
 * Тексты ошибок не содержат email, пароль и исходное сообщение Supabase,
 * чтобы секреты не попадали в интерфейс и консоль.
 */

/** Минимальная длина пароля. Должна совпадать с настройкой Supabase Dashboard. */
export const MIN_PASSWORD_LENGTH = 8;

/** Сетевая ошибка: запрос до Supabase не дошёл. */
export const AUTH_NETWORK_ERROR =
  'Не удалось связаться с сервером. Проверьте соединение и попробуйте ещё раз';

/** Recovery-режим не подтверждён, истёк или принадлежит другому пользователю. */
export const RECOVERY_REQUIRED_ERROR =
  'Ссылка для восстановления недействительна или истекла. Запросите новую';

/** Сессия отсутствует или сервер её больше не принимает. */
export const SESSION_INVALID_ERROR = 'Сессия истекла. Войдите заново';

/** Предыдущая смена пароля ещё выполняется. */
export const PASSWORD_UPDATE_IN_PROGRESS_ERROR =
  'Смена пароля уже выполняется. Дождитесь завершения';

/** Во время запроса сменился пользователь. */
export const SESSION_CHANGED_ERROR = 'Аккаунт изменился. Войдите заново';

const DEFAULT_AUTH_ERROR = 'Не удалось выполнить действие. Попробуйте ещё раз';

/**
 * Проверяет простой email: содержит «@» и хотя бы один символ до/после.
 */
export function isValidEmail(email) {
  return typeof email === 'string' && /^.+@.+\..+$/.test(email.trim());
}

/**
 * Проверяет минимальную длину пароля. Остальные требования (если включены
 * в Supabase Dashboard) проверяет сервер, ошибка weak_password переводится
 * в понятный текст.
 */
export function isValidPassword(password) {
  return typeof password === 'string' && password.length >= MIN_PASSWORD_LENGTH;
}

/**
 * Собирает абсолютный redirect URL от текущего origin.
 * Origin, а не захардкоженный адрес: локально это 127.0.0.1 или localhost,
 * в production — домен приложения. Оба локальных адреса должны быть
 * добавлены в Supabase → Authentication → URL Configuration.
 */
export function getAuthRedirectUrl(path) {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  // BASE_URL в production — /default-workspace/, в dev — /. Ссылки Supabase
  // должны вести внутрь подпапки GitHub Pages, а не в корень домена.
  const base = import.meta.env.BASE_URL || '/';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  const urlPath = `${normalizedBase}${normalizedPath.replace(/^\//, '')}`;

  if (typeof window === 'undefined' || !window.location?.origin) {
    return urlPath;
  }

  return `${window.location.origin}${urlPath}`;
}

/**
 * Переводит ошибку Supabase Auth в короткий текст для интерфейса.
 * Исходное сообщение ошибки не используется и не логируется.
 *
 * @param {unknown} error
 * @param {{ fallback?: string, invalidCredentialsFallback?: string }} [options]
 */
export function getAuthErrorMessage(error, options = {}) {
  const { fallback = DEFAULT_AUTH_ERROR, invalidCredentialsFallback = null } = options;
  const code = typeof error?.code === 'string' ? error.code : '';
  const status = typeof error?.status === 'number' ? error.status : null;

  switch (code) {
    case 'invalid_credentials':
      return invalidCredentialsFallback ?? 'Неверный email или пароль';
    case 'email_not_confirmed':
      return 'Email не подтверждён. Проверьте почту или отправьте письмо повторно';
    case 'over_request_rate_limit':
    case 'over_email_send_rate_limit':
      return 'Слишком много попыток. Попробуйте позже';
    case 'weak_password':
      return `Слишком простой пароль. Используйте не меньше ${MIN_PASSWORD_LENGTH} символов`;
    case 'user_already_exists':
    case 'email_exists':
      return 'Аккаунт с таким email уже существует. Войдите или восстановите пароль';
    case 'signup_disabled':
      return 'Регистрация временно недоступна';
    case 'email_address_invalid':
      return 'Введите корректный email';
    case 'otp_expired':
    case 'token_expired':
    case 'token_not_found':
      return 'Ссылка недействительна или истекла. Запросите новую';
    case 'access_denied':
      return 'Ссылка недействительна или уже использована. Запросите новую';
    case 'same_password':
      return 'Новый пароль совпадает со старым. Придумайте другой';
    case 'session_not_found':
    case 'refresh_token_not_found':
    case 'session_expired':
    case 'user_not_found':
    case 'bad_jwt':
    case 'invalid_jwt':
      return SESSION_INVALID_ERROR;
    case 'reauthentication_needed':
    case 'reauthentication_not_valid':
      return 'Требуется повторный вход. Войдите заново';
    case 'recovery_required':
      return RECOVERY_REQUIRED_ERROR;
    case 'session_invalid':
      return SESSION_INVALID_ERROR;
    case 'password_update_in_progress':
      return PASSWORD_UPDATE_IN_PROGRESS_ERROR;
    case 'session_changed':
      return SESSION_CHANGED_ERROR;
    case 'captcha_failed':
      return 'Не удалось пройти проверку. Попробуйте ещё раз';
    case 'email_provider_disabled':
      return 'Вход по email временно недоступен';
    default:
      break;
  }

  // У AuthSessionMissingError нет code — распознаём по имени класса.
  if (error?.name === 'AuthSessionMissingError') {
    return SESSION_INVALID_ERROR;
  }

  // Сетевая ошибка: запрос до Supabase не дошёл.
  if (error?.name === 'AuthRetryableFetchError') {
    return AUTH_NETWORK_ERROR;
  }

  if (status === 429) {
    return 'Слишком много попыток. Попробуйте позже';
  }

  // Для входа сохраняем прежнее поведение: неизвестный 400 — неверные данные.
  if (status === 400 && invalidCredentialsFallback) {
    return invalidCredentialsFallback;
  }

  return fallback;
}

function parseParams(value) {
  try {
    return new URLSearchParams(value);
  } catch {
    return new URLSearchParams();
  }
}

/**
 * Читает ошибку Supabase из hash/query после redirect по email-ссылке.
 * Возвращает `{ code, message }` или null. Ничего не логирует и не меняет URL.
 */
export function readAuthRedirectError() {
  if (typeof window === 'undefined') return null;

  const hash = parseParams(window.location.hash.replace(/^#/, ''));
  const search = new URLSearchParams(window.location.search);

  const code =
    hash.get('error_code') ||
    search.get('error_code') ||
    hash.get('error') ||
    search.get('error');

  if (!code) return null;

  return {
    code,
    message: getAuthErrorMessage({ code }),
  };
}

/**
 * Убирает auth-ошибки из URL, сохраняя остальные параметры и hash.
 * Вызывать в useEffect после чтения ошибки, чтобы не потерять её
 * при повторном рендере/StrictMode.
 */
export function clearAuthRedirectErrorFromUrl() {
  if (typeof window === 'undefined') return;

  const url = new URL(window.location.href);
  const hashParams = parseParams(url.hash.replace(/^#/, ''));
  const searchParams = new URLSearchParams(url.search);

  for (const key of ['error', 'error_code', 'error_description', 'error_uri']) {
    hashParams.delete(key);
    searchParams.delete(key);
  }

  const nextHash = hashParams.toString();
  url.search = searchParams.toString();
  url.hash = nextHash ? `#${nextHash}` : '';

  window.history.replaceState(window.history.state, '', url.toString());
}
