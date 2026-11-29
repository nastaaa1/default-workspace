import { useEffect, useMemo, useRef } from 'react';
import { Link } from 'react-router-dom';
import BookCard from '../components/BookCard.jsx';
import StatusFilter from '../components/StatusFilter.jsx';
import { useBooks } from '../context/BooksContext.jsx';
import { useAuth } from '../context/AuthContext.jsx';

function pluralizeBooks(count) {
  const mod10 = count % 10;
  const mod100 = count % 100;

  if (mod10 === 1 && mod100 !== 11) return 'книга';
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'книги';
  return 'книг';
}

function pluralizeBooksFrom(count) {
  const mod10 = count % 10;
  const mod100 = count % 100;

  return mod10 === 1 && mod100 !== 11 ? 'книги' : 'книг';
}

/**
 * Приводит строку к виду, удобному для поиска:
 * нижний регистр и «ё» → «е».
 */
function normalizeForSearch(value) {
  return String(value ?? '')
    .toLocaleLowerCase('ru-RU')
    .replace(/ё/g, 'е');
}

export default function ListPage() {
  const { books, filter, setFilter, searchQuery, setSearchQuery } = useBooks();
  const { email, logout } = useAuth();
  const searchInputRef = useRef(null);

  const { statusBooks, visibleBooks } = useMemo(() => {
    const byStatus =
      filter === 'all' ? books : books.filter((book) => book.status === filter);

    const tokens = normalizeForSearch(searchQuery).trim().split(/\s+/).filter(Boolean);
    if (tokens.length === 0) {
      return { statusBooks: byStatus, visibleBooks: byStatus };
    }

    const filtered = byStatus.filter((book) => {
      const haystack = normalizeForSearch(`${book.title} ${book.author}`);
      return tokens.every((token) => haystack.includes(token));
    });

    return { statusBooks: byStatus, visibleBooks: filtered };
  }, [books, filter, searchQuery]);

  const hasQuery = searchQuery.trim().length > 0;
  const isStatusEmpty = books.length > 0 && statusBooks.length === 0;
  const isSearchEmpty =
    books.length > 0 && statusBooks.length > 0 && visibleBooks.length === 0 && hasQuery;

  const counterText =
    books.length === 0 || filter === 'all'
      ? `${books.length} ${pluralizeBooks(books.length)}`
      : `${statusBooks.length} из ${books.length} ${pluralizeBooksFrom(books.length)}`;

  // Если библиотека опустела, старый запрос не должен скрывать новые книги.
  useEffect(() => {
    if (books.length === 0 && searchQuery) {
      setSearchQuery('');
    }
  }, [books.length, searchQuery, setSearchQuery]);

  function handleClearSearch() {
    setSearchQuery('');
    searchInputRef.current?.focus();
  }

  return (
    <main className="page">
      <header className="page-head">
        <div>
          <h1>Мои книги</h1>
          <p className="page-head__counter">{counterText}</p>
        </div>

        <div className="page-head__actions">
          <span className="page-head__user">
            {email && <span>{email}</span>}
          </span>
          <Link className="button button--primary" to="/search">
            + Добавить книгу
          </Link>
          <button type="button" className="button button--logout" onClick={logout}>
            Выход
          </button>
        </div>
      </header>

      {books.length > 0 && (
        <div className="library-search" role="search">
          <div className="library-search__row">
            <label className="field field--search library-search__field">
              <span className="field__label">Поиск по моим книгам</span>
              <input
                ref={searchInputRef}
                className="input"
                type="search"
                value={searchQuery}
                placeholder="Название или автор"
                autoComplete="off"
                aria-controls="library-results"
                onChange={(event) => setSearchQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') {
                    event.preventDefault();
                    handleClearSearch();
                  }
                }}
              />
            </label>
            {searchQuery.length > 0 && (
              <button
                type="button"
                className="link-button library-search__clear"
                onClick={handleClearSearch}
              >
                Очистить
              </button>
            )}
          </div>

          {hasQuery && (
            <p className="library-search__found" role="status" aria-live="polite">
              Найдено: {visibleBooks.length} {pluralizeBooks(visibleBooks.length)}
            </p>
          )}
        </div>
      )}

      <StatusFilter value={filter} onChange={setFilter} />

      {books.length === 0 && (
        <section className="empty-state">
          <h2>Пока пусто. Добавьте первую книгу</h2>
          <Link className="button button--primary" to="/search">
            + Добавить книгу
          </Link>
        </section>
      )}

      {isStatusEmpty && (
        <section className="empty-state">
          <h2>В этом статусе книг нет</h2>
          <button type="button" className="link-button" onClick={() => setFilter('all')}>
            Показать все
          </button>
        </section>
      )}

      {isSearchEmpty && (
        <section className="empty-state">
          <h2>По запросу «{searchQuery.trim()}» ничего не найдено</h2>
          <button
            type="button"
            className="link-button"
            onClick={handleClearSearch}
          >
            Очистить поиск
          </button>
          {filter !== 'all' && (
            <button type="button" className="link-button" onClick={() => setFilter('all')}>
              Показать все
            </button>
          )}
        </section>
      )}

      {visibleBooks.length > 0 && (
        <section id="library-results" className="book-grid" aria-label="Список книг">
          {visibleBooks.map((book) => (
            <BookCard key={book.id} book={book} />
          ))}
        </section>
      )}
    </main>
  );
}
