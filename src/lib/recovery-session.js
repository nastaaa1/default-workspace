/**
 * Маркер recovery-режима для страницы /reset-password.
 *
 * Обычная авторизованная сессия не должна показывать форму нового пароля.
 * Recovery-режим включается только событием Supabase Auth PASSWORD_RECOVERY
 * и хранится в sessionStorage:
 *
 * - переживает F5 на странице восстановления;
 * - не синхронизируется с другими вкладками;
 * - очищается при выходе, смене пользователя и после успешной смены пароля.
 *
 * Формат маркера версионирован:
 * { version: 1, userId, status: 'active' | 'completed', createdAt, expiresAt }.
 *
 * Ограничения, которые этот модуль не устраняет:
 * - sessionStorage копируется при дублировании вкладки, поэтому дубликат
 *   может получить уже существующий active-маркер до истечения его TTL;
 * - между проверкой isRecoveryActive() и вызовом supabase.auth.updateUser()
 *   остаётся TOCTOU-окно: маркер может истечь, быть очищен или заменён.
 *   Окончательная проверка права на смену пароля остаётся на стороне Supabase;
 * - при недоступном sessionStorage используется in-memory fallback: маркер
 *   живёт только до перезагрузки вкладки.
 */

const STORAGE_KEY = 'reader-diary:password-recovery';
const MARKER_VERSION = 1;
const ACTIVE_TTL_MS = 30 * 60 * 1000;
const COMPLETED_TTL_MS = 10 * 60 * 1000;
const MARKER_KEYS = ['version', 'userId', 'status', 'createdAt', 'expiresAt'];

let memoryMarkerRaw = null;
let preferMemoryFallback = false;
let sessionStorageAccessible = null;

/**
 * Возвращает sessionStorage, если он доступен. При ошибке доступа модуль
 * переключается на in-memory fallback. localStorage намеренно не используется.
 */
function getSessionStorage() {
  if (sessionStorageAccessible === false) return null;

  try {
    if (typeof window === 'undefined' || !window.sessionStorage) {
      sessionStorageAccessible = false;
      return null;
    }

    sessionStorageAccessible = true;
    return window.sessionStorage;
  } catch {
    sessionStorageAccessible = false;
    return null;
  }
}

function readRawMarker() {
  if (preferMemoryFallback) return memoryMarkerRaw;

  const storage = getSessionStorage();
  if (!storage) return memoryMarkerRaw;

  try {
    const raw = storage.getItem(STORAGE_KEY);
    // Держим зеркало в памяти синхронным с доступным sessionStorage.
    memoryMarkerRaw = raw;
    return raw;
  } catch {
    sessionStorageAccessible = false;
    preferMemoryFallback = true;
    return memoryMarkerRaw;
  }
}

function writeRawMarker(raw) {
  // Зеркальная копия в памяти нужна, если запись в sessionStorage недоступна.
  memoryMarkerRaw = raw;

  const storage = getSessionStorage();
  if (!storage) {
    preferMemoryFallback = true;
    return;
  }

  try {
    storage.setItem(STORAGE_KEY, raw);
    preferMemoryFallback = false;
  } catch {
    preferMemoryFallback = true;

    // Если запись не удалась, старый маркер в storage мог бы снова стать
    // видимым после перезагрузки. Пытаемся его удалить.
    try {
      storage.removeItem(STORAGE_KEY);
    } catch {
      // storage недоступен для записи — остаёмся на in-memory fallback.
    }
  }
}

function removeRawMarker() {
  memoryMarkerRaw = null;
  preferMemoryFallback = false;

  const storage = getSessionStorage();
  if (!storage) return;

  try {
    storage.removeItem(STORAGE_KEY);
  } catch {
    sessionStorageAccessible = false;
  }
}

function isValidUserId(value) {
  return typeof value === 'string' && value.length > 0;
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function hasExactMarkerKeys(value) {
  const keys = Object.keys(value);
  if (keys.length !== MARKER_KEYS.length) return false;
  return MARKER_KEYS.every((key) => Object.prototype.hasOwnProperty.call(value, key));
}

/**
 * Проверяет структуру и допустимые границы времени.
 * Истечение срока проверяют readRecoverySession() и isRecoveryActive().
 */
function isValidMarker(value) {
  if (!isPlainObject(value) || !hasExactMarkerKeys(value)) return false;
  if (value.version !== MARKER_VERSION) return false;
  if (!isValidUserId(value.userId)) return false;
  if (value.status !== 'active' && value.status !== 'completed') return false;
  if (!Number.isSafeInteger(value.createdAt) || value.createdAt <= 0) return false;
  if (!Number.isSafeInteger(value.expiresAt) || value.expiresAt <= 0) return false;
  if (value.expiresAt <= value.createdAt) return false;

  const ttl = value.expiresAt - value.createdAt;
  if (ttl > ACTIVE_TTL_MS) return false;
  if (value.status === 'active' && ttl !== ACTIVE_TTL_MS) return false;

  return true;
}

function parseStoredMarker(raw, now) {
  if (typeof raw !== 'string' || raw.length === 0) return null;

  let value;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }

  if (!isValidMarker(value)) return null;

  // Метка из будущего означает повреждение или перевод часов назад.
  if (value.createdAt > now) return null;

  return value;
}

/**
 * Читает маркер. Повреждённый или просроченный маркер удаляется.
 * @returns {{ version: number, userId: string, status: 'active' | 'completed', createdAt: number, expiresAt: number } | null}
 */
export function readRecoverySession() {
  const raw = readRawMarker();
  if (raw === null || raw === undefined) return null;

  const now = Date.now();
  const marker = parseStoredMarker(raw, now);

  if (!marker || marker.expiresAt <= now) {
    removeRawMarker();
    return null;
  }

  return marker;
}

/**
 * Записывает новый маркер recovery-режима.
 * @param {string} userId
 * @param {'active' | 'completed'} [status]
 * @returns {{ version: number, userId: string, status: 'active' | 'completed', createdAt: number, expiresAt: number } | null}
 */
export function writeRecoverySession(userId, status = 'active') {
  if (!isValidUserId(userId)) return null;
  if (status !== 'active' && status !== 'completed') return null;

  const now = Date.now();
  const ttl = status === 'active' ? ACTIVE_TTL_MS : COMPLETED_TTL_MS;
  const marker = {
    version: MARKER_VERSION,
    userId,
    status,
    createdAt: now,
    expiresAt: now + ttl,
  };

  if (!isValidMarker(marker)) return null;

  writeRawMarker(JSON.stringify(marker));
  return marker;
}

/**
 * Помечает recovery-режим завершённым: F5 после смены пароля показывает
 * экран успеха, а не форму повторно.
 *
 * createdAt сохраняется, а expiresAt не выходит за пределы активного TTL,
 * поэтому завершение не продлевает срок recovery-доступа.
 */
export function completeRecoverySession() {
  const current = readRecoverySession();
  if (!current) return null;

  // Повторное завершение идемпотентно и не перезаписывает сроки.
  if (current.status === 'completed') return current;

  const now = Date.now();
  const expiresAt = Math.min(current.expiresAt, now + COMPLETED_TTL_MS);

  if (expiresAt <= now) {
    removeRawMarker();
    return null;
  }

  const marker = {
    version: MARKER_VERSION,
    userId: current.userId,
    status: 'completed',
    createdAt: current.createdAt,
    expiresAt,
  };

  if (!isValidMarker(marker)) {
    removeRawMarker();
    return null;
  }

  writeRawMarker(JSON.stringify(marker));
  return marker;
}

/**
 * Проверяет, разрешает ли маркер смену пароля.
 *
 * Разрешение выдаётся только для status === 'active', только при точном
 * совпадении userId и только до expiresAt. Завершённый маркер и маркер
 * другого пользователя всегда возвращают false.
 *
 * @param {{ version: number, userId: string, status: 'active' | 'completed', createdAt: number, expiresAt: number } | null} marker
 * @param {string | null} userId
 * @returns {boolean}
 */
export function isRecoveryActive(marker, userId) {
  if (!isValidMarker(marker)) return false;
  if (marker.status !== 'active') return false;
  if (!isValidUserId(userId) || marker.userId !== userId) return false;

  const now = Date.now();
  if (marker.createdAt > now) return false;

  return marker.expiresAt > now;
}

/** Полностью очищает recovery-режим, включая in-memory fallback. */
export function clearRecoverySession() {
  removeRawMarker();
}
