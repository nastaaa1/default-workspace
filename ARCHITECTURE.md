# ARCHITECTURE.md — «Дневник читателя»

**Дата последнего обновления:** 2026-12-13

## 1. Обзор

Одностраничное приложение (SPA) на React 19 + Vite 7. Вход и регистрация — через Supabase Auth по email и паролю, с подтверждением email и восстановлением пароля. Книги хранятся в Supabase PostgreSQL (`public.books`) и изолированы по пользователям через RLS; пользовательские обложки — в IndexedDB браузера. Production-сборка публикуется как статический сайт на GitHub Pages; серверной части приложения нет, все защищённые операции идут через Supabase.

### Стек

| Компонент | Технология |
|---|---|
| Фреймворк | React 19, Vite 7 |
| Роутинг | react-router-dom 7 |
| Стили | Обычный CSS, тёмная тема (DESIGN.md), без UI-библиотек |
| Хранилище книг | Supabase PostgreSQL, `public.books`, RLS |
| Хранилище обложек | IndexedDB (`reader-diary-covers`) |
| Авторизация | Supabase Auth: email + пароль, сессия и автообновление токена — на стороне `@supabase/supabase-js` |
| Внешний поиск | Open Library API (`https://openlibrary.org/search.json`) |
| Тесты | Vitest (`src/lib/auth.test.js`), Playwright (публичный smoke) |
| Публикация | GitHub Pages (project site), GitHub Actions |
| Runtime | Node.js 24+ |
| Менеджер пакетов | pnpm 12.21.0 (в `pnpm-workspace.yaml` override `rollup → npm:@rollup/wasm-node@^4`) |

## 2. Структура модулей

```
src/
  App.jsx                           — Роутер + AuthProvider + BooksProvider
  main.jsx                          — Точка входа + ранняя подписка на recovery-события
  context/
    AuthContext.jsx                 — Состояние авторизации и восстановления пароля
    BooksContext.jsx                — Глобальное состояние (список, фильтр, поиск, CRUD, черновики)
  pages/
    ListPage.jsx                    — /  : сетка книг, поиск, фильтр, счётчик, кнопка «Выход»
    SearchPage.jsx                  — /search : поиск по Open Library
    BookPage.jsx                    — /book/:id : карточка одной книги
  components/
    LoginPage.jsx                   — /login : email + пароль, запрос письма для восстановления
    RegisterPage.jsx                — /register : регистрация и повторная отправка подтверждения
    AuthCallbackPage.jsx            — /auth/callback : завершение подтверждения email
    ResetPasswordPage.jsx           — /reset-password : новый пароль по recovery-ссылке
    PasswordResetRequestForm.jsx    — Форма запроса письма для LoginPage и ResetPasswordPage
    BookCard.jsx                    — Компактная карточка для сетки
    BookCover.jsx                   — Обложка или заглушка с инициалами
    RatingStars.jsx                 — 5 кликабельных звёзд
    StatusFilter.jsx                — Сегментированный фильтр по статусам
  lib/
    auth.js                         — Валидация email и русские тексты ошибок Supabase Auth
    supabase.js                     — Клиент Supabase из VITE_* переменных
    recovery-session.js             — sessionStorage-маркер recovery-режима
    recovery-signal.js              — Ранняя подписка на PASSWORD_RECOVERY
    books-api.js                    — CRUD public.books, маппинг и классификация ошибок
    cover-store.js                  — IndexedDB для кастомных обложек
    storage.js                      — Legacy localStorage; приложением не используется
    openlibrary.js                  — Обёртка над API Open Library
supabase/
  schema.sql                        — Таблица, индексы, trigger, RLS-политики
e2e/
  library.smoke.js                  — Smoke опубликованного сайта без изменения данных
scripts/
  auth-setup.js                     — Локальная подготовка сессии smoke-аккаунта
.github/
  workflows/deploy.yml              — test-and-build → deploy → smoke
playwright.smoke.config.js          — Конфиг Playwright для публичного smoke
```

### Кратко о каждом модуле

| Модуль | Роль |
|---|---|
| `App.jsx` | Создаёт `createBrowserRouter` с маршрутами `/login`, `/register`, `/reset-password`, `/`, `/search`, `/book/:id`, `*` → `/`. `/auth/callback` объявлен вне `RootLayout`. `ProtectedRoute` оборачивает защищённые маршруты. |
| `AuthContext.jsx` | Держит `isAuthenticated`, `email` (lowercase), `userId`, `login(email, password)`, `register(email, password)`, `resendConfirmation(email)`, `logout()`, `requestPasswordReset(email)`, `updatePassword(password)`, состояние recovery, `loading`, `initializing`, `loginError`, `clearError`. Восстанавливает сессию через `getSession()`, слушает `onAuthStateChange` и отписывается при размонтировании. |
| `BooksContext.jsx` | Держит `books`, `booksLoading`, `booksError`, `filter`, `searchQuery`, `drafts`. Загружает книги через `fetchBooks()`, защищает от устаревших ответов и смены пользователя. CRUD — асинхронный, через `books-api.js`. |
| `LoginPage.jsx` | Экран `/login`: email + пароль, валидация, «Войти» / «Вхожу…», ошибка входа, ссылка «Забыли пароль?» и форма запроса письма, ссылка «Зарегистрироваться». После успеха — переход на `/`; уже авторизованный пользователь перенаправляется на `/`. |
| `RegisterPage.jsx` | Экран `/register`: email, пароль и повтор; локальная валидация; регистрация через `register()`. При подтверждении email — «Проверьте почту» и повторная отправка с кулдауном 60 секунд; без подтверждения — переход на `/`. Существование аккаунта не раскрывается. |
| `AuthCallbackPage.jsx` | Экран `/auth/callback`: ждёт `initializing`; ошибки URL читает и очищает через `auth.js`. При сессии — «Email подтверждён» и переход в дневник; иначе — сообщение и ссылки на вход/регистрацию. Supabase напрямую не вызывает. |
| `ResetPasswordPage.jsx` | Экран `/reset-password`: форма нового пароля только при активном recovery-маркере; состояния проверки, успеха, недействительной ссылки и истёкшей сессии; форма запроса нового письма. |
| `PasswordResetRequestForm.jsx` | Форма запроса письма: валидация email, вызов `requestPasswordReset()`, нейтральный успех и ошибки. |
| `recovery-session.js` | sessionStorage-маркер recovery-режима, TTL, привязка к `userId`, завершение и очистка. |
| `recovery-signal.js` | Одна ранняя подписка на `onAuthStateChange`; создаёт маркер по `PASSWORD_RECOVERY`, очищает при выходе и смене пользователя. |
| `books-api.js` | `fetchBooks`, `createBook`, `updateBook`, `deleteBook`; преобразование snake_case ↔ camelCase; нормализация; `BooksApiError` и русские сообщения. `user_id` не передаётся. |
| `cover-store.js` | IndexedDB-обёртка: `saveCover`, `loadCover`, `deleteCover`, `loadAllBookIds`, `clearAllCovers`. |
| `storage.js` | Legacy-доступ к `localStorage`. Оставлен для обратной совместимости, но нигде не импортируется; старые книги не читаются и не мигрируют. |
| `openlibrary.js` | Функция `searchBooks(query, signal)` → GET к Open Library с полями `key,title,author_name,first_publish_year,cover_i`. `AbortController` для отмены устаревших запросов. |
| `ListPage.jsx` | Показывает загрузку/ошибку/повторную загрузку; фильтрует `books` по `filter` и `searchQuery` (название + автор), выводит счётчик и строку «Найдено: N», рендерит `BookCard`. |
| `SearchPage.jsx` | Debounce 400 мс → `searchBooks`. Пока библиотека грузится, добавление заблокировано. Результаты помечаются как уже добавленные по `sourceKey` (проверка против `books` и `drafts`); год нормализуется. |
| `BookPage.jsx` | Форма `status`, `rating`, `notes`; асинхронные `saveDraft` / `updateBook` / `removeBook` с блокировкой кнопок и сообщениями об ошибках. `useBlocker` + `beforeunload` для защиты от ухода без сохранения. |
| `BookCard.jsx` | `<Link to="/book/:id">` → обложка + название + автор. |
| `BookCover.jsx` | `<img>` с fallback на заглушку: `onError`, `naturalWidth ≤ 1`, пустой URL → инициалы из названия на фоне `#2C3440`. |
| `RatingStars.jsx` | 5 `<button>`-звёзд. Повторный клик по текущей звезде сбрасывает в 0. |
| `StatusFilter.jsx` | 4 кнопки: Все, Хочу прочитать, Читаю, Прочитано. Вызов `setFilter` из контекста. |

## 3. Сущности и поля

В приложении **одна сущность** — `Book`.

| Поле | Тип | Обязательно | Значение по умолчанию | Источник |
|---|---|---|---|---|
| `id` | `string` (UUID) | **Да** | — | `crypto.randomUUID()` на клиенте; совпадает с ключом обложки в IndexedDB |
| `title` | `string` | **Да** | — | Open Library / ручная форма |
| `author` | `string` | Нет | `''` | Первый автор Open Library |
| `year` | `number \| null` | Нет | `null` | `first_publish_year`; только целое `> 0` |
| `coverUrl` | `string \| null` | Нет | `null` | Внешний URL (`covers.openlibrary.org/...`) или `blob:` из IndexedDB в памяти |
| `openLibraryCoverUrl` | `string \| null` | Нет | `null` | Оригинальный URL обложки Open Library (fallback) |
| `status` | `'want' \| 'reading' \| 'read'` | Нет | `'want'` | Селект на странице книги |
| `rating` | `int` 0–5 | Нет | `0` (без оценки) | Звёзды |
| `notes` | `string` | Нет | `''` | Текстовая область |
| `sourceKey` | `string \| null` | Нет | `null` | `key` из Open Library; пустая строка → `null` |
| `createdAt` | ISO-строка | Нет | `now()` на сервере при INSERT | Supabase |
| `updatedAt` | ISO-строка | Нет | `now()` на сервере при INSERT/UPDATE | Supabase + trigger |

**Соответствие колонкам `public.books`:**

| Приложение | Supabase |
|---|---|
| `coverUrl` | `cover_url` |
| `openLibraryCoverUrl` | `open_library_cover_url` |
| `sourceKey` | `source_key` |
| `createdAt` | `created_at` |
| `updatedAt` | `updated_at` |

`user_id` есть только в таблице: клиент его не читает и не передаёт. Владельца выставляет `default auth.uid()`.

**Нормализация** (`books-api.js`): год — целое `> 0` или `null`; рейтинг — целое 0–5; статус — только три допустимых значения; `sourceKey` обрезается и пустая строка становится `null`; `cover_url` не принимает `blob:`. SQL дополнительно проверяет непустой `title`, `year > 0`, статус, рейтинг и непустой `source_key`.

## 4. Связи

**Между записями связей нет.** Массив, без FK, без коллекций.

`sourceKey` — единственный связующий элемент:
- Единственный идентификатор **издания** из Open Library.
- Используется для защиты от дублей: два документа с одинаковым `sourceKey` не могут существовать одновременно у одного пользователя.
- В Supabase это закреплено частичным уникальным индексом `books_user_id_source_key_uidx` по `(user_id, source_key) where source_key is not null`.
- Используется как ключ в словаре черновиков `drafts: { [sourceKey]: Book }`; для ручной книги без `sourceKey` — ключ по `id`.

## 5. Хранение данных

### 5.1 Supabase `public.books` (источник правды)

- Схема: [`supabase/schema.sql`](supabase/schema.sql), применяется вручную в Supabase SQL Editor.
- Таблица: `id uuid PK`, `user_id uuid default auth.uid()`, `title`, `author`, `year`, `cover_url`, `open_library_cover_url`, `status`, `rating`, `notes`, `source_key`, `created_at`, `updated_at`.
- Ограничения: непустой `title`, `year is null or year > 0`, `status in ('want','reading','read')`, `rating between 0 and 5`, непустой `source_key`.
- Уникальность: `books_user_id_source_key_uidx` по `(user_id, source_key) where source_key is not null`.
- Сортировка выборки: `created_at ASC, id ASC`.
- `user_id` выставляет сервер; клиент его не передаёт. Даты при INSERT тоже не передаются, `updated_at` обновляет trigger.
- `id` передаётся клиентским UUID: он должен совпадать с ключом обложки в IndexedDB.
- Доступ только через `books-api.js` (`fetchBooks`, `createBook`, `updateBook`, `deleteBook`). Ошибки приводятся к `BooksApiError` с `kind`.
- Дубли определяются по имени ограничения: `23505` + `books_user_id_source_key_uidx` → `duplicate_source_key`; другие `23505` → `unique_violation`.

**RLS:** включён на таблице. Политики `select` / `insert` / `update` / `delete` разрешают только строки, где `user_id = auth.uid()`. Анонимный доступ к таблице отозван. RLS — окончательный барьер изоляции, клиентские проверки его не заменяют.

### 5.2 Legacy `localStorage`

- Старые книги остаются по ключам `reader-diary:user:{email}:reader-diary:v1` и `reader-diary:v1`.
- Приложение их не читает, не перезаписывает и не мигрирует.
- `src/lib/storage.js` сохранён, но не импортируется ни одним модулем.
- Удаление книги в Supabase не удаляет её старую запись в `localStorage`.

### 5.3 React State (текущий срез)

| Значение | Где | Что |
|---|---|---|
| `books` | `BooksContext` | Массив книг текущего пользователя из Supabase. Наружу отдаётся только если `loadedUserId === userId`. |
| `booksLoading` | `BooksContext` | `true` при первой загрузке, смене пользователя или повторной загрузке. |
| `booksError` | `BooksContext` | Русский текст ошибки загрузки; сбрасывается при успешной загрузке и смене пользователя. |
| `reloadBooks()` | `BooksContext` | Запускает повторную загрузку. |
| `filter` | `BooksContext` | Текущий статусный фильтр. Сбрасывается в `all` при смене пользователя. |
| `searchQuery` | `BooksContext` | Запрос поиска по своим книгам. Сбрасывается при смене пользователя и при пустой библиотеке. |
| `drafts` | `BooksContext` | Словарь черновиков `{ [sourceKey или id]: Book }`; живёт только в памяти. |
| `form` | `BookPage` | Копия `{ status, rating, notes }` для редактирования. |
| `baseline` | `BookPage` | Снимок `form` после успешной загрузки/сохранения. Определяет `isDirty`. |

**Защита от книг предыдущего пользователя:** при смене `userId` старый массив перестаёт отдаваться наружу сразу (проверка при рендере), состояние очищается, текущий запрос отменяется через `AbortController`, а устаревшие ответы и снимки отбрасываются. Дополнительно `dataVersionRef` не даёт применить снимок `fetchBooks`, если во время загрузки книга уже была создана/изменена/удалена.

### 5.4 `IndexedDB` (кастомные обложки)

- База `reader-diary-covers`, версия 1; stores `covers` и `index`.
- Blob-обложки хранятся только локально, по ключу `bookId`.
- В Supabase попадают только внешние URL: `cover_url` и `open_library_cover_url`.
- `blob:` URL не отправляется в Supabase и не затирает внешний URL.
- При загрузке страницы обложки восстанавливаются из IndexedDB и заменяют `coverUrl` в памяти.
- При удалении книги обложка удаляется из IndexedDB отдельно; ошибка очистки не отменяет удаление книги.
- При отказе от черновика его обложка удаляется из IndexedDB, и переход ждёт завершения очистки.

### 5.5 `location.state` (навигация)

При переходе из поиска на новую книгу:
```js
navigate(`/book/${book.id}`, { state: { isNew: true, sourceKey } })
```
Это временный канал — данные читаются на `BookPage` и не сохраняются.

### 5.6 Сессия Supabase (авторизация)

Сессией управляет `@supabase/supabase-js`: клиент создаётся в `src/lib/supabase.js` из `VITE_SUPABASE_URL` и `VITE_SUPABASE_PUBLISHABLE_KEY` (значения лежат в `.env.local`, в репозиторий не попадают). Сессия хранится штатными средствами библиотеки, токен обновляется автоматически.

| Сценарий | Что происходит |
|---|---|
| Загрузка приложения | `AuthProvider` вызывает `getSession()`; пока идёт восстановление — заглушка «Загрузка…». Ошибка восстановления = «не авторизован» |
| Вход | `LoginPage` → `login(email, password)` → `signInWithPassword` → переход на `/` |
| Регистрация | `RegisterPage` → `register(email, password)` → `signUp` с `emailRedirectTo: origin + '/auth/callback'`. При `session === null` — экран «Проверьте почту», иначе переход на `/` |
| Повторная отправка подтверждения | `RegisterPage` → `resendConfirmation(email)` → `resend({ type: 'signup' })`; кулдаун 60 секунд после отправки, включая первичную регистрацию |
| Подтверждение email | Письмо → `/auth/callback`; Supabase разбирает токены, `AuthContext` восстанавливает сессию; страница показывает успех или ошибку. Маршрут вне `RootLayout` |
| Запрос письма для восстановления | `LoginPage` / `ResetPasswordPage` → `requestPasswordReset(email)` → `resetPasswordForEmail` → нейтральное сообщение |
| Recovery-ссылка | `recovery-signal.js` ловит `PASSWORD_RECOVERY`, создаёт active-маркер; `/reset-password` показывает форму нового пароля |
| Недействительная/истёкшая ссылка | Форма не показывается; выводится сообщение и форма запроса нового письма |
| Смена пароля | `ResetPasswordPage` → `updatePassword(password)` → `getUser()` + `updateUser()`; успех → экран «Пароль изменён» |
| Обновление страницы | Сессия восстанавливается из хранилища Supabase; повторный вход не нужен |
| Выход | `logout()` → `signOut({ scope: 'local' })` → сессия удалена → `/login` |
| Истечение срока | Автообновление токена; при неудаче — событие `SIGNED_OUT`, редирект на `/login` |
| Неавторизованный доступ | `ProtectedRoute` → редирект на `/login` |

**Важно:** `AuthContext` отдаёт `userId` (`session.user.id`) — это владелец книг. `email` остаётся в нижнем регистре для совместимости со старыми ключами `localStorage`, но на доступ к книгам больше не влияет. Регистрация и подтверждение email реализованы через Supabase Auth; OAuth не реализован. При включённом Confirm email письмо ведёт на `/auth/callback`, а нейтральные ответы не раскрывают существование аккаунта.

### 5.7. Публикация и CI

- Публичная версия: https://nastaaa1.github.io/default-workspace/ — GitHub Pages, project site.
- Production-сборка использует `base: '/default-workspace/'`. `vite.config.js` копирует `index.html` в `404.html`, чтобы прямые переходы на `/book/:id` и другие вложенные маршруты обрабатывал React Router.
- Публикация выполняется workflow `.github/workflows/deploy.yml` при push в `main`:
  1. `test-and-build` — `pnpm install --frozen-lockfile`, `pnpm test`, проверка публичных Supabase-переменных, `pnpm build`;
  2. `deploy` — публикация artifact на GitHub Pages;
  3. `smoke` — Playwright-проверка уже опубликованного сайта.
- `deploy` и `smoke` запускаются только для push в `main`; smoke зависит от успешного deploy.
- `VITE_SUPABASE_URL` и `VITE_SUPABASE_PUBLISHABLE_KEY` передаются через GitHub Variables. Это публичные значения, они попадают в клиентский бандл. `SMOKE_TEST_EMAIL` и `SMOKE_TEST_PASSWORD` передаются только в job `smoke` через GitHub Secrets и не выводятся в лог.
- Playwright smoke: открывает публичный сайт, авторизует тестовый аккаунт, ждёт загрузку библиотеки и проверяет наличие тестовой книги; данные библиотеки не создаёт, не изменяет и не удаляет. Trace/video выключены, screenshot только при падении, отчёт не публикуется как artifact.
- Последний известный run `49020913708` завершился успешно во всех трёх job. Playwright smoke пройден локально и в CI.

### 5.8. Результаты проверки безопасности

**Подтверждено**

| Область | Результат |
|---|---|
| RLS | Включён на `public.books` |
| Политики | Запрос к `pg_policies` подтвердил четыре политики: SELECT, INSERT, UPDATE, DELETE |
| Условие доступа | Все политики ограничивают доступ условием `auth.uid() = user_id` |
| Роли | У `anon` нет SELECT; у `authenticated` есть SELECT, INSERT, UPDATE, DELETE |
| Владелец | `user_id` — `uuid not null default auth.uid()` |
| Trigger | `books_set_updated_at` включён и проверен вручную |
| Индексы | Индексы таблицы `books` проверены |
| Тесты | 30 unit-тестов пройдены; Playwright smoke пройден локально и в CI |
| CI | Run `49020913708`: `test-and-build`, `deploy`, `smoke` успешны |

**Ручные проверки через приложение**

- Аккаунт A видит собственные книги.
- Аккаунт B не видит книги аккаунта A.
- Гость не видит личные книги.
- Аккаунт B может создавать, редактировать и удалять собственные книги; изменения сохраняются после F5.
- Восстановление пароля работает: новый пароль принимается, старый отклоняется.
- Ручная проверка не выявила различий в ответах формы восстановления для существующего и несуществующего email; настройка серверной защиты от перечисления аккаунтов не проверена.
- После сброса пароля другая активная сессия осталась активной (ручная проверка). Причина отдельно не исследовалась; это не подтверждённая уязвимость, зафиксировано как известное ограничение.

**Не проверено**

- Прямые API-проверки доступа к чужим записям не проводились. Изоляция подтверждена ручными проверками через приложение, а не отдельными запросами к PostgREST от имени другого пользователя.
- Настройки Supabase Dashboard: точный allowlist Redirect URLs, Email enumeration protection, серверная password policy, rate limits, JWT/session lifetime. Публичный settings endpoint подтверждает включённый email-провайдер, включённую регистрацию и `mailer_autoconfirm: false`, но не содержит этих деталей.
- Содержимое логов GitHub Actions без авторизации не просматривалось; отсутствие утечки секретов подтверждается конфигурацией workflow и успешными шагами.
- Branch protection и required checks для `main` не проверены.

---

## 6. Ограничения текущей реализации

| Ограничение | Причина / следствие |
|---|---|
| Книги только в Supabase | Без сети новый список не загрузится; кэша книг в `localStorage` нет |
| Нет Realtime | Изменения в другой вкладке/устройстве не приходят автоматически; нужна перезагрузка или `reloadBooks()` |
| Обложки не в Supabase Storage | Кастомные обложки привязаны к браузеру: на другом устройстве их не будет |
| Старые книги не мигрируют | Записи в `localStorage` остаются, но не отображаются |
| Нет OAuth | Вход и регистрация только по email и паролю; внешние провайдеры не подключены |
| Подтверждение email зависит от Supabase | Письма и ссылки работают только при настроенных Confirm email, шаблоне и Redirect URLs; лимиты и SMTP задаются в Dashboard |
| Фильтр и поиск не в URL | При прямом переходе на `/` фильтр всегда `'all'`, поиск пустой; после F5 запрос сбрасывается |
| Нет экспорта / импорта JSON | Не входит в v1 |
| Автотесты покрывают `auth.js` и публичный smoke | `pnpm test` (Vitest): 30 сценариев в `src/lib/auth.test.js`; Playwright smoke проверяет вход тестовым аккаунтом, загрузку библиотеки и наличие книги, не изменяя данные библиотеки; RLS, auth-сценарии и CRUD — вручную |
| Схема применяется вручную | `supabase/schema.sql` не выполняется приложением автоматически |
| После сброса пароля сессия остаётся | Ручная проверка: другая активная сессия осталась активной. Причина отдельно не исследовалась; это не подтверждённая уязвимость |

---

## 7. Диаграмма 1 — Модель данных

```
┌──────────────────────────────────────────────────────┐
│ Supabase PostgreSQL: public.books                     │
│                                                       │
│  RLS: user_id = auth.uid() для select/insert/update/  │
│       delete; анонимный доступ отозван                │
│                                                       │
│  [ Book ]                                             │
│  ┌───────────────────────────────────────────────┐   │
│  │ id                     uuid PK                 │   │
│  │ user_id                uuid default auth.uid() │   │
│  │ title                  text not null           │   │
│  │ author                 text default ''         │   │
│  │ year                   integer null или > 0    │   │
│  │ cover_url              внешний URL | null      │   │
│  │ open_library_cover_url внешний URL | null      │   │
│  │ status                 want|reading|read       │   │
│  │ rating                 smallint 0–5            │   │
│  │ notes                  text default ''         │   │
│  │ source_key             text | null             │   │
│  │ created_at             timestamptz now()       │   │
│  │ updated_at             timestamptz now()       │   │
│  └───────────────────────────────────────────────┘   │
│                                                       │
│  UNIQUE (user_id, source_key) WHERE source_key IS NOT │
│  NULL — books_user_id_source_key_uidx                 │
└──────────────────────────────────────────────────────┘
             ▲                         │
             │ books-api.js            │ books-api.js
             │ INSERT/UPDATE/DELETE    │ SELECT
             │                         ▼
┌──────────────────────────────────────────────────────┐
│ BooksContext (React state)                            │
│                                                       │
│  books: Book[]          ← данные текущего пользователя│
│  booksLoading / booksError / reloadBooks()            │
│  filter: "all"|"want"|"reading"|"read"                │
│  drafts: { [sourceKey|id]: Book } ← только в памяти   │
│                                                       │
│  При смене userId: старый список сразу скрывается,    │
│  запрос отменяется, состояние очищается               │
└──────────────────────────────────────────────────────┘

┌──────────────────────────────────────────────────────┐
│ IndexedDB: reader-diary-covers                        │
│                                                       │
│  covers: { bookId, blob }  ← кастомные обложки        │
│  index:  { bookId }                                   │
│                                                       │
│  blob: URL живёт только в текущей вкладке и никогда   │
│  не отправляется в Supabase                           │
└──────────────────────────────────────────────────────┘

┌──────────────────────────────────────────────────────┐
│ Legacy localStorage (не читается приложением)          │
│                                                       │
│  reader-diary:user:{email}:reader-diary:v1            │
│  reader-diary:v1                                      │
│                                                       │
│  Старые книги остаются нетронутыми; миграции нет.     │
└──────────────────────────────────────────────────────┘
```

**Объяснение:**

Приложение работает с одной сущностью `Book`. В Supabase строки хранятся в `public.books` и изолированы RLS: каждый пользователь видит только свои записи. `id` — UUID, созданный на клиенте; он же служит ключом кастомной обложки в IndexedDB. `sourceKey` — идентификатор издания Open Library; уникальный индекс не даёт одному пользователю сохранить две книги с одинаковым `sourceKey`.

`BooksContext` держит загруженный список и словарь черновиков `drafts`. Черновики живут только в памяти: после успешного `createBook` запись добавляется в `books`, а черновик удаляется. При смене пользователя контекст не показывает старый список даже на один рендер: наружу отдаётся массив только при совпадении `loadedUserId` и `userId`.

Кастомные обложки остаются в IndexedDB браузера. В Supabase хранятся только внешние URL; `blob:` в `cover_url` не попадает.

Старые книги в `localStorage` сохранены для обратной совместимости, но приложение их больше не читает и не мигрирует.

---

## 8. Диаграмма 2 — Flow: от «Добавить книгу» до сохранения заметок

```
┌──────────┐     ┌──────────┐     ┌──────────┐
│  ListPage │     │ SearchPage│     │ BookPage │
│   (/)     │     │  (/search) │     │  (:id)   │
└────┬─────┘     └────┬───────┘     └────┬─────┘
     │                │                  │
     │ 1. Клик «+     │                  │
     │    Добавить»   │                  │
     ├───────────────▶│                  │
     │                │ 2. Ввод текста   │
     │                │    → debounce    │
     │                │    400 мс        │
     │                │                  │
     │                │ 3. fetch Open    │
     │                │    Library       │
     │                │    → [results]   │
     │                │                  │
     │                │ 4. Клик «Добавить│
     │                │    → createDraft │
     │                │                  │
     │                │                  │ 5. Form инициализируется
     │                │                  │    из draft: status, rating,
     │                │                  │    notes
     │                │                  │
     │                │                  │ 6. Пользователь меняет
     │                │                  │    статус, rating, notes
     │                │                  │
     │                │                  │ 7. Клик «Сохранить»
     │                │                  │    → await saveDraft()
     │                │                  │       → createBook() → INSERT
     │                │                  │       → в public.books
     │                │                  │       → черновик удалён
     │                │                  │
     │ 8. Возврат     │                  │
     │    в список    │                  │
     │◄───────────────┴──────────────────┤
     │                                    │
     └────────────────────────────────────┘
          Книга отображается в сетке,
          данные — в Supabase public.books
```

**Пошагово:**

| Шаг | Где | Что происходит |
|---|---|---|
| 1 | `ListPage` | Клик по «+ Добавить книгу» → `Link to="/search"` |
| 2–3 | `SearchPage` | Ввод → debounce 400 мс → `fetch(openlibrary.org)` → массив `docs` |
| 4 | `SearchPage` | Проверка `booksLoading` и дублей по `books` / `draftsRef`; клик «Добавить» → `createDraft(item)` → новый `Book` с `status: 'want'`, `rating: 0` → навигация на `/book/:id` с `state: { isNew: true, sourceKey }` |
| 5 | `BookPage` | `draftBook = drafts[sourceKey]` → инициализация формы: `{ status, rating, notes }` |
| 6 | `BookPage` | Пользователь меняет поля → `form` обновляется, `isDirty = true`, кнопка «Сохранить» зелёная |
| 7 | `BookPage` | Клик «Сохранить» → `await saveDraft(sourceKey, values)` → `createBook()` → INSERT в `public.books` → черновик удаляется, `books` обновляется → кнопка серая |
| 8 | `BookPage` | Клик «← Назад» → возврат на `/` → книга из `books` рендерится в сетке |

**Ошибки и дубли:** при ошибке INSERT черновик и введённые данные остаются, `books` не меняется. Если сработал `books_user_id_source_key_uidx`, показывается сообщение о дубле, вторая запись не создаётся. Удаление строки в Supabase и удаление обложки из IndexedDB независимы: ошибка очистки обложки не отменяет успешное удаление книги.

---

## 9. Предложения на будущее (не реализовано)

| Что | Зачем |
|---|---|
| Перенести `filter` в URL-параметры | Прямая навигация на `/filter=reading`, шаринг |
| Перенести обложки в Supabase Storage | Кастомные обложки на всех устройствах |
| Realtime-подписка на `books` | Живая синхронизация вкладок и устройств |
| OAuth / внешние провайдеры | Вход через Google и другие сервисы |
| Поиск по заметкам | Полнотекстовый индекс или простой `.includes()` при росте коллекции |
| Экспорт / импорт JSON | Бэкап и перенос данных |
| PWA / офлайн-режим | Service worker, кэширование интерфейса |
| Нижняя навигация | Табы, добавленные в DESIGN.md, но не входящие в PRD |
| Группировка по статусам | Визуальные секции на главной странице |
