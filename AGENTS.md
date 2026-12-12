# Project Instructions — «Дневник читателя»

## 1. Что читать перед изменениями

| Документ | Когда читать | Что получает агент |
|---|---|---|
| [PRD.md](PRD.md) | Любой новый фич-запрос или значительная правка | Модель данных, маршруты, тексты, список того что НЕ входит в v1 |
| [DESIGN.md](DESIGN.md) | Любые изменения интерфейса | Тёмную палитру (`#14181C` / `#2C3440` / `#00E054`), типографику, запреты теней/градиентов/serif |
| [PLAN-2026-11-11-ui-fixes.md](PLAN-2026-11-11-ui-fixes.md) | Работы с мобильной сеткой, счётчиком, защитой от дублей | Что было изменено и зачем, результаты автопроверок |
| [PLAN-2026-11-11-shadcn-migration.md](PLAN-2026-11-11-shadcn-migration.md) | Любой контакт с shadcn-ui или Tailwind | Карту замен, этапы миграции, список НЕ заменяемых компонентов |
| [PLAN-2026-11-30-supabase-auth.md](PLAN-2026-11-30-supabase-auth.md) | Работы с Supabase Auth, входом и сессией | Что изменено при переходе на email + пароль |
| [PLAN-2026-11-30-supabase-books.md](PLAN-2026-11-30-supabase-books.md) | Работы с `public.books`, `books-api.js`, RLS | Этапы перевода книг на Supabase и принятые решения |
| [PLAN-2026-12-01-registration-password-reset.md](PLAN-2026-12-01-registration-password-reset.md) | Работы с регистрацией, подтверждением email и восстановлением пароля | Согласованные сценарии `/register`, `/auth/callback`, `/reset-password` |

**Правило:** никогда не меняй маршрут-карту (`/login`, `/register`, `/auth/callback`, `/reset-password`, `/`, `/search`, `/book/:id`) и auth-логику без явного указания.

## 2. Как запускать приложение

```bash
# Установка (если нужно)
pnpm install

# Подготовка локального окружения
cp .env.example .env.local
# заполнить VITE_SUPABASE_URL и VITE_SUPABASE_PUBLISHABLE_KEY

# Dev-сервер
pnpm dev
# → http://localhost:5173/ (host: true, strictPort; сервер доступен по сети)

# Сборка
pnpm build

# Превью собранного
pnpm preview

# Unit-тесты (Vitest)
pnpm test

# Публичный smoke (Playwright, без изменения данных библиотеки)
# Локально нужна сессия .auth/account-c.json; в CI — SMOKE_TEST_EMAIL/PASSWORD.
pnpm smoke:published

# Подготовка локальной сессии smoke-аккаунта (интерактивно, в браузере)
pnpm auth:setup
```

Запускай тесты, сборку и smoke только когда это нужно для проверки изменений. Не запускай деплой вручную: публикация выполняется workflow при push в `main`.

**pnpm-workspace.yaml** содержит обязательный override `rollup → npm:@rollup/wasm-node@^4` — без него нативный rollup падает на подписанном node на macOS (`ERR_DLOPEN_FAILED`). Не убирай его.

Если pnpm ругается на `esbuild ignored build script` — запусти `pnpm approve-builds` или добавь `allowBuilds: { esbuild: true }` в `pnpm-workspace.yaml`.

**Окружение:** Node 24+, pnpm 12.21.0. `.env.example` содержит обязательные публичные параметры Supabase (`VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`), которые копируются в `.env.local`; `.env` — необязательный файл для docker-compose (PostgreSQL, Redis), приложением не используется. Значения не коммитятся и не выводятся. Вход и регистрация — через Supabase Auth по email и паролю; подтверждение email настраивается в Supabase Dashboard.

**Supabase:** схема лежит в `supabase/schema.sql` и применяется вручную в SQL Editor. Публичный ключ попадает в клиентский бандл; безопасность обеспечивается RLS. `service_role` и другие секретные ключи в `VITE_*` не добавлять. Реальные значения `.env.local` не читать, не печатать и не менять без явного указания.

## 2.1. Порядок тестирования

1. **Unit-тесты:** `pnpm test`. Сейчас 30 тестов в `src/lib/auth.test.js`; они покрывают валидацию email/пароля и тексты ошибок Supabase Auth. Это не полное покрытие приложения.
2. **Сборка:** `pnpm build`. Проверяет, что production-бандл собирается; сам по себе не проверяет auth, RLS и публичную версию.
3. **Публичный smoke:** `pnpm smoke:published`. Проверка GitHub Pages: авторизация тестовым аккаунтом, загрузка библиотеки, наличие тестовой книги; данные библиотеки не создаются, не изменяются и не удаляются. Локально использует `.auth/account-c.json`; в CI — `SMOKE_TEST_EMAIL` и `SMOKE_TEST_PASSWORD`. Не выводить содержимое сессии и пароли.
4. **Ручные сценарии:** регистрация, подтверждение email, восстановление пароля, вход/выход, CRUD книг, RLS двумя аккаунтами, гость без доступа. Чек-лист — в разделе 4.

CI workflow выполняет unit-тесты, build, deploy и smoke. Последний известный run `49020913708` успешен во всех трёх job. Предыдущий smoke-сбой был исправлен отдельным commit; зелёный build не заменяет smoke и ручные проверки.

## 2.2. Секреты и проверки безопасности

- **Не открывать и не читать:** `.env`, `.env.local`, `.auth/`, файлы сессий, cookies, токены и другие локальные секреты. Не выполнять для них `cat`, `grep`, `less`, копирование в документацию, логи или issue.
- **В клиентский бандл** могут попадать только публичные `VITE_SUPABASE_URL` и `VITE_SUPABASE_PUBLISHABLE_KEY`. `service_role`, приватные ключи, пароли и токены в `VITE_*` не добавлять.
- **Smoke-секреты** (`SMOKE_TEST_EMAIL`, `SMOKE_TEST_PASSWORD`) передаются только через GitHub Secrets в job `smoke`; не выводить их в лог, не добавлять в README/PRD/AGENTS и не прикладывать к отчётам Playwright.
- **При подозрении на утечку** секрета: остановиться, сообщить о находке, не коммитить, не перевыпускать и не удалять секреты без явного указания.
- **Публичная сборка** не должна содержать `service_role`, JWT, приватные ключи и пароли. Публичный URL Supabase и publishable-ключ — ожидаемая часть клиента.
- **Подтверждено ручными проверками:** RLS включён; четыре политики SELECT/INSERT/UPDATE/DELETE ограничивают доступ `auth.uid() = user_id`; у `anon` нет SELECT, у `authenticated` есть CRUD; `user_id` — `uuid not null default auth.uid()`; trigger `books_set_updated_at` и индексы проверены; аккаунт B не видит книги A; гость не видит личные книги; CRUD собственных книг работает; ручная проверка восстановления пароля не выявила различий в ответах для существующего и несуществующего email (серверная защита от перечисления аккаунтов не проверена).
- **Известное ограничение:** после сброса пароля другая активная сессия осталась активной (ручная проверка). Причина отдельно не исследовалась; это не подтверждённая уязвимость.
- **Не считать подтверждённым:** точный allowlist Redirect URLs, Email enumeration protection, серверную password policy, rate limits, JWT/session lifetime и branch protection. Прямые API-проверки доступа к чужим записям не проводились. Подробности — в `ARCHITECTURE.md`, раздел 5.8.

## 3. Особенности проекта

- **Архитектура:** React 19 + Vite 7, `react-router-dom` 7, обычный CSS без UI-библиотек.
- **Маршруты:** `/login` (вход и запрос письма для восстановления), `/register` (регистрация), `/auth/callback` (подтверждение email, вне `RootLayout`), `/reset-password` (новый пароль по recovery-ссылке), `/` (список), `/search` (поиск), `/book/:id` (карточка), `*` → `/`.
- **Авторизация:** `AuthContext` — `isAuthenticated`, `email`, `userId`, `login(email, password)`, `register(email, password)`, `resendConfirmation(email)`, `logout()`, `requestPasswordReset(email)`, `updatePassword(password)`, состояние recovery, `loading`, `initializing`, `loginError`, `clearError`. Вход через Supabase Auth (`src/lib/supabase.js`). `initializing` — пока сессия восстанавливается, рендерится «Загрузка…», а `BooksProvider` не монтируется, чтобы книги загрузились сразу для нужного пользователя. Защищённые маршруты через `ProtectedRoute` в `App.jsx`.
- **Книги (Supabase):** источник правды — `public.books`, доступ только через `src/lib/books-api.js` (`fetchBooks`, `createBook`, `updateBook`, `deleteBook`). `userId` — владелец; `user_id` с клиента не передаётся, его выставляет `default auth.uid()`, изоляция — RLS. `created_at` / `updated_at` выставляет сервер; при INSERT клиент передаёт свой UUID `id`, чтобы он совпал с ключом обложки. Сортировка `created_at ASC, id ASC`.
- **Старый localStorage (книги):** ключи `reader-diary:user:{email}:reader-diary:v1` и `reader-diary:v1` остаются нетронутыми. Приложение их не читает, не перезаписывает и не мигрирует. `src/lib/storage.js` сохранён, но не импортируется.
- **Сессия (auth):** управляется `@supabase/supabase-js` штатно (хранение сессии и автообновление токена). `email` в контексте всегда в нижнем регистре — это часть старых ключей localStorage. Старый ключ `authToken` в `sessionStorage` больше не используется.
- **Кастомные обложки:** `src/lib/cover-store.js` — IndexedDB обёртка (`saveCover`, `loadCover`, `deleteCover`, `loadAllBookIds`, `clearAllCovers`). Blob-обложки хранятся только локально, восстанавливаются при загрузке страницы. В Supabase `cover_url` / `open_library_cover_url` содержат только внешние URL; `blob:` не отправляется. Supabase Storage не используется.
- **Auth-утилиты:** `src/lib/auth.js` — `isValidEmail`, `isValidPassword`, `getAuthErrorMessage`, redirect URL и чтение ошибок из URL (русские тексты без исходного сообщения Supabase). Recovery-режим — `src/lib/recovery-session.js` и `src/lib/recovery-signal.js`.
- **Регистрация и подтверждение:** `RegisterPage` валидирует email/пароль/повтор и вызывает только `register()`; при подтверждении email показывает «Проверьте почту» и повторную отправку через `resendConfirmation()` с кулдауном 60 секунд. Существование аккаунта не раскрывается. `AuthCallbackPage` ждёт `initializing`, читает/очищает ошибки URL через `auth.js` и не вызывает Supabase напрямую. `/auth/callback` объявлен вне `RootLayout`, чтобы recovery-маркер не перехватывал подтверждение.
- **Поиск:** `src/lib/openlibrary.js` → `https://openlibrary.org/search.json`, debounce 400 мс, `AbortController`.
- **Контекст:** `src/context/BooksContext.jsx` — `books`, `booksLoading`, `booksError`, `reloadBooks`, `addBook`, `updateBook`, `removeBook`, `uploadCover(bookId, file)`, `removeCover(bookId, fallbackUrl)`, `createDraft`, `saveDraft`, `removeDraft`, фильтр статуса, `searchQuery` / `setSearchQuery`. CRUD асинхронный, через `books-api.js`; при ошибке локальное состояние не меняется. При смене `userId` старые книги не отдаются наружу, запрос отменяется, фильтр и поиск сбрасываются. Поиск идёт по названию и автору без учёта регистра; запрос живёт в контексте и сбрасывается при пустой библиотеке. Поле поиска на главной скрыто, если книг нет. `uploadCover` сохраняет blob в IndexedDB и обновляет `coverUrl` в памяти.
- **Структура:**

  ```
  src/
    pages/      ListPage, SearchPage, BookPage
    components/ BookCard, BookCover, RatingStars, StatusFilter, LoginPage, RegisterPage, AuthCallbackPage, ResetPasswordPage, PasswordResetRequestForm
    context/    BooksContext, AuthContext
    lib/        books-api.js, cover-store.js, openlibrary.js, auth.js, supabase.js, recovery-session.js, recovery-signal.js, storage.js (legacy)
    App.jsx, main.jsx, styles.css
  supabase/
    schema.sql
  ```

- **DESIGN.md запреты:** нет `box-shadow`, нет градиентов, нет serif-шрифтов, тема строго тёмная (без переключателя).
- **Сетка:** 3 колонки на мобильном (≤ 600px), 4 на широком, gap 12px, gap на телефоне 8px.
- **Карточка списка:** только обложка, название (2 строки), автор (2 строки). Без рейтинга, бейджа, заметок.
- **Заглушка:** если нет обложки или `1×1` пиксель — инициалы на `#2C3440`.
- **Переход на страницу книги:** `SearchPage.handleAdd` проверяет `booksLoading` и дубли по `books` / `draftsRef`, затем `createDraft()` → черновик только в состоянии → навигация на `/book/:id` с `state: { isNew: true, sourceKey }`. На странице книги `draftBook` загружается из контекста. Если `isNew: true` → «← Назад» с вопросом «Выйти без сохранения?» + удаление черновика и его обложки из IndexedDB; «Сохранить» → `await saveDraft()` → INSERT в `public.books`. Кнопка «Добавить» превращается в «✓ Добавлено» / «✓ В дневнике» при наличии в `drafts` или `books`.

## 4. Что проверять после доработки

| Критерий | Как проверить |
|---|---|
| Unit-тесты | `pnpm test` — 30/30; сейчас покрыт только `src/lib/auth.js` |
| Сборка | `pnpm build` проходит без ошибок |
| Публичный smoke | `pnpm smoke:published` проходит, не изменяя данные библиотеки; локально нужна `.auth/account-c.json`, в CI — `SMOKE_TEST_EMAIL`/`SMOKE_TEST_PASSWORD` |
| GitHub Actions | Последний run `49020913708`: `test-and-build`, `deploy`, `smoke` успешны |
| Маршруты | `/`, `/search`, `/book/:id` работают, `*` редиректит на `/` |
| Вход | `/login`: email + пароль → Supabase Auth; неверные данные → «Неверный email или пароль»; успех → `/` |
| Регистрация | `/login` → «Зарегистрироваться» → `/register`; локальные ошибки email/пароля/повтора; новый email → «Проверьте почту»; повторная отправка доступна через 60 секунд; существующий email не раскрывается |
| Подтверждение email | Ссылка из письма → `/auth/callback` → «Email подтверждён» → дневник; использованная/битая ссылка → сообщение и ссылки на вход/регистрацию; `/auth/callback` не перехватывается recovery-маршрутом |
| Восстановление пароля | `/login` → «Забыли пароль?» → форма запроса; `/reset-password` без активного маркера → сообщение и форма запроса нового письма; новый пароль принимается, старый отклоняется; ручная проверка не выявила различий в ответах для существующего и несуществующего email (серверная защита от перечисления аккаунтов не проверена) |
| Сессия | F5 сохраняет вход; «Выход» → `/login`; `/`, `/search`, `/book/:id` без сессии → `/login`; после сброса пароля другая активная сессия осталась активной (ручная проверка; причина отдельно не исследовалась, не подтверждённая уязвимость) |
| Книги | `public.books`: создание, изменение, удаление сохраняются после F5; RLS не даёт видеть чужие записи |
| RLS | Войти двумя аккаунтами через приложение: книги первого не видны второму; вернуться первым — книги на месте |
| Legacy localStorage | Старые ключи `reader-diary:*` не изменились и не удалены; миграции нет |
| Поиск | Open Library, debounce 400 мс, состояния loading/error/empty |
| Добавление | Без дублей (`sourceKey`), создаёт черновик в памяти, навигация в карточку; во время загрузки библиотеки кнопки недоступны |
| Сохранение из черновика | «Сохранить» → INSERT в Supabase; при ошибке черновик и данные остаются; при дубле сообщение без второй записи |
| Сохранение существующей | Rating 0–5, заметки, статус; `updatedAt` меняет сервер; кнопка блокируется до ответа |
| Удаление | С подтверждением (`window.confirm`); переход в список только после успеха; ошибка обложки не отменяет удаление |
| Обложки | Кастомная — только IndexedDB; внешние URL — в Supabase; `blob:` не попадает в БД |
| Фильтр | Сохраняется при возврате из карточки, счётчик «X из Y» |
| Поиск по библиотеке | Поле под шапкой; поиск по названию/автору без учёта регистра, «ё»/«е», слова в любом порядке; работает вместе с фильтром; «Найдено: N»; пустой результат с «Очистить поиск»; запрос сохраняется при возврате из карточки; поле скрыто при 0 книг |
| Дизайн | Тёмная палитра DESIGN.md, без теней/градиентов |
| Консоль | Нет ошибок и необработанных исключений |
| Мобильный | ≤ 600px — 3 колонки, нет горизонтального скролла |

## 5. Какие документы обновлять

| Изменение | Обновить |
|---|---|
| Новая фича / функция | PRD.md (разделы «Что входит», «Экраны», «Функции») + ход работы |
| Визуальная правка | DESIGN.md (если палитра/типографика/сетка изменились) |
| План / итерация | Новый `PLAN-YYYY-MM-DD-<name>.md` в корне |
| Технические решения | PRD.md («Технические решения» + «Ход работы») |
| Схема данных / ключ | PRD.md (раздел «Где хранятся данные») — с миграционными примечаниями |
| Supabase: таблица, RLS, индексы | `supabase/schema.sql` + PRD.md и ARCHITECTURE.md; схему менять только по согласованию |
| Зависимости | PRD.md («Технические решения») |
| Принятые решения | DESIGN.md («Принятые решения») |
| Новые методы контекста | AGENTS.md (раздел «Особенности проекта») |
| Публикация, CI или тесты | README.md (публикация/тесты), ARCHITECTURE.md (5.7), PRD.md (ход работы) |
| Результаты аудита безопасности | ARCHITECTURE.md (5.8), README.md, PRD.md; непроверенное не записывать как подтверждённое |

**Не трогать:** `.env` (секреты), `.env.local` (реальные ключи), `.auth/` (токены smoke-сессии), `supabase/schema.sql` и настройки Supabase без согласования, `docker-compose.yml` (бэкенд-заглушка в v1), `index.html` (meta-темы).
