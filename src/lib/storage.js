export const STORAGE_KEY = 'reader-diary:v1';
export const USER_STORAGE_KEY_PREFIX = 'reader-diary:user:';

export const STATUSES = ['want', 'reading', 'read'];

/**
 * Возвращает ключ localStorage для пользователя.
 * Если user пустой — используется базовый ключ (для обратной совместимости).
 */
export function getUserStorageKey(user) {
  if (!user) return STORAGE_KEY;
  return `${USER_STORAGE_KEY_PREFIX}${user}:${STORAGE_KEY}`;
}

const DATE_FALLBACK = () => new Date().toISOString();

function asString(value, fallback = '') {
  return typeof value === 'string' ? value : fallback;
}

function asYear(value) {
  return Number.isInteger(value) && value > 0 ? value : null;
}

function asRating(value) {
  return Number.isInteger(value) && value >= 0 && value <= 5 ? value : 0;
}

function asDate(value) {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? value : DATE_FALLBACK();
}

/**
 * Приводит запись из localStorage к ожидаемой форме.
 * Возвращает null, если запись восстановить нельзя.
 */
function normalizeBook(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (typeof raw.id !== 'string' || raw.id === '') return null;
  if (typeof raw.title !== 'string' || raw.title.trim() === '') return null;

  return {
    id: raw.id,
    title: raw.title,
    author: asString(raw.author),
    year: asYear(raw.year),
    coverUrl: typeof raw.coverUrl === 'string' && raw.coverUrl !== '' ? raw.coverUrl : null,
    openLibraryCoverUrl:
      typeof raw.openLibraryCoverUrl === 'string' && raw.openLibraryCoverUrl !== ''
        ? raw.openLibraryCoverUrl
        : (typeof raw.coverUrl === 'string' && raw.coverUrl !== '' ? raw.coverUrl : null),
    status: STATUSES.includes(raw.status) ? raw.status : 'want',
    rating: asRating(raw.rating),
    notes: asString(raw.notes),
    sourceKey: typeof raw.sourceKey === 'string' && raw.sourceKey !== '' ? raw.sourceKey : null,
    createdAt: asDate(raw.createdAt),
    updatedAt: asDate(raw.updatedAt),
  };
}

/**
 * Читает все записи. Битый или отсутствующий JSON — пустой список.
 * @param {string | null} [user] — email пользователя для уникального ключа.
 */
export function loadBooks(user) {
  const key = getUserStorageKey(user);
  let raw = null;
  try {
    raw = window.localStorage.getItem(key);
  } catch (error) {
    console.error('localStorage недоступен', error);
    return [];
  }

  if (!raw) return [];

  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map(normalizeBook).filter(Boolean);
  } catch (error) {
    console.warn('Не удалось разобрать данные дневника, начинаю с пустого списка', error);
    return [];
  }
}

function writeBooks(books, user) {
  try {
    const key = getUserStorageKey(user);
    window.localStorage.setItem(key, JSON.stringify(books));
  } catch (error) {
    console.error('Не удалось сохранить данные дневника', error);
    throw error;
  }
  return books;
}

/**
 * Добавляет новую запись или обновляет существующую по id.
 * Возвращает актуальный список записей.
 * @param {object} book — объект книги.
 * @param {string | null} [user] — email пользователя.
 */
export function saveBook(book, user) {
  const books = loadBooks(user);
  const exists = books.some((item) => item.id === book.id);
  const next = exists
    ? books.map((item) => (item.id === book.id ? book : item))
    : [...books, book];

  return writeBooks(next, user);
}

/**
 * Удаляет запись по id. Возвращает актуальный список записей.
 * @param {string} id — id книги.
 * @param {string | null} [user] — email пользователя.
 */
export function deleteBook(id, user) {
  return writeBooks(loadBooks(user).filter((item) => item.id !== id), user);
}
