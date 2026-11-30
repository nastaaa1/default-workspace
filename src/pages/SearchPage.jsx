import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import BookCover from '../components/BookCover.jsx';
import { draftsRef, useBooks } from '../context/BooksContext.jsx';
import { searchBooks } from '../lib/openlibrary.js';

const DEBOUNCE_MS = 400;
const YEAR_PATTERN = /^\d+$/;

/**
 * Год для SQL-колонки year: целое число > 0 либо null.
 * Строки с мусором, дробные значения, NaN, 0 и отрицательные числа
 * не должны попадать ни в черновик, ни в Supabase.
 */
function normalizeYear(value) {
  if (value === null || value === undefined) return null;

  const text = String(value).trim();
  if (!YEAR_PATTERN.test(text)) return null;

  const year = Number(text);
  return Number.isSafeInteger(year) && year > 0 ? year : null;
}

export default function SearchPage() {
  const navigate = useNavigate();
  const { books, booksLoading, drafts, createDraft } = useBooks();

  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [results, setResults] = useState([]);
  const [status, setStatus] = useState('idle'); // idle | loading | success | error
  const [attempt, setAttempt] = useState(0);
  const [manualMode, setManualMode] = useState(false);
  const [addMessage, setAddMessage] = useState('');

  const [manualForm, setManualForm] = useState({
    title: '',
    author: '',
    year: '',
    coverUrl: '',
  });

  const addedKeys = useMemo(
    () => {
      const keys = new Set(books.map((book) => book.sourceKey).filter(Boolean));
      for (const key of Object.keys(drafts)) keys.add(key);
      return keys;
    },
    [books, drafts],
  );

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(query.trim()), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    if (!debouncedQuery) {
      setResults([]);
      setStatus('idle');
      return;
    }

    const controller = new AbortController();
    setStatus('loading');

    searchBooks(debouncedQuery, controller.signal)
      .then((found) => {
        setResults(found);
        setStatus('success');
      })
      .catch((error) => {
        if (error.name === 'AbortError') return;
        setStatus('error');
      });

    return () => controller.abort();
  }, [debouncedQuery, attempt]);

  function handleAdd(item) {
    // Пока библиотека не загружена, нельзя понять, есть ли уже такая книга.
    if (booksLoading) {
      setAddMessage('Книги ещё загружаются. Подождите немного.');
      return;
    }

    if (item.sourceKey) {
      if (books.some((book) => book.sourceKey === item.sourceKey)) {
        setAddMessage('Эта книга уже есть в дневнике.');
        return;
      }

      // Живой ref защищает от двойного клика до перерендера с новым drafts.
      if (draftsRef.current[item.sourceKey]) {
        setAddMessage('Эта книга уже добавлена. Откройте её из списка книг.');
        return;
      }
    }

    setAddMessage('');
    // Создаём черновик (не в localStorage) и переходим на страницу книги.
    const book = createDraft({ ...item, year: normalizeYear(item.year) });
    navigate(`/book/${book.id}`, { state: { isNew: true, sourceKey: item.sourceKey } });
  }

  function handleRetry() {
    setAttempt((value) => value + 1);
  }

  function handleManualAdd(event) {
    event.preventDefault();

    if (booksLoading) {
      setAddMessage('Книги ещё загружаются. Подождите немного.');
      return;
    }

    if (!manualForm.title.trim()) return;

    setAddMessage('');
    const draft = createDraft({
      title: manualForm.title.trim(),
      author: manualForm.author.trim() || '',
      year: normalizeYear(manualForm.year),
      coverUrl: manualForm.coverUrl.trim() || null,
      sourceKey: null,
    });
    navigate(`/book/${draft.id}`, { state: { isNew: true, sourceKey: null } });
  }

  function handleManualCancel() {
    setManualMode(false);
    setManualForm({ title: '', author: '', year: '', coverUrl: '' });
    setAddMessage('');
  }

  return (
    <main className="page page--narrow">
      <header className="page-head">
        <h1>Поиск книги</h1>
        <Link className="button" to="/">
          ← Назад
        </Link>
      </header>

      {booksLoading && (
        <p className="hint" role="status" aria-live="polite">
          Загружаем вашу библиотеку… Пока нельзя добавлять книги.
        </p>
      )}

      {addMessage && (
        <p className="field__error" role="alert">
          {addMessage}
        </p>
      )}

      {!manualMode && (
        <>
          <div className="search-bar">
            <label className="field field--search">
              <span className="field__label">Название или автор</span>
              <input
                className="input"
                type="search"
                value={query}
                placeholder="Например, Мастер и Маргарита"
                autoFocus
                onChange={(event) => {
                  setQuery(event.target.value);
                  if (addMessage) setAddMessage('');
                }}
              />
            </label>
            <button
              type="button"
              className="button button--secondary"
              onClick={() => setManualMode(true)}
            >
              Вручную
            </button>
          </div>

          {status === 'idle' && (
            <p className="hint">Начните вводить название или автора</p>
          )}

          {status === 'loading' && <p className="hint">Ищу…</p>}

          {status === 'error' && (
            <section className="state-block state-block--error">
              <h2>Ошибка сети</h2>
              <p>Не удалось получить ответ Open Library.</p>
              <button type="button" className="button" onClick={handleRetry}>
                Повторить
              </button>
            </section>
          )}

          {status === 'success' && results.length === 0 && (
            <p className="hint">Ничего не найдено — попробуйте другое название</p>
          )}

          {status === 'success' && results.length > 0 && (
            <ul className="result-list">
              {results.map((item) => {
                const alreadyAdded = addedKeys.has(item.sourceKey);

                return (
                  <li className={alreadyAdded ? 'result is-added' : 'result'} key={item.sourceKey}>
                    <BookCover url={item.coverUrl} title={item.title} size="small" />

                    <div className="result__info">
                      <h2 className="result__title">{item.title}</h2>
                      <p className="result__meta">
                        {[item.author, item.year].filter(Boolean).join(' · ') || 'Автор и год не указаны'}
                      </p>
                    </div>

                    {alreadyAdded ? (
                      <span className="result__added">
                        {drafts[item.sourceKey] ? '✓ Добавлено' : '✓ В дневнике'}
                      </span>
                    ) : (
                      <button
                        type="button"
                        className="button button--primary"
                        onClick={() => handleAdd(item)}
                        disabled={booksLoading}
                      >
                        Добавить
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}

      {manualMode && (
        <form className="manual-form" onSubmit={handleManualAdd}>
          <h2 className="manual-form__title">Добавить книгу вручную</h2>

          <label className="field">
            <span className="field__label">Название *</span>
            <input
              className="input"
              type="text"
              value={manualForm.title}
              placeholder="Например, Мастер и Маргарита"
              autoFocus
              onChange={(event) => setManualForm((f) => ({ ...f, title: event.target.value }))}
            />
          </label>

          <label className="field">
            <span className="field__label">Автор</span>
            <input
              className="input"
              type="text"
              value={manualForm.author}
              placeholder="Например, Михаил Булгаков"
              onChange={(event) => setManualForm((f) => ({ ...f, author: event.target.value }))}
            />
          </label>

          <label className="field">
            <span className="field__label">Год издания</span>
            <input
              className="input"
              type="number"
              value={manualForm.year}
              placeholder="Например, 1967"
              min="1"
              max="9999"
              step="1"
              onChange={(event) => setManualForm((f) => ({ ...f, year: event.target.value }))}
            />
          </label>

          <label className="field">
            <span className="field__label">URL обложки</span>
            <input
              className="input"
              type="url"
              value={manualForm.coverUrl}
              placeholder="https://example.com/cover.jpg"
              onChange={(event) => setManualForm((f) => ({ ...f, coverUrl: event.target.value }))}
            />
          </label>

          <div className="manual-form__actions">
            <button
              type="submit"
              className="button button--primary"
              disabled={booksLoading || !manualForm.title.trim()}
            >
              Далее
            </button>
            <button
              type="button"
              className="button button--secondary"
              onClick={handleManualCancel}
            >
              Отмена
            </button>
          </div>
        </form>
      )}
    </main>
  );
}
