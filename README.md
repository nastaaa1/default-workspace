# Дневник читателя / Reader Diary

SPA для личного дневника чтения: поиск книг в Open Library, личная библиотека,
статусы, оценки, заметки и кастомные обложки. Авторизация и книги — Supabase,
обложки — IndexedDB браузера.

**Публичная версия:** https://nastaaa1.github.io/default-workspace/ (GitHub Pages).

![Список книг](screenshots/design/list-desktop.png)

## Возможности

- Регистрация и вход по email и паролю через Supabase Auth.
- Подтверждение email и повторная отправка письма.
- Восстановление пароля по ссылке.
- Поиск книг через Open Library.
- Добавление книги из результатов поиска.
- Редактирование карточки: статус, оценка 0–5, заметки.
- Удаление книги с подтверждением.
- Кастомная обложка: файл сохраняется в IndexedDB браузера.
- Список книг сеткой, фильтр по статусу и счётчик.
- Поиск по своей библиотеке по названию и автору.
- Изоляция данных через RLS: каждый пользователь видит только свои книги.

## Стек

| Компонент | Технология |
|---|---|
| Фреймворк | React 19, Vite 7 |
| Роутинг | react-router-dom 7 |
| Стили | Обычный CSS, тёмная тема, без UI-библиотек |
| Авторизация | Supabase Auth: email + пароль |
| Хранилище книг | Supabase PostgreSQL, `public.books`, RLS |
| Кастомные обложки | IndexedDB браузера |
| Внешний поиск | Open Library API |
| Тесты | Vitest (unit), Playwright (публичный smoke) |
| Публикация | GitHub Pages, GitHub Actions |
| Менеджер пакетов | pnpm |

## Требования

- Node.js 24+
- pnpm 12.21.0
- Проект Supabase
- Доступ к `openlibrary.org`
- Современный браузер; кастомные обложки используют IndexedDB

## Установка и запуск

```bash
git clone https://github.com/nastaaa1/default-workspace.git
cd default-workspace
pnpm install
cp .env.example .env.local
# заполнить VITE_SUPABASE_URL и VITE_SUPABASE_PUBLISHABLE_KEY
pnpm dev
```

После запуска приложение доступно по адресу `http://localhost:5173/`.

`pnpm dev` использует порт 5173 и `strictPort`: если порт занят, запуск завершится
ошибкой. В `vite.config.js` включён `host: true`, поэтому dev-сервер также доступен
по локальной сети. Не выставляйте его в публичную сеть.

### Настройка Supabase

1. Создайте проект Supabase.
2. Откройте Supabase → SQL Editor и выполните `supabase/schema.sql`.
   Приложение не применяет SQL автоматически.
3. Настройте Authentication:
   - Providers → Email: провайдер включён.
   - Confirm email: включён для сценария «Проверьте почту».
   - URL Configuration: Site URL и Redirect URLs должны включать
     `http://localhost:5173/**`, `http://127.0.0.1:5173/**` и
     `https://nastaaa1.github.io/default-workspace/**`.
     Точный список проверяйте в Supabase Dashboard: он не хранится в репозитории.
   - Emails → Confirm signup: шаблон содержит `{{ .ConfirmationURL }}`,
     ссылка ведёт на `/auth/callback`.
   - Settings: минимальная длина пароля — 8.
   - Settings: включите Email enumeration protection.
   - Rate Limits: проверьте лимиты писем; для production настройте собственный SMTP.

Без переменных окружения клиент Supabase не создастся, приложение не сможет
войти и загрузить книги.

## Публикация и CI

Публичная версия собирается Vite и публикуется на GitHub Pages по адресу
https://nastaaa1.github.io/default-workspace/. Production-сборка использует
`base: '/default-workspace/'`; для прямых переходов на вложенные маршруты
`vite.config.js` создаёт `404.html` как SPA-fallback.

Workflow [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) при push
в `main` выполняет три job:

1. `test-and-build` — `pnpm test`, проверка публичных Supabase-переменных и
   `pnpm build`;
2. `deploy` — публикация artifact на GitHub Pages;
3. `smoke` — Playwright-проверка опубликованного сайта без изменения данных
   библиотеки.

Deploy и smoke запускаются только для push в `main`, smoke — только после
успешного deploy. Последний известный run `49020913708` завершился успешно во
всех трёх job. Публичные `VITE_SUPABASE_URL` и `VITE_SUPABASE_PUBLISHABLE_KEY`
передаются через GitHub Variables; логин и пароль smoke-аккаунта — только через
GitHub Secrets и не выводятся в лог.

## Переменные окружения

Основной блок `.env.example` содержит обязательные публичные параметры:

| Переменная | Обязательна | Назначение |
|---|---|---|
| `VITE_SUPABASE_URL` | Да | URL проекта Supabase |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Да | Публичный publishable-ключ |

Значения `VITE_*` попадают в клиентский бандл. `service_role` и другие секретные
ключи в `VITE_*` не добавлять: безопасность данных обеспечивается RLS.

`.env.local` содержит локальные значения и игнорируется Git. Приложение использует
именно `.env.local`.

Docker Compose использует `.env`. Если вы хотите запускать `docker-compose.yml`,
перенесите необходимые переменные из необязательного блока `.env.example` в `.env`
и раскомментируйте их. Docker, PostgreSQL и Redis не требуются для запуска самого
приложения.

## Команды

| Команда | Назначение |
|---|---|
| `pnpm dev` | Vite dev-сервер на `http://localhost:5173/` |
| `pnpm build` | Production-сборка в `dist/` |
| `pnpm preview` | Preview собранного приложения |
| `pnpm test` | Unit-тесты Vitest |
| `pnpm smoke:published` | Playwright smoke-тест опубликованного сайта |
| `pnpm smoke:published:report` | Открыть HTML-отчёт последнего smoke-теста |
| `pnpm auth:setup` | Локально подготовить сессию smoke-аккаунта |

## Тестирование

- **Unit-тесты.** `pnpm test` (Vitest) — 30 сценариев в `src/lib/auth.test.js`:
  валидация email и пароля, тексты ошибок Supabase Auth. Покрыт только
  `src/lib/auth.js`; остальные модули и сценарии проверяются вручную.
- **Playwright smoke.** `pnpm smoke:published` проверяет production-сборку по
  публичному адресу: открывает сайт, авторизует тестовый аккаунт, ждёт загрузку
  библиотеки и наличие тестовой книги. Тест не создаёт, не изменяет и не
  удаляет данные библиотеки. Локально использует сессию `.auth/account-c.json`
  (файл с токенами, в Git не попадает); в CI — `SMOKE_TEST_EMAIL` и
  `SMOKE_TEST_PASSWORD`. Содержимое сессии и пароли не выводятся.
- **GitHub Actions.** Workflow выполняет unit-тесты, сборку, deploy и smoke.
  Smoke прошёл локально и в CI; последний известный run `49020913708` успешен
  во всех трёх job. Полного автоматического покрытия нет: RLS, регистрация,
  подтверждение email, восстановление пароля и CRUD дополнительно проверяются
  вручную.

## Структура проекта

```text
src/
  App.jsx
  main.jsx
  styles.css
  pages/
    ListPage.jsx
    SearchPage.jsx
    BookPage.jsx
  components/
    AuthCallbackPage.jsx
    BookCard.jsx
    BookCover.jsx
    LoginPage.jsx
    PasswordResetRequestForm.jsx
    RatingStars.jsx
    RegisterPage.jsx
    ResetPasswordPage.jsx
    StatusFilter.jsx
  context/
    AuthContext.jsx
    BooksContext.jsx
  lib/
    auth.js
    books-api.js
    cover-store.js
    openlibrary.js
    recovery-session.js
    recovery-signal.js
    storage.js (legacy)
    supabase.js
supabase/
  schema.sql
e2e/
  library.smoke.js
scripts/
  auth-setup.js
.github/
  workflows/deploy.yml
playwright.smoke.config.js
```

## Безопасность

- Доступ к `public.books` ограничен RLS: четыре политики SELECT/INSERT/UPDATE/
  DELETE проверяют `auth.uid() = user_id`; у `anon` нет SELECT, у
  `authenticated` есть CRUD.
- `user_id` — `uuid not null default auth.uid()`; клиент его не передаёт.
- Вручную проверено: аккаунт B не видит книги A, гость не видит личные книги,
  собственные книги можно создавать, редактировать и удалять.
- В проверенной production-сборке обнаружены только публичный Supabase URL и
  publishable-ключ; секретных ключей не обнаружено. Секреты smoke-аккаунта
  хранятся в GitHub Secrets и не выводятся в логи.
- Восстановление пароля проверено: новый пароль принимается, старый
  отклоняется. Ручная проверка не выявила различий в ответах для существующего
  и несуществующего email; настройка серверной защиты от перечисления аккаунтов
  не проверена. После сброса пароля другая активная сессия осталась активной;
  причина отдельно не исследовалась.
- Прямые API-проверки доступа к чужим записям не проводились; изоляция
  подтверждена ручными проверками через приложение.

Подробные результаты, разделение «подтверждено / ручная проверка / не
проверено» и оставшиеся вопросы — в
[ARCHITECTURE.md](ARCHITECTURE.md#58-результаты-проверки-безопасности).

## Ограничения текущей версии

- Книги хранятся только в Supabase; без сети список не загрузится.
- Нет Realtime: изменения в другой вкладке или на другом устройстве не приходят
  автоматически.
- Кастомные обложки хранятся в IndexedDB браузера и не синхронизируются между
  устройствами. Supabase Storage не используется.
- Старые книги в `localStorage` не мигрируют и не отображаются.
- Нет OAuth и других внешних провайдеров входа.
- Подтверждение email зависит от настроек Supabase Dashboard, шаблонов и лимитов.
- Фильтр и поиск не сохраняются в URL и сбрасываются после перезагрузки.
- Нет экспорта и импорта данных.
- Автотесты покрывают только `auth.js` (30 unit-тестов); Playwright smoke
  проверяет вход тестовым аккаунтом, загрузку библиотеки и наличие тестовой
  книги, не изменяя данные библиотеки. Остальные сценарии — вручную.
- `supabase/schema.sql` применяется вручную.
- После сброса пароля другая активная сессия осталась активной; причина
  отдельно не исследовалась.

## Документация

- [PRD.md](PRD.md) — продукт, сценарии и модель данных.
- [ARCHITECTURE.md](ARCHITECTURE.md) — архитектура и структура модулей.
- [DESIGN.md](DESIGN.md) — визуальная система и ограничения дизайна.
- [AGENTS.md](AGENTS.md) — правила работы с проектом.
