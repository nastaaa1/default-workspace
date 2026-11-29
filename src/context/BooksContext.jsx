import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  deleteBook as removeFromStorage,
  loadBooks,
  saveBook as persistBook,
} from '../lib/storage.js';
import { loadAllBookIds, loadCover, saveCover, deleteCover as deleteCoverFromStore, indexCover } from '../lib/cover-store.js';
import { useAuth } from './AuthContext.jsx';

export const STATUS_OPTIONS = [
  { value: 'want', label: 'Хочу прочитать' },
  { value: 'reading', label: 'Читаю' },
  { value: 'read', label: 'Прочитано' },
];

export const STATUS_LABELS = Object.fromEntries(
  STATUS_OPTIONS.map(({ value, label }) => [value, label]),
);

const BooksContext = createContext(null);

// Shared ref для прямой мутации черновиков из BookPage
const sharedDraftsRef = { current: {} };

/**
 * Загружает кастомные обложки из IndexedDB и восстанавливает blob URL
 * для каждой книги в списке. Blob URL document-scoped, поэтому
 * при каждой загрузке страницы их нужно пересоздать.
 * @param {Array} books — текущий список книг.
 * @returns {Promise<Array>} обновлённый список с blob URL.
 */
async function restoreCoverUrls(books) {
  try {
    const bookIds = await loadAllBookIds();
    if (bookIds.length === 0) return books;

    const blobUrls = new Map();
    for (const bookId of bookIds) {
      try {
        const blob = await loadCover(bookId);
        if (blob) {
          blobUrls.set(bookId, URL.createObjectURL(blob));
        }
      } catch {
        // Пропускаем книги с повреждёнными обложками
      }
    }

    if (blobUrls.size === 0) return books;

    return books.map((book) => {
      const url = blobUrls.get(book.id);
      return url ? { ...book, coverUrl: url } : book;
    });
  } catch {
    // IndexedDB недоступен — возвращаем оригинальный список
    return books;
  }
}

function newId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `book-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export function BooksProvider({ children }) {
  const { email: user } = useAuth();
  const userRef = useRef(user);
  userRef.current = user;

  const [books, setBooks] = useState(() => loadBooks(null));
  const booksRef = useRef(books);
  const initializedRef = useRef(false);

  // Фильтр живёт в контексте, чтобы сохраняться при возврате из карточки книги.
  const [filter, setFilter] = useState('all');

  // Поиск по своим книгам тоже живёт в контексте: запрос должен
  // сохраняться при переходе в карточку книги и обратно.
  const [searchQuery, setSearchQuery] = useState('');

  // Черновики — книги которые ещё не в localStorage
  const [drafts, setDrafts] = useState({});
  const draftsRef = sharedDraftsRef;
  draftsRef.current = drafts;

  // Загружаем книги и восстанавливаем кастомные обложки при монтировании
  const restoredBooksRef = useRef([]);

  useEffect(() => {
    let mounted = true;

    const init = async () => {
      const rawBooks = loadBooks(user);
      const restoredBooks = await restoreCoverUrls(rawBooks);
      if (mounted) {
        restoredBooksRef.current = restoredBooks;
        booksRef.current = restoredBooks;
        setBooks(restoredBooks);
        initializedRef.current = true;
      }
    };

    init();

    return () => {
      mounted = false;
      // Освобождаем blob URL при размонтировании
      for (const book of restoredBooksRef.current) {
        if (book.coverUrl?.startsWith('blob:')) {
          URL.revokeObjectURL(book.coverUrl);
        }
      }
    };
  }, []);

  // При смене пользователя загружаем только книги (обложки восстанавливаются при монтировании провайдера).
  // Поиск сбрасываем, чтобы запрос одного пользователя не скрывал книги другого.
  useEffect(() => {
    if (!initializedRef.current) return;
    const next = loadBooks(user);
    booksRef.current = next;
    setBooks(next);
    setSearchQuery('');
  }, [user]);

  const commit = useCallback((nextBooks) => {
    booksRef.current = nextBooks;
    setBooks(nextBooks);
  }, []);

  /**
   * Создаёт черновик книги в состоянии, но не в localStorage.
   * Возвращает объект записи. Идемпотентен по sourceKey.
   */
  const createDraft = useCallback((draft) => {
    if (draft.sourceKey) {
      const existing = Object.values(draftsRef.current).find((b) => b.sourceKey === draft.sourceKey);
      if (existing) return existing;
    }

    const book = {
      id: newId(),
      title: draft.title,
      author: draft.author ?? '',
      year: draft.year ?? null,
      coverUrl: draft.coverUrl ?? null,
      openLibraryCoverUrl: draft.coverUrl?.startsWith('blob:') ? null : draft.coverUrl ?? null,
      status: 'want',
      rating: 0,
      notes: '',
      sourceKey: draft.sourceKey ?? null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    setDrafts((current) => {
      // Используем sourceKey как ключ, если есть; иначе — id книги
      const key = draft.sourceKey ?? book.id;
      if (current[key]) return current;
      return { ...current, [key]: book };
    });
    return book;
  }, []);

  /**
   * Удаляет черновик по sourceKey.
   */
  const removeDraft = useCallback((sourceKey) => {
    setDrafts((current) => {
      const next = { ...current };
      delete next[sourceKey];
      return next;
    });
  }, []);

  /**
   * Сохраняет черновик в localStorage и переносит в основной список.
   * Возвращает сохранённую запись или null.
   */
  const saveDraft = useCallback((sourceKey) => {
    const draft = draftsRef.current[sourceKey];
    if (!draft) return null;

    const saved = persistBook(draft, user);
    setBooks(saved);

    setDrafts((current) => {
      const next = { ...current };
      delete next[sourceKey];
      return next;
    });

    return draft;
  }, [user]);

  const addBook = useCallback(
    (draft) => {
      // Повторное добавление того же издания не создаёт дубль:
      // возвращаем уже сохранённую запись.
      if (draft.sourceKey) {
        const existing = booksRef.current.find((book) => book.sourceKey === draft.sourceKey);
        if (existing) return existing;
      }

      const now = new Date().toISOString();
      const book = {
        id: newId(),
        title: draft.title,
        author: draft.author ?? '',
        year: draft.year ?? null,
        coverUrl: draft.coverUrl ?? null,
        openLibraryCoverUrl: draft.coverUrl?.startsWith('blob:') ? null : draft.coverUrl ?? null,
        status: 'want',
        rating: 0,
        notes: '',
        sourceKey: draft.sourceKey ?? null,
        createdAt: now,
        updatedAt: now,
      };

      commit(persistBook(book, user));
      return book;
    },
    [commit, user],
  );

  const updateBook = useCallback(
    (id, patch) => {
      const existing = booksRef.current.find((book) => book.id === id);
      if (!existing) return null;

      const updated = {
        ...existing,
        ...patch,
        id: existing.id,
        updatedAt: new Date().toISOString(),
      };

      commit(persistBook(updated, user));
      return updated;
    },
    [commit, user],
  );

  const removeBook = useCallback(
    (id) => {
      // Удаляем кастомную обложку из IndexedDB
      deleteCoverFromStore(id);
      commit(removeFromStorage(id, user));
    },
    [commit, user],
  );

  /**
   * Загружает кастомную обложку для книги.
   * @param {string} bookId — уникальный идентификатор книги.
   * @param {File} file — изображение.
   * @returns {Promise<string|null>} blob URL или null при ошибке.
   */
  const uploadCover = useCallback(
    async (bookId, file) => {
      console.log('[uploadCover] start', { bookId, fileName: file.name, fileSize: file.size, fileType: file.type });
      try {
        // 1. Сохраняем blob в IndexedDB
        console.log('[uploadCover] step 1: saveCover');
        await saveCover(bookId, file);
        console.log('[uploadCover] step 1: done');

        // 2. Индексируем bookId (после того как запись точно записана)
        console.log('[uploadCover] step 2: indexCover');
        await indexCover(bookId);
        console.log('[uploadCover] step 2: done');

        // 3. Освобождаем старый blob URL, если был
        const existing = booksRef.current.find((b) => b.id === bookId);
        console.log('[uploadCover] step 3: existing book:', existing ? existing.id : 'not found');
        if (existing?.coverUrl?.startsWith('blob:')) {
          URL.revokeObjectURL(existing.coverUrl);
        }

        // 4. Пересоздаём blob URL и обновляем state
        console.log('[uploadCover] step 4: loadCover');
        const blob = await loadCover(bookId);
        console.log('[uploadCover] step 4: loaded blob:', blob ? blob.size + ' bytes' : 'null');
        if (blob) {
          const blobUrl = URL.createObjectURL(blob);
          const updatedBooks = booksRef.current.map((b) =>
            b.id === bookId ? { ...b, coverUrl: blobUrl } : b,
          );
          commit(updatedBooks);
          console.log('[uploadCover] success');
          return blobUrl;
        }
      } catch (err) {
        console.error('[uploadCover] error:', err);
      }
      console.log('[uploadCover] returning null');
      return null;
    },
    [commit],
  );

  /**
   * Удаляет кастомную обложку и возвращает обложку по умолчанию (из Open Library или заглушку).
   * @param {string} bookId — уникальный идентификатор книги.
   * @param {string} fallbackUrl — URL обложки по умолчанию (или null).
   */
  const removeCover = useCallback(
    (bookId, fallbackUrl) => {
      deleteCoverFromStore(bookId);
      // Освобождаем старый blob URL
      const existing = booksRef.current.find((b) => b.id === bookId);
      if (existing?.coverUrl?.startsWith('blob:')) {
        URL.revokeObjectURL(existing.coverUrl);
      }
      const updatedBooks = booksRef.current.map((b) =>
        b.id === bookId ? { ...b, coverUrl: fallbackUrl } : b,
      );
      commit(updatedBooks);
    },
    [commit],
  );

  const value = useMemo(
    () => ({
      books,
      filter,
      setFilter,
      searchQuery,
      setSearchQuery,
      drafts,
      createDraft,
      removeDraft,
      saveDraft,
      addBook,
      updateBook,
      removeBook,
      uploadCover,
      removeCover,
    }),
    [
      books,
      filter,
      searchQuery,
      drafts,
      createDraft,
      removeDraft,
      saveDraft,
      addBook,
      updateBook,
      removeBook,
      uploadCover,
      removeCover,
    ],
  );

  return <BooksContext.Provider value={value}>{children}</BooksContext.Provider>;
}

export function useBooks() {
  const context = useContext(BooksContext);
  if (!context) {
    throw new Error('useBooks должен вызываться внутри BooksProvider');
  }
  return context;
}

// Ref для прямой мутации черновиков из BookPage (экспортируется для BookPage)
export { sharedDraftsRef as draftsRef };
