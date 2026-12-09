# План: регистрация и восстановление пароля

**Дата:** 2026-12-01
**Статус:** регистрация, подтверждение email и восстановление пароля реализованы. `/register`, `/auth/callback` и форма запроса письма добавлены; отдельный маршрут `/forgot-password` не создавался — запрос письма доступен на `/login` и на экране недействительной recovery-ссылки.
**Ветка:** `feature/supabase-integration`
**Связь:** [PRD.md](PRD.md), [ARCHITECTURE.md](ARCHITECTURE.md), [AGENTS.md](AGENTS.md)

## Цель

Добавить самостоятельную регистрацию по email и паролю, подтверждение email и восстановление пароля через Supabase Auth.

**Согласованные ограничения**

- Существующая авторизация, `public.books`, RLS, `BooksContext` и `books-api.js` сохраняются. Меняются только auth-модули и интерфейс новых сценариев.
- Схема `supabase/schema.sql` не меняется: у `books.user_id` уже есть `default auth.uid()`.
- Настройки Supabase Dashboard агент не меняет. Список проверок передаётся пользователю.
- Работа только в ветке `feature/supabase-integration`; без коммитов, push и новых веток.
- Реализация идёт этапами: план этапа → изменения → `pnpm build` → отчёт → ожидание проверки.

## Маршруты

| Маршрут | Доступ | Назначение |
|---|---|---|
| `/login` | публичный; авторизованный → `/` | Вход, ссылки на регистрацию и сброс пароля |
| `/register` | публичный; авторизованный → `/` | Регистрация email + пароль |
| `/forgot-password` | публичный; авторизованный → `/` | Запрос письма для восстановления |
| `/reset-password` | публичный, но форма только в recovery-режиме | Новый пароль |
| `/auth/callback` | публичный | Завершение подтверждения email |
| `/`, `/search`, `/book/:id` | защищённые | Без изменений |
| `*` | защищённый | Без изменений |

> Фактическое состояние на 2026-12-09: реализованы `/login` (включая форму запроса письма), `/register`, `/auth/callback` и `/reset-password`. Отдельный `/forgot-password` не создавался: запрос письма встроен в `/login` и на экран недействительной recovery-ссылки.

## Регистрация

1. `/register`: email, пароль, повтор пароля.
2. Валидация: корректный email, пароль не короче 8 символов, пароли совпадают.
3. `supabase.auth.signUp({ email, password, options: { emailRedirectTo: origin + '/auth/callback' } })`.
4. Confirm email включён: `session === null` → экран «Проверьте почту» и повторная отправка с кулдауном 60 секунд.
5. Confirm email выключен: возвращается сессия → сразу `/`.
6. Существующий email при включённом подтверждении: Supabase возвращает обфусцированного пользователя. Показываем тот же нейтральный экран, существование аккаунта не раскрываем.
7. Ошибки `user_already_exists`, `weak_password`, rate limit и сеть переводятся в русские тексты без исходного сообщения Supabase.

## Подтверждение email

1. Письмо **Confirm signup** содержит `{{ .ConfirmationURL }}`.
2. Supabase редиректит на `/auth/callback`; клиент работает в `implicit`-режиме, `detectSessionInUrl` разбирает токены и создаёт сессию.
3. `/auth/callback` после инициализации:
   - сессия есть → «Email подтверждён» и кнопка в дневник;
   - сессия есть, но в URL ошибка → сообщение об истёкшей/использованной ссылке;
   - сессии нет → сообщение об ошибке и ссылки на вход/регистрацию.
4. Вход до подтверждения даёт `email_not_confirmed`; на `/login` показывается кнопка повторной отправки письма.
5. Повторное открытие использованной ссылки не создаёт новую сессию и показывает понятное сообщение.

## Запрос восстановления пароля

1. `/forgot-password`: email → `supabase.auth.resetPasswordForEmail(email, { redirectTo: origin + '/reset-password' })`.
2. При успехе всегда нейтральный текст: «Если аккаунт с таким email существует, письмо отправлено».
3. Несуществующий email не раскрывается.
4. Rate limit и сетевые ошибки показываются отдельно.
5. Повторная отправка — с кулдауном 60 секунд.

## Новый пароль и `PASSWORD_RECOVERY`

Обычная авторизованная сессия **не даёт** права показывать форму нового пароля. Recovery-режим определяется событием Supabase Auth `PASSWORD_RECOVERY`.

### Маркер recovery-режима

- Ключ `sessionStorage`: `reader-diary:password-recovery`.
- Значение: `{ version: 1, userId, status: 'active' | 'completed', createdAt, expiresAt }`.
- `sessionStorage` выбран намеренно: маркер живёт в пределах вкладки, переживает F5 и не синхронизируется с другими вкладками.
- TTL активного маркера — 30 минут; завершённого — не больше 10 минут и не больше исходного срока. Просроченный или повреждённый маркер удаляется.
- Маркер привязан к `userId`: при смене пользователя он очищается.
- При выходе маркер очищается.
- После успешной смены пароля статус меняется на `completed`, чтобы F5 показывал экран успеха, а не форму повторно. Завершение не продлевает исходный TTL.

### Установка маркера

1. Единственный источник recovery-режима — подтверждённое событие Supabase Auth `PASSWORD_RECOVERY`.
2. `src/lib/recovery-signal.js` создаёт одну singleton-подписку `onAuthStateChange` при загрузке приложения, до монтирования React. Он синхронно записывает `active`-маркер, очищает его при `SIGNED_OUT` и при смене пользователя.
3. URL не активирует recovery: параметры `type=recovery` и `access_token` не проверяются и не создают маркер. Обычная авторизованная сессия и F5 без recovery-события маркер не создают.
4. Если событие пришло до подписки React, `subscribeToRecoverySignal()` при подписке сразу передаёт текущий маркер из `sessionStorage` (replay), поэтому событие не теряется.
5. События `SIGNED_IN`, `INITIAL_SESSION`, `TOKEN_REFRESHED`, `USER_UPDATED` того же пользователя не сбрасывают маркер: это нужно для F5, когда Supabase восстанавливает сессию. При другом `userId` маркер предыдущего пользователя очищается синхронно.
6. Пока идёт инициализация и один тик после неё, `recoveryChecked === false`; страница показывает «Проверяем ссылку…» и не делает преждевременный вывод.

### Поведение страницы `/reset-password`

| Ситуация | Маркер | Поведение |
|---|---|---|
| Первый переход по ссылке | появляется `active` | «Проверяем ссылку…» → форма нового пароля |
| F5 на странице восстановления | `active` сохраняется в `sessionStorage` | Форма остаётся, повторный клик по письму не нужен |
| Повторное открытие использованной ссылки в новой вкладке | маркера нет | «Ссылка недействительна или уже использована» + запрос нового письма |
| Повторное открытие использованной ссылки в той же вкладке, где уже открыта форма | `active` | Форма остаётся + предупреждение «Ссылка уже использована, можно продолжить в этой вкладке» |
| Прямой заход при обычной авторизованной сессии | маркера нет | Формы нет, сообщение об истёкшей ссылке |
| Нет сессии | маркера нет или он очищен | Сообщение об истёкшей ссылке |
| Маркер другого пользователя | очищается | Сообщение об истёкшей ссылке |
| Пароль успешно изменён | `completed` | Экран «Пароль изменён»; F5 сохраняет экран успеха |
| Выход из аккаунта | очищается | Recovery-режим завершён |

### Смена пароля

1. `supabase.auth.updateUser({ password })` — только при `active`-маркере и наличии сессии.
2. Ошибки: `weak_password`, `same_password`, `session_not_found`, `reauthentication_needed`, rate limit, сеть.
3. Успех: маркер `completed`, экран успеха, кнопка «Перейти в дневник». Сессия сохраняется.
4. Ограничение: после успешной смены пароля другие вкладки не получают отдельного уведомления; они используют текущую сессию до выхода/истечения.

### Безопасность

- Форма не показывается по одной лишь обычной сессии.
- Маркер нельзя получить, просто открыв `/reset-password`.
- URL с `type=recovery` и/или `access_token` не активирует recovery-режим.
- Маркер другого пользователя не виден даже между сменой сессии и очисткой состояния.
- Ссылка одноразовая; повторное открытие не выдаёт новый recovery-доступ.
- Исходные сообщения Supabase, токены и пароли не логируются.

## Файлы

### Новые

| Файл | Назначение |
|---|---|
| `src/lib/recovery-session.js` | sessionStorage-маркер recovery-режима, TTL, завершение и очистка |
| `src/lib/recovery-signal.js` | Ранняя singleton-подписка на `PASSWORD_RECOVERY`, запись/очистка маркера, replay для React |
| `src/components/RegisterPage.jsx` | `/register` |
| `src/components/AuthCallbackPage.jsx` | `/auth/callback` |
| `src/components/ForgotPasswordPage.jsx` | `/forgot-password` |
| `src/components/ResetPasswordPage.jsx` | `/reset-password` |
| `src/components/PasswordResetRequestForm.jsx` | Форма запроса письма на `/login` и на экране недействительной recovery-ссылки |
| `PLAN-2026-12-01-registration-password-reset.md` | Этот план |

> Фактически созданы `recovery-session.js`, `recovery-signal.js`, `ResetPasswordPage.jsx`, `PasswordResetRequestForm.jsx`, `RegisterPage.jsx` и `AuthCallbackPage.jsx`. Отдельный `ForgotPasswordPage.jsx` не создавался: форма запроса письма используется на `/login` и на экране недействительной recovery-ссылки.

### Изменяемые

| Файл | Изменение |
|---|---|
| `src/lib/auth.js` | Пароль, redirect URL, новые коды ошибок, чтение ошибок из URL |
| `src/context/AuthContext.jsx` | `register`, `resendConfirmation`, `requestPasswordReset`, `updatePassword`, состояние recovery, подписка на `recovery-signal` |
| `src/main.jsx` | Ранний side-effect import `recovery-signal.js` до React и остальных auth-подписок |
| `src/App.jsx` | Новые публичные маршруты |
| `src/components/LoginPage.jsx` | Ссылки на регистрацию/сброс, повторная отправка подтверждения |
| `src/styles.css` | Стили auth-ссылок, сообщений и состояний |
| `PRD.md`, `ARCHITECTURE.md`, `AGENTS.md` | Актуализация после реализации |

### Не меняются

`src/lib/supabase.js`, `src/context/BooksContext.jsx`, `src/lib/books-api.js`, `src/lib/cover-store.js`, страницы и компоненты книг, `supabase/schema.sql`, RLS, `.env.local`.

## Настройки Supabase Dashboard

Выполняет пользователь отдельно; агент настройки не меняет.

| Раздел | Проверить / изменить |
|---|---|
| Authentication → Providers → Email | Провайдер включён; **Confirm email** включён |
| Authentication → Settings | Разрешена регистрация новых пользователей |
| Authentication → Settings | Минимальная длина пароля — 8 |
| Authentication → Settings | Email enumeration protection включена |
| Authentication → Settings | Secure password change / reauthentication не требует старого пароля для recovery-потока |
| Authentication → Settings | Срок жизни Email OTP зафиксирован |
| Authentication → URL Configuration | Site URL: `http://127.0.0.1:5173` |
| Authentication → URL Configuration | Redirect URLs: `http://127.0.0.1:5173/**` и `http://localhost:5173/**` (оба локальных адреса), позже production-домен |
| Authentication → Emails | Шаблоны Confirm signup и Reset password на русском, ссылка `{{ .ConfirmationURL }}` |
| Authentication → Emails → SMTP | Для тестов допустим встроенный SMTP; для production нужен свой |
| Authentication → Rate Limits | Проверить лимит отправки писем |
| Attack Protection | CAPTCHA выключена либо интеграция отдельно согласована |
| Logs → Auth | Использовать для диагностики |

## Тестирование

### Регистрация и подтверждение

1. Новый email → экран «Проверьте почту», сессии нет.
2. Вход до подтверждения → `email_not_confirmed` + повторная отправка.
3. Ссылка из письма → `/auth/callback` → успех → пустая библиотека.
4. Повторная ссылка → сообщение об использованной ссылке.
5. Существующий email → нейтральный ответ, второй пользователь не создаётся.
6. Валидация email/пароля/повтора.
7. Rate limit.

### Восстановление пароля

8. Известный email → нейтральный успех, письмо приходит.
9. Неизвестный email → тот же ответ, письма нет.
10. Ссылка → `/reset-password` → форма только в recovery-режиме.
11. F5 на форме → форма сохраняется.
12. Повторное открытие ссылки в новой вкладке → отказ.
13. Прямой заход при обычной сессии → формы нет.
14. Смена пароля → старый не работает, новый работает, книги на месте.
15. Слабый/совпадающий пароль → ошибка.
16. Истёкшая/использованная ссылка → запрос новой.
17. Сброс второго аккаунта не влияет на первый.

### Регрессия

- `pnpm build`.
- Два существующих аккаунта входят, книги видны, RLS изолирует данные.
- F5 сохраняет сессию; выход → `/login`; защищённые маршруты без сессии → `/login`.
- Новый пользователь создаёт книгу с корректным `user_id`.
- Ключи `reader-diary:*` не изменились.
- Консоль без email/паролей/токенов.
- Мобильная ширина и DESIGN.md без нарушений.

## Этапы

1. **Auth-основа.** `auth.js`, `recovery-session.js`, `AuthContext`: новые методы, `PASSWORD_RECOVERY`, маркер. Затем `recovery-signal.js` и удаление URL-признака recovery. Без UI и маршрутов. Проверка `pnpm build`.
2. **Регистрация и подтверждение.** `/register`, `/auth/callback`, маршруты, стили, ссылки на `/login`. Проверка сборки.
3. **Восстановление.** `/forgot-password`, `/reset-password`, recovery-состояния, стили. Проверка сборки.
4. **Login и документация.** Повторная отправка подтверждения, финальная регрессия, PRD/ARCHITECTURE/AGENTS. Проверка сборки.

После каждого этапа — отчёт и остановка до проверки пользователем.

## Ход работы

### 2026-12-01 — этап 1

**Статус:** выполнен, ожидает проверки.

- План обновлён с учётом `PASSWORD_RECOVERY`.
- `src/lib/auth.js`: `MIN_PASSWORD_LENGTH`, `isValidPassword`, `getAuthRedirectUrl`, расширенный `getAuthErrorMessage`, чтение/очистка auth-ошибок из URL, признак recovery-редиректа (позже удалён на этапе 2).
- `src/lib/recovery-session.js`: sessionStorage-маркер `reader-diary:password-recovery`, TTL 30 минут, статусы `active` / `completed`, привязка к `userId`, очистка.
- `src/context/AuthContext.jsx`: обработка `PASSWORD_RECOVERY`, `recoverySession`, `recoveryChecked`, страховочный признак recovery-редиректа (позже удалён на этапе 2), методы `register`, `resendConfirmation`, `requestPasswordReset`, `updatePassword`, `completePasswordRecovery`, `clearPasswordRecovery`. `login` дополнительно возвращает `code`; выход очищает recovery-маркер.
- UI и маршруты не добавлялись.
- `pnpm build` — успешно (591.82 kB JS, предупреждение о размере чанка прежнее).

### 2026-12-02 — этап 2, надёжная обработка `PASSWORD_RECOVERY`

**Статус:** выполнен, принят.

- Добавлен `src/lib/recovery-signal.js`: одна singleton-подписка на `supabase.auth.onAuthStateChange`, синхронная запись `active`-маркера только по `PASSWORD_RECOVERY`, очистка по `SIGNED_OUT` и при смене `userId`, replay текущего маркера для поздних React-подписчиков, изоляция ошибок подписчиков, unsubscribe и очистка при HMR.
- `src/main.jsx`: статический side-effect import `./lib/recovery-signal.js` до React и остальных импортов приложения.
- `src/context/AuthContext.jsx`: удалён URL-fallback и запись маркера из React-обработчика; подключён `subscribeToRecoverySignal` с unsubscribe; маркер, отдаваемый наружу, дополнительно сверяется с текущим `userId`, чтобы чужой маркер не был виден даже на промежуточном рендере.
- `src/lib/auth.js`: удалена неиспользуемая `readRecoveryRedirectHint`; обработка auth-ошибок и redirect URL не менялась.
- `src/lib/recovery-session.js`, `src/lib/supabase.js`, `src/App.jsx`, книги, маршруты, Dashboard и зависимости не менялись.
- Логика `recovery-signal.js` проверена отдельным Node-тестом со стабом Supabase Auth: обычные события не создают маркер; `PASSWORD_RECOVERY` создаёт; F5-события того же пользователя сохраняют маркер; смена пользователя и `SIGNED_OUT` очищают; replay, unsubscribe и изоляция ошибок работают.
- Статическая проверка: в `src` не осталось `readRecoveryRedirectHint`, `RECOVERY_REDIRECT_HINT` и URL-активации recovery.
- `pnpm build` — успешно (593.34 kB JS, предупреждение о размере чанка прежнее).
- Браузерные сценарии с реальным recovery-письмом и Supabase Dashboard не проверялись: для этого нужен интерфейс `/reset-password` и отдельное разрешение.

### 2026-12-02 — этап 3, безопасная смена пароля

**Статус:** выполнен, ожидает проверки.

- `src/context/AuthContext.jsx`: `updatePassword()` защищена:
  - in-flight lock через `useRef`, устанавливается синхронно до первого `await`, снимается в `finally`;
  - проверка `isValidPassword()` до сетевого запроса;
  - ранняя проверка `readRecoverySession()` + `isRecoveryActive(..., userId)`;
  - серверная проверка пользователя через `supabase.auth.getUser()`;
  - повторное чтение маркера и `isRecoveryActive(..., serverUserId)` непосредственно перед `updateUser()`, без `await` между проверкой и вызовом;
  - сверка `data.user.id` из ответа `updateUser()` с `serverUserId`;
  - `completeRecoverySession()` вызывается только после подтверждённого успеха; `recoverySessionState` получает `completed` либо `null`, старый `active`-маркер наружу не возвращается;
  - ошибки не вызывают `clearRecoverySession()` и не завершают recovery; `signOut()` после успеха не выполняется.
- Синхронизация сессии: дополнительный `getSession()` не добавлен. Существующий синхронный обработчик `onAuthStateChange` обновляет `session` по `USER_UPDATED`; recovery по этому событию не завершается.
- `src/lib/auth.js`: добавлены `RECOVERY_REQUIRED_ERROR`, `SESSION_INVALID_ERROR`, `PASSWORD_UPDATE_IN_PROGRESS_ERROR`, `SESSION_CHANGED_ERROR`; коды `recovery_required`, `session_invalid`, `password_update_in_progress`, `session_changed`; маппинг `AuthSessionMissingError`, `user_not_found`, `bad_jwt`, `invalid_jwt`, `session_expired`, `reauthentication_not_valid`. Сетевые ошибки (`AuthRetryableFetchError`) отличаются от ошибок сессии; произвольные исключения не выдаются за сетевые.
- Проверки:
  - `pnpm build` — успешно (595.17 kB JS, предупреждение о размере чанка прежнее);
  - в `src` только один фактический вызов `supabase.auth.updateUser()` — внутри `updatePassword()`;
  - Node-проверка чистых функций `auth.js`: 22/22 (валидация пароля, коды и сообщения, сеть, rate limit, отсутствие утечки исходного сообщения);
  - Node-проверка примитивов recovery-маркера: 9/9 (нет маркера, active для владельца, отказ другому пользователю, completed не активен, очистка);
  - статически подтверждено: без recovery-маркера функция возвращает `recovery_required` до `getUser()`/`updateUser()`; lock исключает параллельный вызов; ошибки не завершают recovery; успех даёт `completed` или `null`; `USER_UPDATED` не завершает recovery.
- Не проверялись в браузере: реальный recovery-редирект, фактическая смена пароля, `weak_password`/`same_password`/`reauthentication_needed`/rate limit от Supabase, параллельные вызовы в двух вкладках, поведение `USER_UPDATED` с реальным Promise. Для этого нужны `/reset-password`, реальное письмо и Dashboard; UI в этом этапе не создавался.
- Остаточные ограничения: клиентский `sessionStorage`-маркер не является границей безопасности и может быть подделан или скопирован; `updateUser()` принимает любую действительную сессию, поэтому прямой вызов Supabase API минует приложение; сохраняются TOCTOU между последней проверкой и запросом, риск смены пользователя во время запроса, неоднозначность сетевой ошибки после фактической смены пароля и отсутствие межвкладочного lock. Полноценная серверная защита требует отдельного backend-эндпоинта или настройки Supabase.

### 2026-12-02 — этап 3, интерфейс `/reset-password`

**Статус:** выполнен, ожидает проверки.

- Создан `src/components/ResetPasswordPage.jsx`:
  - состояние `checking` → `form` → `success` / `unavailable`;
  - форма показывается только при `recoveryChecked`, подтверждённой сессии и активном recovery-маркере текущего пользователя;
  - обычная авторизованная сессия без маркера форму не получает;
  - поля «Новый пароль» и «Повторите новый пароль», проверка через `isValidPassword()` и сравнение значений;
  - отправка только через `updatePassword()` из `AuthContext`; прямых вызовов `supabase.auth.updateUser()` и импорта `supabase.js` на странице нет;
  - повторная отправка блокируется синхронным `submittingRef` и состоянием `submitting`, дополнительно действует lock внутри `updatePassword()`;
  - после успеха показывается «Пароль изменён» независимо от того, удалось ли сохранить `completed`-маркер (`localSuccess` приоритетнее контекстного маркера);
  - при сетевой ошибке, `weak_password`, `same_password` и rate limit форма остаётся и повторная попытка разрешена;
  - при `recovery_required` показывается сообщение о недействительной/истёкшей ссылке и кнопка «Вернуться ко входу» на `/login`;
  - при `session_invalid` / `session_changed` показывается состояние «Сессия истекла» с той же кнопкой;
  - TTL маркера отслеживается локальным таймером по `expiresAt`, состояние также пересчитывается по `visibilitychange` при возвращении вкладки из фона;
  - ошибки из URL (`otp_expired`, `access_denied`) читаются существующими `readAuthRedirectError()` / `clearAuthRedirectErrorFromUrl()`.
- `src/App.jsx`: добавлен публичный маршрут `/reset-password` до catch-all `*`.
- `src/styles.css`: добавлен только `.auth-actions` для вертикальных кнопок в состояниях успеха/недоступности.
- `AuthContext.jsx`, `auth.js`, `recovery-session.js`, `recovery-signal.js`, `supabase.js`, схема Supabase, RLS, книги и зависимости не менялись.
- Проверки:
  - `pnpm build` — успешно (601.06 kB JS, 14.02 kB CSS; предупреждение о размере JS-чанка прежнее);
  - статически подтверждено: на странице нет `supabase`/`updateUser`, вызов только `updatePassword()`; маршрут публичный и расположен до `*`; форма не рендерится без активного маркера; есть защита от повторной отправки и локальный успех.
- Не проверялись в браузере: реальный recovery-редирект и письмо, фактическая смена пароля, истечение TTL в открытой вкладке, `weak_password` / `same_password` / `reauthentication_needed` / rate limit от Supabase, сетевая ошибка после фактической смены пароля, поведение при возвращении вкладки из фона. Для этих сценариев нужны реальное письмо, настроенный Supabase Dashboard и отдельная проверка.
- Остаточные риски: клиентский маркер не является границей безопасности; при потере сети после успешного `updateUser()` возможна неоднозначность; `completed`-маркер живёт ограниченное время, поэтому после перезагрузки позже TTL экран успеха сменится на сообщение об истёкшей ссылке; для обычной авторизованной сессии кнопка ведёт на `/login`, который существующим `LoginPage` перенаправляет авторизованного пользователя в дневник.

### 2026-12-03 — запрос письма и недействительная recovery-сессия

**Статус:** выполнен.

- `src/components/PasswordResetRequestForm.jsx`: общая форма запроса письма. Использует только `requestPasswordReset()` из `AuthContext`, валидирует email, показывает нейтральный успех и ошибки, блокирует повторную отправку на время запроса.
- `src/components/LoginPage.jsx`: добавлена ссылка «Забыли пароль?» и переключение на форму запроса письма с подстановкой введённого email. Успешный вход не менялся.
- `src/components/ResetPasswordPage.jsx`:
  - экран недействительной/истёкшей recovery-ссылки теперь показывает форму запроса нового письма;
  - session-коды `session_not_found`, `refresh_token_not_found`, `session_expired`, `user_not_found`, `bad_jwt`, `invalid_jwt` вместе с `session_invalid` / `session_changed` переводятся в терминальное состояние «Сессия истекла»;
  - recovery-маркер очищается только при подтверждённом `recovery_required`, недействительной/истёкшей сессии или смене пользователя; сеть, rate limit и `weak_password` его не очищают;
  - при повторном открытии использованной ссылки в той же вкладке форма остаётся, но показывается предупреждение.
- `src/styles.css`: добавлен только `.auth-warning`.
- Успешная логика `updatePassword()` в `AuthContext` не менялась.
- Проверки:
  - `pnpm build` — успешно (604.34 kB JS, 14.10 kB CSS; предупреждение о размере JS-чанка прежнее);
  - статически подтверждено: в компонентах нет прямых вызовов Supabase; запрос письма идёт только через `requestPasswordReset()`; смена пароля — только через `updatePassword()`.
- Не проверялись в браузере: реальное письмо, переход по recovery-ссылке и фактическая смена пароля. Для этого нужны почтовый ящик и настройки Supabase Dashboard.

### 2026-12-09 — регистрация и `/auth/callback`

**Статус:** выполнен.

- `src/components/RegisterPage.jsx`:
  - email, пароль, повтор пароля; локальная проверка через `isValidEmail()` / `isValidPassword()` и сравнение значений;
  - регистрация только через `register()` из `AuthContext`;
  - при `needsEmailConfirmation` — экран «Проверьте почту», существование аккаунта не раскрывается; коды `user_already_exists` / `email_exists` ведут на тот же экран;
  - повторная отправка через `resendConfirmation()` с кулдауном 60 секунд и синхронной защитой от двойного клика;
  - при выключенном Confirm email и созданной сессии — переход на `/`;
  - ссылка «Войти» на `/login`; авторизованный пользователь перенаправляется на `/`.
- `src/components/AuthCallbackPage.jsx`:
  - ждёт завершения `initializing`; ошибки URL читает и очищает через `readAuthRedirectError()` / `clearAuthRedirectErrorFromUrl()`;
  - при сессии без ошибки — «Email подтверждён» и переход в дневник;
  - при ошибке или отсутствии сессии — сообщение и ссылки на `/login` и `/register`;
  - прямых обращений к Supabase нет.
- `src/App.jsx`: добавлены `/register` и `/auth/callback`; callback объявлен вне `RootLayout`, чтобы recovery-маркер не перехватывал подтверждение.
- `src/components/LoginPage.jsx`: добавлена ссылка «Зарегистрироваться».
- `AuthContext.jsx`, `auth.js`, recovery-модули, `supabase.js`, схема, RLS и `.env` не менялись.
- Проверки:
  - `pnpm build` — успешно (612.76 kB JS, 14.10 kB CSS; предупреждение о размере JS-чанка прежнее);
  - `git diff --check` — без ошибок;
  - статически: в новых компонентах нет `supabase`/`signUp`/`signIn`; регистрация только через `register()`, повторная отправка только через `resendConfirmation()`;
  - в браузере: рендер и валидация `/register`, ссылка с `/login`, состояния `/auth/callback` без сессии и с `?error_code=otp_expired` (ошибка показана, параметр очищен), успешное состояние при существующей сессии; консоль без ошибок.
- Не проверялись в браузере: реальная регистрация и отправка письма, переход по настоящей ссылке, кулдаун 60 секунд, Confirm email выключен, rate limit и сетевые ошибки Supabase. Нужны почтовый ящик и настройки Dashboard.
