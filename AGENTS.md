# Project Instructions — «Дневник читателя»

## 1. Что читать перед изменениями

| Документ | Когда читать | Что получает агент |
|---|---|---|
| [PRD.md](PRD.md) | Любой новый фич-запрос или значительная правка | Модель данных, маршруты, тексты, список того что НЕ входит в v1 |
| [DESIGN.md](DESIGN.md) | Любые изменения интерфейса | Тёмную палитру (`#14181C` / `#2C3440` / `#00E054`), типографику, запреты теней/градиентов/serif |
| [PLAN-2026-11-11-ui-fixes.md](PLAN-2026-11-11-ui-fixes.md) | Работы с мобильной сеткой, счётчиком, защитой от дублей | Что было изменено и зачем, результаты автопроверок |
| [PLAN-2026-11-11-shadcn-migration.md](PLAN-2026-11-11-shadcn-migration.md) | Любой контакт с shadcn-ui или Tailwind | Карту замен, этапы миграции, список НЕ заменяемых компонентов |

**Правило:** никогда не меняй маршрут-карту (`/login`, `/`, `/search`, `/book/:id`) и auth-логику без явного указания.

## 2. Как запускать приложение

```bash
# Установка (если нужно)
pnpm install

# Dev-сервер
pnpm dev
# → http://127.0.0.1:5173/ (host 127.0.0.1, strictPort, не публикуется)

# Сборка
pnpm build

# Превью собранного
pnpm preview
```

**pnpm-workspace.yaml** содержит обязательный override `rollup → npm:@rollup/wasm-node@^4` — без него нативный rollup падает на подписанном node на macOS (`ERR_DLOPEN_FAILED`). Не убирай его.

Если pnpm ругается на `esbuild ignored build script` — запусти `pnpm approve-builds` или добавь `onlyBuiltDependencies: [esbuild]` в `pnpm-workspace.yaml`.

**Окружение:** Node 24+, pnpm 11+. `.env` и `.env.example` содержат переменные для docker-compose (PostgreSQL, Redis) — в v1 они не используются, бэкенда нет. Mock-вход по коду на почту реализован — никакой регистрации, только email в UI.

## 3. Особенности проекта

- **Архитектура:** React 19 + Vite 7, `react-router-dom` 7, обычный CSS без UI-библиотек.
- **Маршруты:** `/login` (вход), `/` (список), `/search` (поиск), `/book/:id` (карточка), `*` → `/`.
- **Авторизация:** `AuthContext` — `isAuthenticated`, `email`, `login`, `logout`, `verify`. `sessionStorage` с ключом `authToken`. Защищённые маршруты через `ProtectedRoute` в `App.jsx`.
- **localStorage (книги):** Ключ персонифицирован: `reader-diary:user:{email}:reader-diary:v1`. Если `user` null — базовый ключ `reader-diary:v1`. Доступ только через `src/lib/storage.js` (`loadBooks`, `saveBook`, `deleteBook`), все принимают `user`.
- **localStorage (auth):** Ключ `authToken` в `sessionStorage` (не `localStorage`). Формат `{"email": "...", "expiresAt": "ISO"}`.
- **Кастомные обложки:** `src/lib/cover-store.js` — IndexedDB обёртка (`saveCover`, `loadCover`, `deleteCover`, `loadAllBookIds`, `clearAllCovers`). Кастомные обложки хранятся как blob, восстанавливаются при загрузке страницы. `book.openLibraryCoverUrl` — оригинальный URL из Open Library, используется как fallback при удалении кастомной обложки.
- **Mock-данные:** `src/lib/auth.js` — карта `user@example.com → 123456`, `reader@example.com → 654321`, любой другой → `000000`.
- **Поиск:** `src/lib/openlibrary.js` → `https://openlibrary.org/search.json`, debounce 400 мс, `AbortController`.
- **Контекст:** `src/context/BooksContext.jsx` — `addBook`, `updateBook`, `removeBook`, `uploadCover(bookId, file)`, `removeCover(bookId, fallbackUrl)`, `createDraft`, `saveDraft`, `removeDraft`, фильтр статуса, `searchQuery` / `setSearchQuery`. Поиск идёт по названию и автору без учёта регистра; запрос живёт в контексте, чтобы сохраняться при возврате из карточки, и сбрасывается при смене пользователя и при пустой библиотеке. Поле поиска на главной скрыто, если книг нет. `addBook` идемпотентен по `sourceKey`. `uploadCover` сохраняет blob в IndexedDB и обновляет `coverUrl` в books state. `src/context/AuthContext.jsx` — состояние авторизации.
- **Структура:**

  ```
  src/
    pages/      ListPage, SearchPage, BookPage
    components/ BookCard, BookCover, RatingStars, StatusFilter, LoginPage, CodeInput
    context/    BooksContext, AuthContext
    lib/        storage.js, openlibrary.js, auth.js
    App.jsx, main.jsx, styles.css
  ```

- **DESIGN.md запреты:** нет `box-shadow`, нет градиентов, нет serif-шрифтов, тема строго тёмная (без переключателя).
- **Сетка:** 3 колонки на мобильном (≤ 600px), 4 на широком, gap 12px, gap на телефоне 8px.
- **Карточка списка:** только обложка, название (2 строки), автор (2 строки). Без рейтинга, бейджа, заметок.
- **Заглушка:** если нет обложки или `1×1` пиксель — инициалы на `#2C3440`.
- **Переход на страницу книги:** `SearchPage.handleAdd` вызывает `createDraft()` → создаёт черновик в состоянии (не в localStorage) → навигация на `/book/:id` с `state: { isNew: true, sourceKey }`. На странице книги `draftBook` загружается из контекста. Если `isNew: true` → «← Назад» с вопросом «Выйти без сохранения?» + очистка черновика; «Сохранить» → `saveDraft()` → запись в `localStorage`. Кнопка «Добавить» превращается в «✓ Добавлено» (чёрный фон, зелёная обводка) при наличии в `drafts`.

## 4. Что проверять после доработки

| Критерий | Как проверить |
|---|---|
| Сборка | `pnpm build` проходит без ошибок |
| Маршруты | `/`, `/search`, `/book/:id` работают, `*` редиректит на `/` |
| localStorage | Ключ `reader-diary:v1`, схема совпадает с PRD |
| Поиск | Open Library, debounce 400 мс, состояния loading/error/empty |
| Добавление | Без дублей (`sourceKey`), создаёт черновик (не localStorage), навигация в карточку |
| Сохранение из черновика | «Сохранить» в карточке → запись в `localStorage`, «← Назад» → очистка черновика |
| Сохранение существующей | Rating 0–5, заметки, статус, `updatedAt` меняется |
| Удаление | С подтверждением (`window.confirm`) |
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
| Схема данных / ключ | PRD.md (`localStorage` раздел) — с миграционными примечаниями |
| Зависимости | PRD.md («Технические решения») |
| Принятые решения | DESIGN.md («Принятые решения») |
| Новые методы контекста | AGENTS.md (раздел «Особенности проекта») |

**Не трогать:** `.env` (секреты), `docker-compose.yml` (бэкенд-заглушка в v1), `index.html` (meta-темы).
