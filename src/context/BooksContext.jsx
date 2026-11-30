import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  createBook as createBookRequest,
  deleteBook as deleteBookRequest,
  fetchBooks,
  getBooksErrorMessage,
  isAbortedBooksError,
  updateBook as updateBookRequest,
} from '../lib/books-api.js';
import {
  deleteCover as deleteCoverFromStore,
  indexCover,
  loadAllBookIds,
  loadCover,
  saveCover,
} from '../lib/cover-store.js';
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

// Shared ref для прямой мутации черновиков из BookPage.
const sharedDraftsRef = { current: {} };

const EMPTY_DRAFTS = Object.freeze({});

function isBlobUrl(value) {
  return typeof value === 'string' && value.startsWith('blob:');
}

function hasOwn(object, key) {
  return Boolean(object) && Object.prototype.hasOwnProperty.call(object, key);
}

function revokeCoverUrl(url) {
  if (isBlobUrl(url)) {
    URL.revokeObjectURL(url);
  }
}

function revokeBookCoverUrls(books) {
  for (const book of books ?? []) {
    revokeCoverUrl(book?.coverUrl);
  }
}

/**
 * Возвращает валидный UUID. Supabase-колонка id имеет тип uuid,
 * поэтому fallback тоже должен быть UUID, а не произвольной строкой.
 */
function newId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }

  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let index = 0; index < bytes.length; index += 1) {
      bytes[index] = Math.floor(Math.random() * 256);
    }
  }

  // RFC 4122 version 4.
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;

  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join('-');
}

/**
 * Восстанавливает кастомные обложки из IndexedDB только для книг,
 * которые реально есть в текущем списке. Старые обложки legacy-книг
 * не загружаются и не создают лишние blob URL.
 */
async function restoreCoverUrls(books) {
  if (!Array.isArray(books) || books.length === 0) return books;

  try {
    const wantedIds = new Set(books.map((book) => book.id));
    const indexedIds = await loadAllBookIds();
    const bookIds = indexedIds.filter((bookId) => wantedIds.has(bookId));
    if (bookIds.length === 0) return books;

    const blobUrls = new Map();
    for (const bookId of bookIds) {
      try {
        const blob = await loadCover(bookId);
        if (blob) {
          blobUrls.set(bookId, URL.createObjectURL(blob));
        }
      } catch {
        // Пропускаем книги с повреждёнными обложками.
      }
    }

    if (blobUrls.size === 0) return books;

    return books.map((book) => {
      const url = blobUrls.get(book.id);
      return url ? { ...book, coverUrl: url } : book;
    });
  } catch {
    // IndexedDB недоступен — возвращаем оригинальный список.
    return books;
  }
}

function mergeDraftValues(draft, values) {
  if (!values || typeof values !== 'object') return draft;

  const next = { ...draft };
  if (values.status !== undefined) next.status = values.status;
  if (values.rating !== undefined) next.rating = values.rating;
  if (values.notes !== undefined) next.notes = values.notes;
  return next;
}

/**
 * Сервер не хранит blob URL. Но пока книга открыта в этой вкладке,
 * кастомная обложка из IndexedDB должна остаться видимой.
 */
function withInMemoryCover(book, source) {
  return isBlobUrl(source?.coverUrl) ? { ...book, coverUrl: source.coverUrl } : book;
}

export function BooksProvider({ children }) {
  const { userId } = useAuth();
  const userRef = useRef(userId);
  userRef.current = userId;

  const [books, setBooks] = useState([]);
  const booksRef = useRef([]);

  // loadedUserId — для какого пользователя загружен текущий books.
  // Пока он не совпадает с userId, наружу отдаётся пустой список.
  const [loadedUserId, setLoadedUserId] = useState(null);
  const loadedUserIdRef = useRef(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [reloadToken, setReloadToken] = useState(0);

  // Номер изменения данных: защищает от применения устаревшего снимка
  // fetchBooks, если во время загрузки книга уже была создана/изменена/удалена.
  const dataVersionRef = useRef(0);

  // Фильтр и поиск живут в контексте, чтобы сохраняться при возврате из карточки.
  const [filter, setFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Черновики существуют только в памяти и никогда не пишутся в localStorage.
  const [drafts, setDrafts] = useState({});
  const [draftsOwnerUserId, setDraftsOwnerUserId] = useState(null);
  const draftsOwnerRef = useRef(null);
  const draftsRef = sharedDraftsRef;

  const applyBooksForOwner = useCallback((nextBooks, ownerUserId) => {
    if (!ownerUserId) return false;
    if (userRef.current !== ownerUserId) return false;
    if (loadedUserIdRef.current !== ownerUserId) return false;

    booksRef.current = nextBooks;
    setBooks(nextBooks);
    return true;
  }, []);

  const removeDraftInMemory = useCallback((key) => {
    const current = draftsRef.current;
    if (!hasOwn(current, key)) return null;

    const draft = current[key];
    const next = { ...current };
    delete next[key];
    draftsRef.current = next;
    setDrafts(next);
    return draft;
  }, []);

  // Загрузка книг при входе, смене пользователя и повторной попытке.
  // Сброс фильтра, поиска и черновиков выполняется только при смене владельца.
  useEffect(() => {
    const currentUserId = userId;
    const controller = new AbortController();
    let cancelled = false;

    const resetForUserSwitch = () => {
      revokeBookCoverUrls(booksRef.current);
      booksRef.current = [];
      setBooks([]);
      loadedUserIdRef.current = null;
      setLoadedUserId(null);
      setError('');

      draftsRef.current = {};
      draftsOwnerRef.current = null;
      setDrafts({});
      setDraftsOwnerUserId(null);

      setFilter('all');
      setSearchQuery('');
    };

    if (!currentUserId) {
      resetForUserSwitch();
      setLoading(false);
      return () => {
        cancelled = true;
        controller.abort();
      };
    }

    if (loadedUserIdRef.current !== currentUserId) {
      resetForUserSwitch();
    }

    setLoading(true);
    setError('');
    const fetchVersion = dataVersionRef.current;

    fetchBooks({ signal: controller.signal })
      .then(restoreCoverUrls)
      .then((restored) => {
        if (cancelled || userRef.current !== currentUserId) {
          revokeBookCoverUrls(restored);
          return;
        }

        // Во время загрузки данные уже изменились — этот снимок устарел.
        if (dataVersionRef.current !== fetchVersion) {
          revokeBookCoverUrls(restored);
          setReloadToken((value) => value + 1);
          return;
        }

        const previous = booksRef.current;
        booksRef.current = restored;
        setBooks(restored);
        loadedUserIdRef.current = currentUserId;
        setLoadedUserId(currentUserId);
        setError('');
        revokeBookCoverUrls(previous);
      })
      .catch((fetchError) => {
        if (cancelled || isAbortedBooksError(fetchError)) return;
        if (userRef.current !== currentUserId) return;

        if (dataVersionRef.current !== fetchVersion) {
          setReloadToken((value) => value + 1);
          return;
        }

        // При первой загрузке старые книги не должны остаться на экране.
        if (loadedUserIdRef.current !== currentUserId) {
          revokeBookCoverUrls(booksRef.current);
          booksRef.current = [];
          setBooks([]);
        }

        loadedUserIdRef.current = currentUserId;
        setLoadedUserId(currentUserId);
        setError(getBooksErrorMessage(fetchError));
      })
      .finally(() => {
        if (cancelled || userRef.current !== currentUserId) return;
        setLoading(false);
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [userId, reloadToken]);

  // Освобождаем blob URL при размонтировании провайдера.
  useEffect(
    () => () => {
      revokeBookCoverUrls(booksRef.current);
    },
    [],
  );

  const reloadBooks = useCallback(() => {
    setReloadToken((value) => value + 1);
  }, []);

  /**
   * Создаёт черновик книги в памяти. В localStorage и Supabase ничего не пишет.
   * Идемпотентен по sourceKey.
   */
  const createDraft = useCallback((draft) => {
    const ownerUserId = userRef.current;
    let current = draftsRef.current;

    // Не смешиваем черновики разных аккаунтов.
    if (draftsOwnerRef.current !== ownerUserId) {
      current = {};
      draftsOwnerRef.current = ownerUserId;
      setDraftsOwnerUserId(ownerUserId);
    }

    if (draft.sourceKey) {
      const existing = Object.values(current).find(
        (book) => book.sourceKey === draft.sourceKey,
      );
      if (existing) return existing;
    }

    const now = new Date().toISOString();
    const book = {
      id: newId(),
      title: draft.title,
      author: draft.author ?? '',
      year: draft.year ?? null,
      coverUrl: draft.coverUrl ?? null,
      openLibraryCoverUrl: isBlobUrl(draft.coverUrl) ? null : (draft.coverUrl ?? null),
      status: 'want',
      rating: 0,
      notes: '',
      sourceKey: draft.sourceKey ?? null,
      createdAt: now,
      updatedAt: now,
    };

    const key = draft.sourceKey ?? book.id;
    if (current[key]) return current[key];

    const next = { ...current, [key]: book };
    draftsRef.current = next;
    setDrafts(next);
    return book;
  }, []);

  /**
   * Удаляет черновик при отказе от сохранения.
   * Кастомная обложка черновика удаляется из IndexedDB независимо
   * от результата навигации. Ошибка очистки не пробрасывается.
   */
  const removeDraft = useCallback(async (key) => {
    const draft = draftsRef.current[key];
    if (!draft) return false;

    const next = { ...draftsRef.current };
    delete next[key];
    draftsRef.current = next;
    setDrafts(next);

    revokeCoverUrl(draft.coverUrl);

    try {
      await deleteCoverFromStore(draft.id);
    } catch (coverError) {
      console.warn('[books] Не удалось удалить обложку черновика', coverError);
    }

    return true;
  }, []);

  /**
   * Сохраняет черновик в Supabase. При ошибке черновик и локальный
   * список остаются без изменений. Обложка черновика не удаляется:
   * она нужна для повторной попытки.
   */
  const saveDraft = useCallback(
    async (sourceKey, values) => {
      const ownerUserId = userRef.current;
      if (draftsOwnerRef.current !== ownerUserId) return null;

      const draft = draftsRef.current[sourceKey];
      if (!draft) return null;

      const draftToSave = mergeDraftValues(draft, values);
      const created = await createBookRequest(draftToSave);
      const saved = withInMemoryCover(created, draftToSave);

      if (userRef.current === ownerUserId) {
        dataVersionRef.current += 1;
        removeDraftInMemory(sourceKey);
        applyBooksForOwner([...booksRef.current, saved], ownerUserId);
      }

      return saved;
    },
    [applyBooksForOwner, removeDraftInMemory],
  );

  /**
   * Прямое добавление книги без черновика. Оставлено для совместимости API.
   * При ошибке состояние не меняется.
   */
  const addBook = useCallback(
    async (draft) => {
      const ownerUserId = userRef.current;
      const canUseCurrentBooks = loadedUserIdRef.current === ownerUserId;

      if (draft.sourceKey && canUseCurrentBooks) {
        const existing = booksRef.current.find(
          (book) => book.sourceKey === draft.sourceKey,
        );
        if (existing) return existing;
      }

      const now = new Date().toISOString();
      const book = {
        id: newId(),
        title: draft.title,
        author: draft.author ?? '',
        year: draft.year ?? null,
        coverUrl: draft.coverUrl ?? null,
        openLibraryCoverUrl: isBlobUrl(draft.coverUrl) ? null : (draft.coverUrl ?? null),
        status: 'want',
        rating: 0,
        notes: '',
        sourceKey: draft.sourceKey ?? null,
        createdAt: now,
        updatedAt: now,
      };

      const created = await createBookRequest(book);
      const saved = withInMemoryCover(created, book);

      if (userRef.current === ownerUserId) {
        dataVersionRef.current += 1;
        applyBooksForOwner([...booksRef.current, saved], ownerUserId);
      }

      return saved;
    },
    [applyBooksForOwner],
  );

  /**
   * Обновляет книгу в Supabase. Локальный список меняется только
   * после успешного ответа сервера.
   */
  const updateBook = useCallback(
    async (id, patch) => {
      const ownerUserId = userRef.current;
      const canUseCurrentBooks = loadedUserIdRef.current === ownerUserId;
      const currentBook = canUseCurrentBooks
        ? booksRef.current.find((book) => book.id === id)
        : null;

      // Сохраняем прежнее поведение: неизвестный id не обновляется.
      if (!currentBook) return null;

      const updated = await updateBookRequest(id, patch);

      if (userRef.current !== ownerUserId) return updated;

      const hasCoverPatch = hasOwn(patch, 'coverUrl');
      const patchCoverIsBlob = isBlobUrl(patch?.coverUrl);
      const keepInMemoryCover =
        isBlobUrl(currentBook.coverUrl) && (!hasCoverPatch || patchCoverIsBlob);
      const nextBook = keepInMemoryCover
        ? { ...updated, coverUrl: currentBook.coverUrl }
        : updated;

      dataVersionRef.current += 1;
      applyBooksForOwner(
        booksRef.current.map((book) => (book.id === id ? nextBook : book)),
        ownerUserId,
      );

      return nextBook;
    },
    [applyBooksForOwner],
  );

  /**
   * Удаляет книгу в Supabase. Удаление обложки из IndexedDB —
   * независимая операция: её ошибка не отменяет успешное удаление книги.
   */
  const removeBook = useCallback(
    async (id) => {
      const ownerUserId = userRef.current;
      const canUseCurrentBooks = loadedUserIdRef.current === ownerUserId;
      const removedBook = canUseCurrentBooks
        ? booksRef.current.find((book) => book.id === id)
        : null;

      await deleteBookRequest(id);

      if (userRef.current === ownerUserId) {
        dataVersionRef.current += 1;

        if (loadedUserIdRef.current === ownerUserId) {
          applyBooksForOwner(
            booksRef.current.filter((book) => book.id !== id),
            ownerUserId,
          );
        }
      }

      revokeCoverUrl(removedBook?.coverUrl);

      try {
        await deleteCoverFromStore(id);
      } catch (coverError) {
        console.warn('[books] Не удалось удалить обложку после удаления книги', coverError);
      }

      return true;
    },
    [applyBooksForOwner],
  );

  /**
   * Загружает кастомную обложку в IndexedDB и обновляет её в state.
   * Работает и для сохранённой книги, и для черновика.
   */
  const uploadCover = useCallback(async (bookId, file) => {
    const ownerUserId = userRef.current;

    try {
      await saveCover(bookId, file);
      await indexCover(bookId);

      const blob = await loadCover(bookId);
      if (!blob) return null;

      const blobUrl = URL.createObjectURL(blob);

      if (userRef.current !== ownerUserId) {
        URL.revokeObjectURL(blobUrl);
        return blobUrl;
      }

      const existing =
        loadedUserIdRef.current === ownerUserId
          ? booksRef.current.find((book) => book.id === bookId)
          : null;

      if (existing) {
        revokeCoverUrl(existing.coverUrl);
        const nextBooks = booksRef.current.map((book) =>
          book.id === bookId ? { ...book, coverUrl: blobUrl } : book,
        );
        booksRef.current = nextBooks;
        setBooks(nextBooks);
        dataVersionRef.current += 1;
        return blobUrl;
      }

      if (draftsOwnerRef.current !== ownerUserId) {
        URL.revokeObjectURL(blobUrl);
        return null;
      }

      const draftEntry = Object.entries(draftsRef.current).find(
        ([, book]) => book.id === bookId,
      );

      if (draftEntry) {
        const [draftKey, draft] = draftEntry;
        revokeCoverUrl(draft.coverUrl);
        const nextDrafts = {
          ...draftsRef.current,
          [draftKey]: { ...draft, coverUrl: blobUrl },
        };
        draftsRef.current = nextDrafts;
        setDrafts(nextDrafts);
        dataVersionRef.current += 1;
        return blobUrl;
      }

      URL.revokeObjectURL(blobUrl);
      return null;
    } catch (coverError) {
      console.error('[books] Не удалось загрузить обложку', coverError);
      return null;
    }
  }, []);

  /**
   * Удаляет кастомную обложку и возвращает fallback URL.
   * Сначала дожидаемся очистки IndexedDB, чтобы фоновое обновление списка
   * не успело восстановить уже удалённую обложку из старой записи.
   */
  const removeCover = useCallback(async (bookId, fallbackUrl) => {
    const ownerUserId = userRef.current;
    const nextCoverUrl = fallbackUrl ?? null;

    try {
      await deleteCoverFromStore(bookId);
    } catch (coverError) {
      console.warn('[books] Не удалось удалить обложку из IndexedDB', coverError);
    }

    if (userRef.current !== ownerUserId) return;

    if (loadedUserIdRef.current === ownerUserId) {
      const existing = booksRef.current.find((book) => book.id === bookId);
      if (existing) {
        dataVersionRef.current += 1;
        revokeCoverUrl(existing.coverUrl);
        const nextBooks = booksRef.current.map((book) =>
          book.id === bookId ? { ...book, coverUrl: nextCoverUrl } : book,
        );
        booksRef.current = nextBooks;
        setBooks(nextBooks);
        return;
      }
    }

    if (draftsOwnerRef.current !== ownerUserId) return;

    const draftEntry = Object.entries(draftsRef.current).find(
      ([, book]) => book.id === bookId,
    );

    if (draftEntry) {
      const [draftKey, draft] = draftEntry;
      dataVersionRef.current += 1;
      revokeCoverUrl(draft.coverUrl);
      const nextDrafts = {
        ...draftsRef.current,
        [draftKey]: { ...draft, coverUrl: nextCoverUrl },
      };
      draftsRef.current = nextDrafts;
      setDrafts(nextDrafts);
    }
  }, []);

  const isBooksOwner = Boolean(userId) && loadedUserId === userId;
  const visibleBooks = isBooksOwner ? books : [];
  const visibleDrafts = draftsOwnerUserId === userId ? drafts : EMPTY_DRAFTS;
  const booksLoading = Boolean(userId) && (!isBooksOwner || loading);
  const booksError = isBooksOwner ? error : '';

  const value = useMemo(
    () => ({
      books: visibleBooks,
      booksLoading,
      booksError,
      reloadBooks,
      filter,
      setFilter,
      searchQuery,
      setSearchQuery,
      drafts: visibleDrafts,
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
      visibleBooks,
      booksLoading,
      booksError,
      reloadBooks,
      filter,
      searchQuery,
      visibleDrafts,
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
