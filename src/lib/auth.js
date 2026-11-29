/**
 * Mock-данные для входа по коду на почту.
 *
 * ВАЖНО: Это UI-прототип, а не реальная система авторизации.
 * Код показывается прямо в интерфейсе, данные не шифруются.
 * НЕ используйте как защиту данных.
 */

/**
 * Карта email → код.
 */
export const MOCK_CODES = /** @type {const} */ ({
  'user@example.com': '123456',
  'reader@example.com': '654321',
});

/**
 * Время жизни кода в мс (5 минут).
 */
export const CODE_TTL_MS = 5 * 60 * 1000;

/**
 * Имя ключа в sessionStorage для токена авторизации.
 */
export const AUTH_TOKEN_KEY = 'authToken';

/**
 * Проверяет простой email: содержит «@» и хотя бы один символ до/после.
 */
export function isValidEmail(email) {
  return typeof email === 'string' && /^.+@.+\..+$/.test(email.trim());
}

/**
 * Возвращает код для mock-email. Для любого другого — возвращает '000000'.
 */
export function getCodeForEmail(email) {
  return MOCK_CODES[email.toLowerCase()] ?? '000000';
}

/**
 * Проверяет, совпадает ли введённый код с mock-кодом для email.
 */
export function verifyCode(email, code) {
  const expected = getCodeForEmail(email);
  return String(code).trim() === expected;
}
