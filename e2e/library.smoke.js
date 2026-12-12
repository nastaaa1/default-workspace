import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { chmod, mkdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Smoke-тест опубликованного приложения.
 *
 * Проверяет только чтение: открывает публичный сайт и убеждается, что
 * аккаунт C авторизован, открывается библиотека и в ней есть книга.
 * Данные не создаются, не изменяются и не удаляются.
 *
 * Поддерживаются два режима авторизации:
 * - локально: сохранённая сессия `.auth/account-c.json` (готовится
 *   командой `pnpm auth:setup`);
 * - CI: вход по `SMOKE_TEST_EMAIL`/`SMOKE_TEST_PASSWORD` в чистом
 *   контексте без записи сессии.
 *
 * Файл сессии содержит токены и никогда не выводится и не прикрепляется
 * к отчётам. Логин, пароль и содержимое сессии не логируются.
 */
const SITE_ORIGIN = 'https://nastaaa1.github.io';
const SITE_URL = `${SITE_ORIGIN}/default-workspace/`;
const LIBRARY_URL = /\/default-workspace\/?$/;
const BOOK_TITLE = 'Playwright Smoke Test Book';

const PROJECT_ROOT = fileURLToPath(new URL('..', import.meta.url));
const AUTH_DIR = path.join(PROJECT_ROOT, '.auth');
const AUTH_FILE = path.join(AUTH_DIR, 'account-c.json');

const REAUTH_INSTRUCTION =
  'Выполните `pnpm auth:setup`, войдите в аккаунт C в открывшемся браузере ' +
  'и повторите запуск.';

// Два режима авторизации:
// - локально: сохранённая сессия .auth/account-c.json;
// - CI: вход по SMOKE_TEST_EMAIL и SMOKE_TEST_PASSWORD, без записи сессии.
const credentialEmail = process.env.SMOKE_TEST_EMAIL ?? '';
const credentialPassword = process.env.SMOKE_TEST_PASSWORD ?? '';
const hasCredentialEmail = credentialEmail.trim().length > 0;
const hasCredentialPassword = credentialPassword.length > 0;
const useCredentialLogin = hasCredentialEmail && hasCredentialPassword;
const hasPartialCredentials = hasCredentialEmail !== hasCredentialPassword;
const isCi = process.env.CI === 'true' || process.env.GITHUB_ACTIONS === 'true';

/**
 * Проверяет, что сохранённая сессия существует и имеет ожидаемый формат.
 * Содержимое файла не логируется. Вызывается до создания браузерного
 * контекста, чтобы Playwright не пытался читать несуществующий файл
 * и не показывал техническую ошибку ENOENT.
 */
function assertAuthStateReady() {
  if (!existsSync(AUTH_FILE)) {
    throw new Error(
      `Сохранённая сессия аккаунта C не найдена (.auth/account-c.json). ${REAUTH_INSTRUCTION}`,
    );
  }

  let state;

  try {
    state = JSON.parse(readFileSync(AUTH_FILE, 'utf8'));
  } catch {
    throw new Error(
      `Файл сессии пуст или повреждён. Удалите .auth/account-c.json. ${REAUTH_INSTRUCTION}`,
    );
  }

  if (!state || !Array.isArray(state.cookies) || !Array.isArray(state.origins)) {
    throw new Error(
      `Файл сессии имеет неверный формат. Удалите .auth/account-c.json. ${REAUTH_INSTRUCTION}`,
    );
  }
}

/**
 * Проверяет выбранный режим авторизации до создания браузерного контекста.
 * В CI файловая сессия не используется: нужны оба секрета.
 */
function assertAuthConfigReady() {
  if (hasPartialCredentials) {
    throw new Error(
      'Задана только одна из переменных SMOKE_TEST_EMAIL или SMOKE_TEST_PASSWORD. ' +
        'Задайте обе переменные или ни одной.',
    );
  }

  if (useCredentialLogin) {
    if (credentialEmail !== credentialEmail.trim()) {
      throw new Error('SMOKE_TEST_EMAIL содержит пробелы по краям. Проверьте значение переменной.');
    }
    return;
  }

  if (isCi) {
    throw new Error(
      'В CI не заданы SMOKE_TEST_EMAIL и SMOKE_TEST_PASSWORD. ' +
        'Файловая сессия .auth в CI не используется.',
    );
  }

  assertAuthStateReady();
}

test.beforeAll(() => {
  assertAuthConfigReady();
});

/**
 * Атомарно сохраняет storage state.
 *
 * Состояние пишется во временный файл в `.auth/` с правами 600, запись
 * проверяется по размеру и правам, и только затем итоговый файл
 * заменяется через rename() в той же директории. На macOS (APFS/HFS+)
 * rename(2) атомарно заменяет существующий файл, поэтому прежняя
 * рабочая сессия либо остаётся целиком, либо заменяется целиком.
 * При любой ошибке удаляется только временный файл.
 */
async function saveStorageStateAtomically(state) {
  await mkdir(AUTH_DIR, { recursive: true, mode: 0o700 });
  await chmod(AUTH_DIR, 0o700);

  const tempFile = path.join(AUTH_DIR, `.account-c-${randomUUID()}.tmp`);
  let tempMayExist = false;

  try {
    tempMayExist = true;
    await writeFile(tempFile, JSON.stringify(state), {
      encoding: 'utf8',
      mode: 0o600,
      flag: 'wx',
    });

    await chmod(tempFile, 0o600);

    const tempStats = await stat(tempFile);

    if (!tempStats.isFile() || tempStats.size === 0) {
      throw new Error('Временный файл сессии пуст');
    }

    if ((tempStats.mode & 0o777) !== 0o600) {
      throw new Error('Не удалось установить права 600 на временный файл');
    }

    // rename(2) в пределах одной файловой системы заменяет AUTH_FILE атомарно.
    await rename(tempFile, AUTH_FILE);
    tempMayExist = false;
  } finally {
    if (tempMayExist) {
      await rm(tempFile, { force: true }).catch(() => {});
    }
  }
}

test('опубликованное приложение: библиотека аккаунта C и книга', async ({ browser }) => {
  // Повторная проверка непосредственно перед newContext: Playwright
  // не должен получить путь к отсутствующему файлу или уйти в файловый
  // режим в CI.
  assertAuthConfigReady();

  // Контекст создаётся вручную, чтобы storageState читался только после
  // проверки. В credential-режиме контекст чистый, без сохранённой сессии.
  // Trace/video не включаются, сессия не попадает в артефакты.
  const contextOptions = {
    locale: 'ru-RU',
    viewport: { width: 1280, height: 900 },
  };

  if (!useCredentialLogin) {
    contextOptions.storageState = AUTH_FILE;
  }

  const context = await browser.newContext(contextOptions);
  const page = await context.newPage();
  let authenticated = false;

  try {
    await test.step('1. Открыть опубликованный сайт', async () => {
      const response = await page.goto(SITE_URL, { waitUntil: 'domcontentloaded' });

      expect(response?.status(), 'Ожидался HTTP 200 от опубликованного сайта').toBe(200);
      expect(new URL(page.url()).origin, 'Тест должен идти против GitHub Pages').toBe(SITE_ORIGIN);

      const libraryHeading = page.getByRole('heading', { level: 1, name: 'Мои книги' });
      const loginHeading = page.getByRole('heading', { name: 'Вход в Дневник читателя' });

      await expect(
        libraryHeading.or(loginHeading),
        'Приложение не показало ни библиотеку, ни экран входа',
      ).toBeVisible();

      const loginVisible = await loginHeading.isVisible();

      if (loginVisible && !useCredentialLogin) {
        throw new Error(
          `Сохранённая сессия аккаунта C недействительна или истекла. ${REAUTH_INSTRUCTION}`,
        );
      }

      if (!loginVisible) {
        await expect(page, 'Ожидалась библиотека без повторного входа').toHaveURL(LIBRARY_URL);
        await expect(libraryHeading).toBeVisible();
        authenticated = true;
      }
    });

    if (useCredentialLogin) {
      await test.step('2. Войти в аккаунт C по переменным окружения', async () => {
        const loginHeading = page.getByRole('heading', { name: 'Вход в Дневник читателя' });

        if (await loginHeading.isVisible()) {
          await page.locator('input[type="email"]').fill(credentialEmail);
          await page.locator('input[type="password"]').fill(credentialPassword);
          await page.getByRole('button', { name: 'Войти', exact: true }).click();
        }

        try {
          await expect(page, 'После входа ожидалась библиотека').toHaveURL(LIBRARY_URL);
          await expect(page.getByRole('heading', { level: 1, name: 'Мои книги' })).toBeVisible();
          authenticated = true;
        } catch (cause) {
          const formErrors = (await page.locator('.field__error').allTextContents())
            .map((text) => text.trim())
            .filter(Boolean);

          throw new Error(
            'Вход не выполнен' +
              (formErrors.length > 0
                ? `: ${formErrors.join(' | ')}`
                : ' (форма не показала ошибку)'),
            { cause },
          );
        }
      });
    }

    await test.step('3. Дождаться загрузки книг', async () => {
      await expect(page.getByText('Загружаем книги…'), 'Книги не загрузились вовремя').toHaveCount(0);
    });

    await test.step(`4. Проверить наличие книги «${BOOK_TITLE}»`, async () => {
      const card = page
        .locator('#library-results')
        .getByRole('heading', { level: 2, name: BOOK_TITLE, exact: true });

      try {
        await expect(card, `Книга «${BOOK_TITLE}» не отображается в библиотеке`).toBeVisible();
      } catch (cause) {
        const loadErrors = (await page.locator('[role="alert"]').allTextContents())
          .map((text) => text.trim())
          .filter(Boolean);
        const counter = (await page.locator('.page-head__counter').textContent())?.trim();

        throw new Error(
          `Книга «${BOOK_TITLE}» не найдена. Счётчик: ${counter || 'нет'}. ` +
            (loadErrors.length > 0
              ? `Ошибка списка: ${loadErrors.join(' | ')}`
              : 'Ошибка списка не показана.'),
          { cause },
        );
      }
    });
  } finally {
    // В файловом режиме пересохраняем обновлённые токены (Supabase ротирует
    // refresh token), только если пользователь остался авторизован и
    // библиотека доступна. В credential-режиме локальная сессия не трогается.
    // Гостевое состояние (экран входа) никогда не перезаписывает сессию.
    try {
      const onLibrary =
        page.url().startsWith(`${SITE_ORIGIN}/default-workspace/`) && !/\/login$/.test(page.url());
      const loginVisible = await page
        .getByRole('heading', { name: 'Вход в Дневник читателя' })
        .isVisible()
        .catch(() => false);

      if (!useCredentialLogin && authenticated && onLibrary && !loginVisible) {
        const state = await context.storageState();
        await saveStorageStateAtomically(state);
      }
    } catch {
      // Сбой пересохранения не должен менять результат теста.
    }

    await context.close();
  }
});
