import { supabase } from './supabase.js';

const BOOKS_TABLE = 'books';

/**
 * Колонки public.books, которые нужны приложению.
 * user_id намеренно не выбирается и не передаётся: владельца
 * определяет auth.uid() и RLS.
 */
const BOOK_COLUMNS = [
  'id',
  'title',
  'author',
  'year',
  'cover_url',
  'open_library_cover_url',
  'status',
  'rating',
  'notes',
  'source_key',
  'created_at',
  'updated_at',
].join(',');

export const BOOK_STATUSES = ['want', 'reading', 'read'];

/**
 * Имя уникального индекса из supabase/schema.sql.
 * Используется, чтобы отличить дубль source_key от других нарушений 23505.
 */
export const SOURCE_KEY_UNIQUE_CONSTRAINT = 'books_user_id_source_key_uidx';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const BOOKS_ERROR_KINDS = Object.freeze({
  ABORTED: 'aborted',
  NETWORK: 'network',
  DUPLICATE_SOURCE_KEY: 'duplicate_source_key',
  UNIQUE_VIOLATION: 'unique_violation',
  VALIDATION: 'validation',
  INVALID_ID: 'invalid_id',
  INVALID_PAYLOAD: 'invalid_payload',
  EMPTY_UPDATE: 'empty_update',
  NOT_FOUND: 'not_found',
  ACCESS_DENIED: 'access_denied',
  SESSION_EXPIRED: 'session_expired',
  INVALID_REFERENCE: 'invalid_reference',
  UNKNOWN: 'unknown',
});

export const BOOKS_ERROR_MESSAGES = Object.freeze({
  [BOOKS_ERROR_KINDS.ABORTED]: 'Запрос отменён.',
  [BOOKS_ERROR_KINDS.NETWORK]: 'Не удалось связаться с сервером. Проверьте соединение.',
  [BOOKS_ERROR_KINDS.DUPLICATE_SOURCE_KEY]: 'Эта книга уже есть в дневнике.',
  [BOOKS_ERROR_KINDS.UNIQUE_VIOLATION]: 'Запись с такими данными уже существует.',
  [BOOKS_ERROR_KINDS.VALIDATION]: 'Проверьте введённые данные книги.',
  [BOOKS_ERROR_KINDS.INVALID_ID]: 'Некорректный идентификатор книги.',
  [BOOKS_ERROR_KINDS.INVALID_PAYLOAD]: 'Некорректные данные книги.',
  [BOOKS_ERROR_KINDS.EMPTY_UPDATE]: 'Нет данных для сохранения.',
  [BOOKS_ERROR_KINDS.NOT_FOUND]: 'Книга не найдена или уже удалена.',
  [BOOKS_ERROR_KINDS.ACCESS_DENIED]: 'Нет доступа к этой книге.',
  [BOOKS_ERROR_KINDS.SESSION_EXPIRED]: 'Сессия истекла. Войдите снова.',
  [BOOKS_ERROR_KINDS.INVALID_REFERENCE]: 'Пользователь сессии не найден. Войдите снова.',
  [BOOKS_ERROR_KINDS.UNKNOWN]: 'Не удалось выполнить операцию с книгой.',
});

/**
 * Ошибка слоя книг с машиночитаемой причиной.
 * kind — одно из BOOKS_ERROR_KINDS; остальные поля помогают диагностике,
 * но не должны показываться пользователю напрямую.
 */
export class BooksApiError extends Error {
  constructor(kind, message, options = {}) {
    super(message || BOOKS_ERROR_MESSAGES[kind] || BOOKS_ERROR_MESSAGES.unknown);
    this.name = 'BooksApiError';
    this.kind = kind;
    this.postgresCode = options.postgresCode ?? null;
    this.constraint = options.constraint ?? null;
    this.status = options.status ?? null;
    this.operation = options.operation ?? null;
    this.cause = options.cause;
  }
}

function hasOwn(object, key) {
  return Object.prototype.hasOwnProperty.call(object, key);
}

function asString(value, fallback = '') {
  return typeof value === 'string' ? value : fallback;
}

function toYear(value) {
  return Number.isInteger(value) && value > 0 ? value : null;
}

function toRating(value) {
  return Number.isInteger(value) && value >= 0 && value <= 5 ? value : 0;
}

function toStatus(value) {
  return BOOK_STATUSES.includes(value) ? value : 'want';
}

function toDateString(value) {
  if (typeof value === 'string' && !Number.isNaN(Date.parse(value))) {
    return value;
  }
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString();
  }
  return new Date().toISOString();
}

/**
 * Пустая строка и строка из пробелов не должны попадать в source_key:
 * схема разрешает null, но запрещает пустую строку после btrim().
 */
export function normalizeSourceKey(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

function isBlobUrl(value) {
  return typeof value === 'string' && value.trim().toLowerCase().startsWith('blob:');
}

/**
 * Возвращает URL, который можно хранить в Supabase.
 * blob: — временный document-scoped URL из IndexedDB, его нельзя сохранять.
 */
function toExternalUrl(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (trimmed === '' || isBlobUrl(trimmed)) return null;
  return trimmed;
}

function requireUuid(value) {
  const id = typeof value === 'string' ? value.trim() : '';
  if (!UUID_PATTERN.test(id)) {
    throw new BooksApiError(
      BOOKS_ERROR_KINDS.INVALID_ID,
      BOOKS_ERROR_MESSAGES[BOOKS_ERROR_KINDS.INVALID_ID],
    );
  }
  return id;
}

/**
 * Преобразует строку public.books в объект Book приложения.
 * Все внешние значения приводятся к тем же типам, что и normalizeBook
 * в storage.js: год > 0 или null, рейтинг 0–5, допустимый статус.
 */
export function rowToBook(row) {
  if (!row || typeof row !== 'object') {
    throw new BooksApiError(
      BOOKS_ERROR_KINDS.INVALID_PAYLOAD,
      BOOKS_ERROR_MESSAGES[BOOKS_ERROR_KINDS.INVALID_PAYLOAD],
    );
  }

  const coverUrl = toExternalUrl(row.cover_url);
  const openLibraryCoverUrl =
    toExternalUrl(row.open_library_cover_url) ?? coverUrl;

  return {
    id: asString(row.id),
    title: asString(row.title),
    author: asString(row.author),
    year: toYear(row.year),
    coverUrl,
    openLibraryCoverUrl,
    status: toStatus(row.status),
    rating: toRating(row.rating),
    notes: asString(row.notes),
    sourceKey: normalizeSourceKey(row.source_key),
    createdAt: toDateString(row.created_at),
    updatedAt: toDateString(row.updated_at),
  };
}

/**
 * Payload для INSERT.
 * - id передаётся явно, чтобы совпадал с ключом обложки в IndexedDB;
 * - user_id не передаётся — его выставит DEFAULT auth.uid();
 * - created_at/updated_at не передаются — их выставит сервер;
 * - blob: URL отбрасывается, внешний URL обложки сохраняется.
 */
export function bookToInsertPayload(book) {
  if (!book || typeof book !== 'object' || Array.isArray(book)) {
    throw new BooksApiError(
      BOOKS_ERROR_KINDS.INVALID_PAYLOAD,
      BOOKS_ERROR_MESSAGES[BOOKS_ERROR_KINDS.INVALID_PAYLOAD],
    );
  }

  const title = asString(book.title);
  if (title.trim() === '') {
    throw new BooksApiError(
      BOOKS_ERROR_KINDS.VALIDATION,
      'Название книги не может быть пустым.',
    );
  }

  const externalCover = toExternalUrl(book.coverUrl);
  const externalOpenLibraryCover = toExternalUrl(book.openLibraryCoverUrl);

  return {
    id: requireUuid(book.id),
    title,
    author: asString(book.author),
    year: toYear(book.year),
    cover_url: externalCover ?? externalOpenLibraryCover ?? null,
    open_library_cover_url: externalOpenLibraryCover ?? externalCover ?? null,
    status: toStatus(book.status),
    rating: toRating(book.rating),
    notes: asString(book.notes),
    source_key: normalizeSourceKey(book.sourceKey),
  };
}

/**
 * Payload для UPDATE. Включает только явно переданные поля.
 * blob: URL пропускается, чтобы не затереть корректный внешний URL.
 * user_id, id, created_at и updated_at не передаются.
 */
export function bookToUpdatePayload(patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
    throw new BooksApiError(
      BOOKS_ERROR_KINDS.INVALID_PAYLOAD,
      BOOKS_ERROR_MESSAGES[BOOKS_ERROR_KINDS.INVALID_PAYLOAD],
    );
  }

  const payload = {};

  if (hasOwn(patch, 'title')) {
    const title = asString(patch.title);
    if (title.trim() === '') {
      throw new BooksApiError(
        BOOKS_ERROR_KINDS.VALIDATION,
        'Название книги не может быть пустым.',
      );
    }
    payload.title = title;
  }

  if (hasOwn(patch, 'author')) {
    payload.author = asString(patch.author);
  }

  if (hasOwn(patch, 'year')) {
    payload.year = toYear(patch.year);
  }

  if (hasOwn(patch, 'status')) {
    payload.status = toStatus(patch.status);
  }

  if (hasOwn(patch, 'rating')) {
    payload.rating = toRating(patch.rating);
  }

  if (hasOwn(patch, 'notes')) {
    payload.notes = asString(patch.notes);
  }

  if (hasOwn(patch, 'sourceKey')) {
    payload.source_key = normalizeSourceKey(patch.sourceKey);
  }

  if (hasOwn(patch, 'coverUrl')) {
    if (isBlobUrl(patch.coverUrl)) {
      // Кастомная обложка живёт в IndexedDB; cover_url в БД не трогаем.
    } else if (patch.coverUrl === null) {
      payload.cover_url = null;
    } else if (typeof patch.coverUrl === 'string') {
      const trimmed = patch.coverUrl.trim();
      payload.cover_url = trimmed === '' ? null : trimmed;
    }
  }

  if (hasOwn(patch, 'openLibraryCoverUrl')) {
    if (isBlobUrl(patch.openLibraryCoverUrl)) {
      // Некорректный blob: не затираем сохранённый внешний URL.
    } else if (patch.openLibraryCoverUrl === null) {
      payload.open_library_cover_url = null;
    } else if (typeof patch.openLibraryCoverUrl === 'string') {
      const trimmed = patch.openLibraryCoverUrl.trim();
      payload.open_library_cover_url = trimmed === '' ? null : trimmed;
    }
  }

  if (Object.keys(payload).length === 0) {
    throw new BooksApiError(
      BOOKS_ERROR_KINDS.EMPTY_UPDATE,
      BOOKS_ERROR_MESSAGES[BOOKS_ERROR_KINDS.EMPTY_UPDATE],
    );
  }

  return payload;
}

function isAbortError(error) {
  return (
    error?.name === 'AbortError' ||
    error?.code === 'ABORT_ERR' ||
    /abort/i.test(String(error?.message ?? ''))
  );
}

function isNetworkError(error) {
  if (error instanceof TypeError) return true;
  return /failed to fetch|networkerror|network error|load failed|fetch failed/i.test(
    String(error?.message ?? ''),
  );
}

/**
 * Достаёт имя ограничения из ответа PostgREST/PostgreSQL.
 * Для 23505 это позволяет отличить books_user_id_source_key_uidx
 * от конфликта первичного ключа или другого уникального индекса.
 */
export function getErrorConstraint(error) {
  if (error?.constraint && typeof error.constraint === 'string') {
    return error.constraint;
  }

  const text = `${error?.message ?? ''} ${error?.details ?? ''}`;
  const match =
    text.match(/unique constraint\s+"([^"]+)"/i) ||
    text.match(/check constraint\s+"([^"]+)"/i) ||
    text.match(/constraint\s+"([^"]+)"/i);

  return match ? match[1] : null;
}

/**
 * Приводит любую ошибку Supabase/PostgREST/сети к BooksApiError.
 * Вызывающий код должен ориентироваться на error.kind.
 */
export function toBooksApiError(error, context = {}) {
  if (error instanceof BooksApiError) return error;

  const postgresCode = typeof error?.code === 'string' ? error.code : null;
  const status = typeof error?.status === 'number' ? error.status : null;
  const constraint = getErrorConstraint(error);
  const message = String(error?.message ?? '');
  const base = {
    postgresCode,
    constraint,
    status,
    operation: context.operation ?? null,
    cause: error,
  };

  if (isAbortError(error)) {
    return new BooksApiError(
      BOOKS_ERROR_KINDS.ABORTED,
      BOOKS_ERROR_MESSAGES[BOOKS_ERROR_KINDS.ABORTED],
      base,
    );
  }

  if (isNetworkError(error)) {
    return new BooksApiError(
      BOOKS_ERROR_KINDS.NETWORK,
      BOOKS_ERROR_MESSAGES[BOOKS_ERROR_KINDS.NETWORK],
      base,
    );
  }

  if (
    postgresCode === 'PGRST301' ||
    postgresCode === 'PGRST302' ||
    status === 401 ||
    /jwt (expired|invalid)|invalid jwt/i.test(message)
  ) {
    return new BooksApiError(
      BOOKS_ERROR_KINDS.SESSION_EXPIRED,
      BOOKS_ERROR_MESSAGES[BOOKS_ERROR_KINDS.SESSION_EXPIRED],
      base,
    );
  }

  if (postgresCode === '42501' || status === 403) {
    return new BooksApiError(
      BOOKS_ERROR_KINDS.ACCESS_DENIED,
      BOOKS_ERROR_MESSAGES[BOOKS_ERROR_KINDS.ACCESS_DENIED],
      base,
    );
  }

  if (postgresCode === '23505') {
    if (constraint === SOURCE_KEY_UNIQUE_CONSTRAINT) {
      return new BooksApiError(
        BOOKS_ERROR_KINDS.DUPLICATE_SOURCE_KEY,
        BOOKS_ERROR_MESSAGES[BOOKS_ERROR_KINDS.DUPLICATE_SOURCE_KEY],
        base,
      );
    }

    // Другой unique-конфликт: не выдаём его за дубль source_key.
    return new BooksApiError(
      BOOKS_ERROR_KINDS.UNIQUE_VIOLATION,
      BOOKS_ERROR_MESSAGES[BOOKS_ERROR_KINDS.UNIQUE_VIOLATION],
      base,
    );
  }

  if (postgresCode === '23503') {
    return new BooksApiError(
      BOOKS_ERROR_KINDS.INVALID_REFERENCE,
      BOOKS_ERROR_MESSAGES[BOOKS_ERROR_KINDS.INVALID_REFERENCE],
      base,
    );
  }

  if (postgresCode === '23514' || postgresCode === '23502' || postgresCode === '22001') {
    return new BooksApiError(
      BOOKS_ERROR_KINDS.VALIDATION,
      BOOKS_ERROR_MESSAGES[BOOKS_ERROR_KINDS.VALIDATION],
      base,
    );
  }

  if (postgresCode === '22P02') {
    return new BooksApiError(
      BOOKS_ERROR_KINDS.INVALID_ID,
      BOOKS_ERROR_MESSAGES[BOOKS_ERROR_KINDS.INVALID_ID],
      base,
    );
  }

  if (postgresCode === 'PGRST116') {
    return new BooksApiError(
      BOOKS_ERROR_KINDS.NOT_FOUND,
      BOOKS_ERROR_MESSAGES[BOOKS_ERROR_KINDS.NOT_FOUND],
      base,
    );
  }

  return new BooksApiError(
    BOOKS_ERROR_KINDS.UNKNOWN,
    BOOKS_ERROR_MESSAGES[BOOKS_ERROR_KINDS.UNKNOWN],
    base,
  );
}

/**
 * true только для конфликта уникального индекса source_key.
 * Остальные 23505 (например, books_pkey) сюда не попадают.
 */
export function isDuplicateSourceKeyError(error) {
  if (error instanceof BooksApiError) {
    return error.kind === BOOKS_ERROR_KINDS.DUPLICATE_SOURCE_KEY;
  }

  return (
    error?.code === '23505' &&
    getErrorConstraint(error) === SOURCE_KEY_UNIQUE_CONSTRAINT
  );
}

export function isAbortedBooksError(error) {
  return (
    error instanceof BooksApiError && error.kind === BOOKS_ERROR_KINDS.ABORTED
  );
}

/**
 * Русский текст для пользователя. Исходное сообщение Supabase не раскрывается.
 */
export function getBooksErrorMessage(error) {
  const kind =
    typeof error === 'string'
      ? error
      : error instanceof BooksApiError
        ? error.kind
        : toBooksApiError(error).kind;

  return BOOKS_ERROR_MESSAGES[kind] ?? BOOKS_ERROR_MESSAGES.unknown;
}

async function execute(query, context = {}) {
  try {
    const { data, error } = await query;
    if (error) {
      throw toBooksApiError(error, context);
    }
    return data;
  } catch (error) {
    if (error instanceof BooksApiError) throw error;
    throw toBooksApiError(error, context);
  }
}

/**
 * Загружает все книги текущего пользователя.
 * RLS сама ограничивает выборку строками user_id = auth.uid().
 * Порядок сохранён как в localStorage: старые сначала, новые в конце.
 */
export async function fetchBooks({ signal } = {}) {
  let query = supabase
    .from(BOOKS_TABLE)
    .select(BOOK_COLUMNS)
    .order('created_at', { ascending: true })
    .order('id', { ascending: true });

  if (signal) {
    query = query.abortSignal(signal);
  }

  const data = await execute(query, { operation: 'fetch' });
  return Array.isArray(data) ? data.map(rowToBook) : [];
}

/**
 * Создаёт книгу. Даты и user_id выставляет сервер.
 * @returns {Promise<object>} сохранённая книга в camelCase.
 */
export async function createBook(book) {
  const payload = bookToInsertPayload(book);
  const query = supabase
    .from(BOOKS_TABLE)
    .insert(payload)
    .select(BOOK_COLUMNS)
    .single();

  const data = await execute(query, {
    operation: 'create',
  });

  return rowToBook(data);
}

/**
 * Обновляет только переданные поля. updated_at обновляет trigger на сервере.
 * @returns {Promise<object>} актуальная книга из ответа Supabase.
 */
export async function updateBook(id, patch) {
  const safeId = requireUuid(id);
  const payload = bookToUpdatePayload(patch);

  const query = supabase
    .from(BOOKS_TABLE)
    .update(payload)
    .eq('id', safeId)
    .select(BOOK_COLUMNS)
    .maybeSingle();

  const data = await execute(query, {
    operation: 'update',
  });

  if (!data) {
    throw new BooksApiError(
      BOOKS_ERROR_KINDS.NOT_FOUND,
      BOOKS_ERROR_MESSAGES[BOOKS_ERROR_KINDS.NOT_FOUND],
      { operation: 'update' },
    );
  }

  return rowToBook(data);
}

/**
 * Удаляет книгу. Если RLS не вернула строку, считаем книгу ненайденной.
 * Обложка в IndexedDB удаляется отдельно, вызывающим кодом.
 */
export async function deleteBook(id) {
  const safeId = requireUuid(id);

  const query = supabase
    .from(BOOKS_TABLE)
    .delete()
    .eq('id', safeId)
    .select('id');

  const data = await execute(query, {
    operation: 'delete',
  });

  if (!Array.isArray(data) || data.length === 0) {
    throw new BooksApiError(
      BOOKS_ERROR_KINDS.NOT_FOUND,
      BOOKS_ERROR_MESSAGES[BOOKS_ERROR_KINDS.NOT_FOUND],
      { operation: 'delete' },
    );
  }

  return true;
}
