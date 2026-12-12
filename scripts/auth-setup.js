import { chromium } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { chmod, mkdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Интерактивная подготовка сессии аккаунта C.
 *
 * Открывает Chromium в видимом режиме на публичном сайте. Пользователь
 * вводит email и пароль прямо в браузере: скрипт не запрашивает их
 * в терминале и не принимает через аргументы командной строки.
 *
 * Storage state сохраняется только после того, как подтверждены вход,
 * открытие библиотеки и наличие книги. Содержимое сессии не выводится.
 */
const SITE_URL = 'https://nastaaa1.github.io/default-workspace/';
const BOOK_TITLE = 'Playwright Smoke Test Book';

const PROJECT_ROOT = fileURLToPath(new URL('..', import.meta.url));
const AUTH_DIR = path.join(PROJECT_ROOT, '.auth');
const AUTH_FILE = path.join(AUTH_DIR, 'account-c.json');

const LOGIN_TIMEOUT_MS = 5 * 60_000;
const BOOK_TIMEOUT_MS = 20_000;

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

async function main() {
  let browser;

  try {
    browser = await chromium.launch({ headless: false });
    const context = await browser.newContext({ locale: 'ru-RU' });
    const page = await context.newPage();

    await page.goto(SITE_URL, { waitUntil: 'domcontentloaded' });

    console.log('Открыт публичный сайт. Войдите в аккаунт C в окне браузера.');
    console.log('Логин и пароль вводятся только в браузере и никуда не передаются.');
    console.log('Ожидание входа: до 5 минут.');

    const libraryHeading = page.getByRole('heading', { level: 1, name: 'Мои книги' });

    try {
      await libraryHeading.waitFor({ state: 'visible', timeout: LOGIN_TIMEOUT_MS });
    } catch {
      console.error('Вход не подтверждён: библиотека не открылась. Сессия не сохранена.');
      process.exitCode = 1;
      return;
    }

    const book = page
      .locator('#library-results')
      .getByRole('heading', { level: 2, name: BOOK_TITLE, exact: true });

    try {
      await book.waitFor({ state: 'visible', timeout: BOOK_TIMEOUT_MS });
    } catch {
      const counter = (
        await page
          .locator('.page-head__counter')
          .textContent()
          .catch(() => null)
      )?.trim();

      console.error(
        `Книга «${BOOK_TITLE}» не найдена.` +
          (counter ? ` Счётчик библиотеки: ${counter}.` : '') +
          ' Сессия не сохранена. Проверьте, что выполнен вход именно в аккаунт C ' +
          'и книга есть в его библиотеке.',
      );
      process.exitCode = 1;
      return;
    }

    const state = await context.storageState();

    try {
      await saveStorageStateAtomically(state);
    } catch {
      console.error('Не удалось сохранить сессию. Прежняя сессия (если была) не изменена.');
      process.exitCode = 1;
      return;
    }

    console.log('Вход подтверждён, библиотека открыта, книга найдена.');
    console.log('Сессия сохранена в .auth/account-c.json (содержимое не выводится).');
    console.log('Запустите smoke-тест: pnpm smoke:published');
  } catch {
    console.error(
      'Не удалось подготовить сессию: окно браузера закрыто до завершения входа ' +
        'или произошла ошибка. Сессия не сохранена.',
    );
    process.exitCode = 1;
  } finally {
    if (browser) {
      await browser.close().catch(() => {});
    }
  }
}

await main();
