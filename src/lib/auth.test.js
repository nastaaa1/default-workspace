import { describe, expect, it } from 'vitest';
import {
  AUTH_NETWORK_ERROR,
  MIN_PASSWORD_LENGTH,
  SESSION_INVALID_ERROR,
  getAuthErrorMessage,
  isValidEmail,
  isValidPassword,
} from './auth.js';

describe('isValidEmail', () => {
  it('принимает корректный простой email', () => {
    expect(isValidEmail('reader@example.com')).toBe(true);
  });

  it('принимает корректный email с поддоменом', () => {
    expect(isValidEmail('reader@mail.example.com')).toBe(true);
  });

  it('отклоняет строку без @', () => {
    expect(isValidEmail('reader.example.com')).toBe(false);
  });

  it('отклоняет строку без точки после @', () => {
    expect(isValidEmail('reader@example')).toBe(false);
  });

  it('отклоняет пустую строку', () => {
    expect(isValidEmail('')).toBe(false);
  });

  it('отклоняет строку из пробелов', () => {
    expect(isValidEmail('   ')).toBe(false);
  });

  it('отклоняет null', () => {
    expect(isValidEmail(null)).toBe(false);
  });

  it('отклоняет undefined', () => {
    expect(isValidEmail(undefined)).toBe(false);
  });

  it('отклоняет число вместо строки', () => {
    expect(isValidEmail(42)).toBe(false);
  });
});

describe('isValidPassword', () => {
  it('отклоняет пароль из 7 символов', () => {
    expect(isValidPassword('1234567')).toBe(false);
  });

  it('принимает пароль из 8 символов', () => {
    expect(isValidPassword('12345678')).toBe(true);
  });

  it('принимает пароль из 9 символов', () => {
    expect(isValidPassword('123456789')).toBe(true);
  });

  it('принимает 8 пробелов (фактическое поведение: длина без trim)', () => {
    expect(isValidPassword('        ')).toBe(true);
  });

  it('отклоняет null', () => {
    expect(isValidPassword(null)).toBe(false);
  });

  it('отклоняет число вместо строки', () => {
    expect(isValidPassword(12345678)).toBe(false);
  });
});

describe('getAuthErrorMessage', () => {
  it('возвращает текст по умолчанию для invalid_credentials', () => {
    expect(getAuthErrorMessage({ code: 'invalid_credentials' })).toBe(
      'Неверный email или пароль',
    );
  });

  it('использует пользовательский override для invalid_credentials', () => {
    expect(
      getAuthErrorMessage(
        { code: 'invalid_credentials' },
        { invalidCredentialsFallback: 'Свой текст ошибки входа' },
      ),
    ).toBe('Свой текст ошибки входа');
  });

  it('обрабатывает email_not_confirmed', () => {
    expect(getAuthErrorMessage({ code: 'email_not_confirmed' })).toBe(
      'Email не подтверждён. Проверьте почту или отправьте письмо повторно',
    );
  });

  it('обрабатывает weak_password', () => {
    expect(getAuthErrorMessage({ code: 'weak_password' })).toBe(
      `Слишком простой пароль. Используйте не меньше ${MIN_PASSWORD_LENGTH} символов`,
    );
  });

  it('обрабатывает over_request_rate_limit', () => {
    expect(getAuthErrorMessage({ code: 'over_request_rate_limit' })).toBe(
      'Слишком много попыток. Попробуйте позже',
    );
  });

  it('обрабатывает over_email_send_rate_limit', () => {
    expect(getAuthErrorMessage({ code: 'over_email_send_rate_limit' })).toBe(
      'Слишком много попыток. Попробуйте позже',
    );
  });

  it('обрабатывает user_already_exists', () => {
    expect(getAuthErrorMessage({ code: 'user_already_exists' })).toBe(
      'Аккаунт с таким email уже существует. Войдите или восстановите пароль',
    );
  });

  it('обрабатывает email_exists', () => {
    expect(getAuthErrorMessage({ code: 'email_exists' })).toBe(
      'Аккаунт с таким email уже существует. Войдите или восстановите пароль',
    );
  });

  it('обрабатывает otp_expired', () => {
    expect(getAuthErrorMessage({ code: 'otp_expired' })).toBe(
      'Ссылка недействительна или истекла. Запросите новую',
    );
  });

  it('обрабатывает access_denied', () => {
    expect(getAuthErrorMessage({ code: 'access_denied' })).toBe(
      'Ссылка недействительна или уже использована. Запросите новую',
    );
  });

  it('распознаёт AuthRetryableFetchError по имени класса', () => {
    expect(getAuthErrorMessage({ name: 'AuthRetryableFetchError' })).toBe(
      AUTH_NETWORK_ERROR,
    );
  });

  it('распознаёт AuthSessionMissingError по имени класса', () => {
    expect(getAuthErrorMessage({ name: 'AuthSessionMissingError' })).toBe(
      SESSION_INVALID_ERROR,
    );
  });

  it('обрабатывает HTTP status 429', () => {
    expect(getAuthErrorMessage({ status: 429 })).toBe(
      'Слишком много попыток. Попробуйте позже',
    );
  });

  it('возвращает invalidCredentialsFallback для HTTP status 400', () => {
    expect(
      getAuthErrorMessage(
        { status: 400 },
        { invalidCredentialsFallback: 'Данные для входа неверны' },
      ),
    ).toBe('Данные для входа неверны');
  });

  it('возвращает fallback для неизвестной ошибки', () => {
    expect(
      getAuthErrorMessage(
        { code: 'unknown_error' },
        { fallback: 'Резервный текст ошибки' },
      ),
    ).toBe('Резервный текст ошибки');
  });
});
