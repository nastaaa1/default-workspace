# Дневник читателя / Reader Diary

SPA для личного дневника чтения: поиск книг в Open Library, личная библиотека,
статусы, оценки, заметки и кастомные обложки. Авторизация и книги — Supabase,
обложки — IndexedDB браузера.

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
   - URL Configuration: Site URL и Redirect URLs включают
     `http://localhost:5173/**` и `http://127.0.0.1:5173/**`;
     production-домен добавьте при наличии.
   - Emails → Confirm signup: шаблон содержит `{{ .ConfirmationURL }}`,
     ссылка ведёт на `/auth/callback`.
   - Settings: минимальная длина пароля — 8.
   - Settings: включите Email enumeration protection.
   - Rate Limits: проверьте лимиты писем; для production настройте собственный SMTP.

Без переменных окружения клиент Supabase не создастся, приложение не сможет
войти и загрузить книги.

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
| `pnpm test` | Запуск автоматических тестов (Vitest) |

Автоматические тесты запускаются командой `pnpm test` (Vitest). Сейчас набор
покрывает только `src/lib/auth.js` — файл `src/lib/auth.test.js`, 30 сценариев:
валидация email и пароля и тексты ошибок Supabase Auth. Это не полное покрытие
приложения: остальные сценарии проверяются вручную и через `pnpm build`.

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
```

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
- Автоматические тесты покрывают только `auth.js`; остальные сценарии проверяются вручную.
- `supabase/schema.sql` применяется вручную.

## Документация

- [PRD.md](PRD.md) — продукт, сценарии и модель данных.
- [ARCHITECTURE.md](ARCHITECTURE.md) — архитектура и структура модулей.
- [DESIGN.md](DESIGN.md) — визуальная система и ограничения дизайна.
- [AGENTS.md](AGENTS.md) — правила работы с проектом.
