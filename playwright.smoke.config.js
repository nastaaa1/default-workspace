import { defineConfig, devices } from '@playwright/test';

/**
 * Локальный smoke-тест опубликованного приложения на GitHub Pages.
 *
 * Тест намеренно не поднимает dev-сервер и не использует `webServer`:
 * проверяется именно production-сборка по публичному адресу.
 *
 * Файлы тестов называются `*.smoke.js`, чтобы их не подхватывал
 * `vitest run` (`pnpm test`) и они не попадали в GitHub Actions.
 */
export default defineConfig({
  testDir: './e2e',
  testMatch: /.*\.smoke\.js/,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 20_000 },
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    // Только origin: путь /default-workspace/ указывается в page.goto(),
    // иначе абсолютный путь "/" увёл бы тест на корень github.io.
    baseURL: 'https://nastaaa1.github.io',
    trace: 'off',
    video: 'off',
    screenshot: 'only-on-failure',
    locale: 'ru-RU',
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
