# План: перенос книг на Supabase `public.books`

**Дата:** 2026-11-30
**Статус:** код реализован; применение SQL и проверка RLS двумя аккаунтами — вручную
**Связь:** [PRD.md](PRD.md), [ARCHITECTURE.md](ARCHITECTURE.md), [AGENTS.md](AGENTS.md), [PLAN-2026-11-30-supabase-auth.md](PLAN-2026-11-30-supabase-auth.md)
**Приложение:** http://127.0.0.1:5173/ (локально, не опубликовано)

## Цель

Перевести хранение новых книг с `localStorage` на Supabase PostgreSQL (`public.books`), сохранив существующий интерфейс, поиск, фильтры, черновики и работу с обложками.

**Вне рамок:** перенос кастомных обложек в Supabase Storage, регистрация, сброс пароля, OAuth, Realtime, автоматическая миграция старых книг.

## Согласованные решения

- Единственный владелец записи — `user_id`, который выставляет сервер через `default auth.uid()`. Клиент `user_id` не передаёт.
- `id` — клиентский UUID: он должен совпадать с ключом обложки в IndexedDB.
- `created_at` / `updated_at` при INSERT не передаются; `updated_at` обновляет trigger.
- Порядок выборки: `created_at ASC, id ASC`.
- Пустой или пробельный `sourceKey` нормализуется в `null`.
- `blob:` не отправляется в `cover_url` и не затирает корректный внешний URL.
- Дубль `source_key` определяется только по имени ограничения `books_user_id_source_key_uidx`; другие `23505` — отдельная ошибка.
- При смене пользователя старые книги не показываются даже кратковременно; поиск и фильтр сбрасываются на «Все».
- При ошибке сохранения черновик и введённые данные остаются.
- Удаление книги в Supabase и удаление обложки из IndexedDB независимы.
- Старые книги в `localStorage` не удаляются, не мигрируют и не перезаписываются.

## Этапы

| Этап | Что сделано |
|---|---|
| 1 | `AuthContext` отдаёт `userId` (`session.user.id`) |
| 2 | Новый `src/lib/books-api.js`: `fetchBooks`, `createBook`, `updateBook`, `deleteBook`, маппинг, нормализация, `BooksApiError` |
| 3 | `BooksContext` переведён на асинхронную загрузку и CRUD; `booksLoading`, `booksError`, `reloadBooks`; защита от книг предыдущего пользователя и гонок |
| 4 | `ListPage`: загрузка, ошибка, повторная загрузка; пустое состояние не показывается при загрузке/ошибке |
| 5 | `BookPage`: `await` для сохранения/обновления/удаления, блокировка кнопок, сообщения, обработка дубля, исправлен `removeDraft` |
| 6 | `SearchPage`: блокировка добавления во время загрузки библиотеки, проверка дублей, нормализация года |
| 7 | Актуализированы `PRD.md`, `ARCHITECTURE.md`, `AGENTS.md`; добавлен этот план |

## Схема

`supabase/schema.sql`:

- таблица `public.books` с ограничениями `title`, `year > 0`, `status`, `rating 0–5`, `source_key`;
- индексы по `user_id`, `(user_id, status)`, `(user_id, created_at, id)`;
- частичный уникальный индекс `books_user_id_source_key_uidx`;
- trigger `books_set_updated_at`;
- RLS-политики `select` / `insert` / `update` / `delete` по `user_id = auth.uid()`;
- анонимный доступ к таблице отозван.

Скрипт идемпотентен и **не применяется автоматически**: его нужно выполнить в Supabase → SQL Editor.

## Маппинг

| Приложение | Supabase |
|---|---|
| `coverUrl` | `cover_url` |
| `openLibraryCoverUrl` | `open_library_cover_url` |
| `sourceKey` | `source_key` |
| `createdAt` | `created_at` |
| `updatedAt` | `updated_at` |

`user_id` не входит в объект `Book` и с клиента не передаётся.

## Обработка ошибок

`BooksApiError.kind`:

- `duplicate_source_key` — только `23505` + `books_user_id_source_key_uidx`;
- `unique_violation` — другие `23505`;
- `validation`, `invalid_id`, `invalid_payload`, `empty_update`;
- `not_found`, `access_denied`, `session_expired`, `invalid_reference`;
- `network`, `aborted`, `unknown`.

Пользователю показывается русский текст через `getBooksErrorMessage`, без деталей Supabase.

## Проверки

- `pnpm build` — успешно после каждого этапа. Единственное предупреждение — размер чанка >500 kB из-за `@supabase/supabase-js`.
- `node --check src/lib/books-api.js` — синтаксис корректен.
- `normalizeYear`: `0`, `-5`, `19.5`, `abc`, `NaN`, `1e3` → `null`; `1967`, `001967` → `1967`.
- В `BooksContext` нет импорта `storage.js` и вызовов `localStorage`.
- Старые данные в `localStorage` не изменялись.

**Требуется вручную:**

1. Применить `supabase/schema.sql`, если ещё не применён.
2. Войти двумя аккаунтами через приложение и проверить изоляцию книг (не через Dashboard).
3. Проверить создание, изменение, удаление, повторное добавление и ошибки сети/сессии.

## Что не входит

- Supabase Storage для кастомных обложек.
- Регистрация, сброс пароля, OAuth.
- Realtime и живая синхронизация вкладок.
- Автоматическая миграция книг из `localStorage`.
- Изменение SQL-схемы и настроек Supabase Dashboard.
