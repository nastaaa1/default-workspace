begin;

-- ============================================================================
-- «Дневник читателя» — схема public.books для Supabase
-- ----------------------------------------------------------------------------
-- Что делает скрипт:
--   1. Создаёт таблицу public.books (поля повторяют модель книги из PRD.md).
--   2. Добавляет ограничения целостности и индексы.
--   3. Создаёт trigger, который обновляет updated_at при каждом UPDATE.
--   4. Включает RLS и четыре политики: select / insert / update / delete.
--      Все политики разрешают доступ только к строкам, где user_id = auth.uid()
--      (в политиках используется (select auth.uid()) — рекомендованная форма).
--
-- Скрипт идемпотентен для повторного создания отсутствующих объектов:
-- повторный запуск не создаёт дубликаты таблицы, индексов, триггера и политик.
-- Это не миграция: новые колонки в уже существующую таблицу не добавляются.
--
-- ВНИМАНИЕ: скрипт только подготовлен. Он НЕ выполняется автоматически —
-- запускать вручную в Supabase → SQL Editor.
--
-- Соответствие полям приложения (src/lib/books-api.js):
--   cover_url              <- coverUrl
--   open_library_cover_url <- openLibraryCoverUrl
--   source_key             <- sourceKey
--   created_at             <- createdAt
--   updated_at             <- updatedAt
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Таблица
-- ----------------------------------------------------------------------------
create table if not exists public.books (
  id                     uuid primary key default gen_random_uuid(),
  user_id                uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title                  text not null,
  author                 text not null default '',
  year                   integer,
  cover_url              text,
  open_library_cover_url text,
  status                 text not null default 'want',
  rating                 smallint not null default 0,
  notes                  text not null default '',
  source_key             text,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),

  constraint books_title_not_blank
    check (length(btrim(title)) > 0),
  constraint books_year_positive
    check (year is null or year > 0),
  constraint books_status_allowed
    check (status in ('want', 'reading', 'read')),
  constraint books_rating_range
    check (rating between 0 and 5),
  constraint books_source_key_not_blank
    check (source_key is null or length(btrim(source_key)) > 0)
);

comment on table public.books is
  'Книги пользователя. Доступ ограничен RLS: только собственные записи.';
comment on column public.books.user_id is
  'Владелец записи; совпадает с auth.uid().';
comment on column public.books.status is
  'Статус чтения: want | reading | read.';
comment on column public.books.rating is
  'Оценка 0–5; 0 означает «без оценки».';
comment on column public.books.source_key is
  'Ключ источника (например, /works/OL...W) для защиты от дублей.';
comment on column public.books.cover_url is
  'URL обложки (кастомные обложки хранятся отдельно, в Storage).';
comment on column public.books.open_library_cover_url is
  'Оригинальный URL обложки Open Library (fallback).';

-- ----------------------------------------------------------------------------
-- 2. Индексы
-- ----------------------------------------------------------------------------
-- Основная выборка: все книги пользователя.
create index if not exists books_user_id_idx
  on public.books (user_id);

-- Фильтр по статусу в рамках пользователя.
create index if not exists books_user_id_status_idx
  on public.books (user_id, status);

-- Стабильная сортировка по возрастанию created_at: сначала старые (id — tie-breaker).
create index if not exists books_user_id_created_at_id_idx
  on public.books (user_id, created_at, id);

-- Идемпотентность addBook по sourceKey: один источник — одна книга у пользователя.
create unique index if not exists books_user_id_source_key_uidx
  on public.books (user_id, source_key)
  where source_key is not null;

-- ----------------------------------------------------------------------------
-- 3. Trigger updated_at
-- ----------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

comment on function public.set_updated_at() is
  'Проставляет updated_at = now() перед UPDATE.';

do $$
begin
  if not exists (
    select 1
    from pg_trigger
    where tgname = 'books_set_updated_at'
      and tgrelid = 'public.books'::regclass
  ) then
    create trigger books_set_updated_at
      before update on public.books
      for each row
      execute function public.set_updated_at();
  end if;
end;
$$;

-- ----------------------------------------------------------------------------
-- 4. RLS
-- ----------------------------------------------------------------------------
alter table public.books enable row level security;

-- Доступ только авторизованным; анонимный ключ не читает и не пишет.
revoke all on table public.books from public, anon, authenticated;

grant usage on schema public to authenticated;
grant select, insert, update, delete on table public.books to authenticated;

-- SELECT: только свои записи.
do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'books'
      and policyname = 'books_select_own'
  ) then
    create policy books_select_own
      on public.books
      for select
      to authenticated
      using ((select auth.uid()) = user_id);
  end if;
end;
$$;

-- INSERT: user_id обязан совпадать с текущим пользователем.
do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'books'
      and policyname = 'books_insert_own'
  ) then
    create policy books_insert_own
      on public.books
      for insert
      to authenticated
      with check ((select auth.uid()) = user_id);
  end if;
end;
$$;

-- UPDATE: можно менять только свои строки и нельзя «переписать» user_id.
do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'books'
      and policyname = 'books_update_own'
  ) then
    create policy books_update_own
      on public.books
      for update
      to authenticated
      using ((select auth.uid()) = user_id)
      with check ((select auth.uid()) = user_id);
  end if;
end;
$$;

-- DELETE: только свои записи.
do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'books'
      and policyname = 'books_delete_own'
  ) then
    create policy books_delete_own
      on public.books
      for delete
      to authenticated
      using ((select auth.uid()) = user_id);
  end if;
end;
$$;

commit;
