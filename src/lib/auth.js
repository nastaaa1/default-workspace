/**
 * Валидация email и тексты ошибок Supabase Auth.
 *
 * Здесь намеренно нет mock-данных: вход выполняется через Supabase Auth.
 * Тексты ошибок не содержат email, пароль и исходное сообщение Supabase,
 * чтобы секреты не попадали в интерфейс и консоль.
 */

/**
 * Проверяет простой email: содержит «@» и хотя бы один символ до/после.
 */
export function isValidEmail(email) {
  return typeof email === 'string' && /^.+@.+\..+$/.test(email.trim());
}

/**
 * Переводит ошибку Supabase Auth в короткий текст для интерфейса.
 * Исходное сообщение ошибки не используется и не логируется.
 */
export function getAuthErrorMessage(error) {
  const code = typeof error?.code === 'string' ? error.code : '';
  const status = typeof error?.status === 'number' ? error.status : null;

  switch (code) {
    case 'invalid_credentials':
      return 'Неверный email или пароль';
    case 'email_not_confirmed':
      return 'Email не подтверждён. Обратитесь к администратору';
    case 'over_request_rate_limit':
    case 'over_email_send_rate_limit':
      return 'Слишком много попыток. Попробуйте позже';
    case 'weak_password':
      return 'Слишком простой пароль';
    default:
      break;
  }

  // Сетевая ошибка: запрос до Supabase не дошёл.
  if (error?.name === 'AuthRetryableFetchError') {
    return 'Не удалось связаться с сервером. Проверьте соединение и попробуйте ещё раз';
  }

  if (status === 429) {
    return 'Слишком много попыток. Попробуйте позже';
  }

  if (status === 400) {
    return 'Неверный email или пароль';
  }

  return 'Не удалось войти. Попробуйте ещё раз';
}
