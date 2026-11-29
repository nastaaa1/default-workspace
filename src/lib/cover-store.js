const DB_NAME = 'reader-diary-covers';
const DB_COVERS_STORE = 'covers';
const DB_INDEX_STORE = 'index';
const DB_VERSION = 1;

/**
 * Открывает IndexedDB хранилище для кастомных обложек.
 * DB_STORE — бинарные blob-обложки по bookId.
 * INDEX_STORE — простой список bookId для быстрого восстановления blob URL на старте.
 */
function openDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains(DB_COVERS_STORE)) {
        const store = db.createObjectStore(DB_COVERS_STORE, { keyPath: 'bookId' });
        store.createIndex('bookId', 'bookId', { unique: true });
      }
      if (!db.objectStoreNames.contains(DB_INDEX_STORE)) {
        const indexStore = db.createObjectStore(DB_INDEX_STORE, { keyPath: 'bookId' });
        indexStore.createIndex('bookId', 'bookId', { unique: true });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/**
 * Сохраняет обложку для книги.
 * @param {string} bookId — уникальный идентификатор книги.
 * @param {Blob} blob — изображение.
 */
export async function saveCover(bookId, blob) {
  console.log('[saveCover] start', { bookId, blobSize: blob.size });
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(DB_COVERS_STORE, 'readwrite');
    const store = tx.objectStore(DB_COVERS_STORE);
    try {
      store.put({ bookId, blob });
      tx.oncomplete = () => {
        console.log('[saveCover] oncomplete');
        resolve();
      };
      tx.onerror = () => {
        console.error('[saveCover] onerror:', tx.error);
        reject(tx.error);
      };
    } catch (err) {
      console.error('[saveCover] sync error:', err);
      reject(err);
    }
  });
}

/**
 * Сохраняет bookId в индексном хранилище (отдельная транзакция).
 * Вызывается ПОСЛЕ saveCover, когда запись точно записана.
 * @param {string} bookId
 */
export async function indexCover(bookId) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(DB_INDEX_STORE, 'readwrite');
    const store = tx.objectStore(DB_INDEX_STORE);
    store.put({ bookId });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/**
 * Загружает обложку для книги.
 * @param {string} bookId — уникальный идентификатор книги.
 * @returns {Promise<Blob|null>}
 */
export async function loadCover(bookId) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(DB_COVERS_STORE, 'readonly');
    const store = tx.objectStore(DB_COVERS_STORE);
    const request = store.get(bookId);
    request.onsuccess = () => resolve(request.result?.blob ?? null);
    request.onerror = () => reject(request.error);
  });
}

/**
 * Удаляет обложку для книги.
 * @param {string} bookId — уникальный идентификатор книги.
 */
export async function deleteCover(bookId) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([DB_COVERS_STORE, DB_INDEX_STORE], 'readwrite');
    tx.objectStore(DB_COVERS_STORE).delete(bookId);
    tx.objectStore(DB_INDEX_STORE).delete(bookId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/**
 * Проверяет, есть ли кастомная обложка для книги.
 * @param {string} bookId — уникальный идентификатор книги.
 * @returns {Promise<boolean>}
 */
export async function hasCover(bookId) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(DB_COVERS_STORE, 'readonly');
    const store = tx.objectStore(DB_COVERS_STORE);
    const request = store.get(bookId);
    request.onsuccess = () => resolve(!!request.result);
    request.onerror = () => reject(request.error);
  });
}

/**
 * Удаляет все кастомные обложки (очистка хранилища).
 */
export async function clearAllCovers() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([DB_COVERS_STORE, DB_INDEX_STORE], 'readwrite');
    tx.objectStore(DB_COVERS_STORE).clear();
    tx.objectStore(DB_INDEX_STORE).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/**
 * Загружает все bookId, для которых есть кастомные обложки.
 * @returns {Promise<string[]>}
 */
export async function loadAllBookIds() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(DB_INDEX_STORE, 'readonly');
    const store = tx.objectStore(DB_INDEX_STORE);
    const request = store.getAll();
    request.onsuccess = () => resolve((request.result || []).map((entry) => entry.bookId));
    request.onerror = () => reject(request.error);
  });
}
