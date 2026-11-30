import { useEffect, useRef, useState } from 'react';
import { Link, useBlocker, useLocation, useNavigate, useParams } from 'react-router-dom';
import BookCover from '../components/BookCover.jsx';
import RatingStars from '../components/RatingStars.jsx';
import { STATUS_OPTIONS, draftsRef, useBooks } from '../context/BooksContext.jsx';
import {
  getBooksErrorMessage,
  isDuplicateSourceKeyError,
} from '../lib/books-api.js';
import { hasCover as hasCustomCover } from '../lib/cover-store.js';

const dateFormatter = new Intl.DateTimeFormat('ru-RU', {
  dateStyle: 'short',
  timeStyle: 'short',
});

function formatDate(isoDate) {
  return dateFormatter.format(new Date(isoDate));
}

export default function BookPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { books, booksLoading, booksError, drafts, createDraft, removeDraft, saveDraft, updateBook, removeBook, uploadCover, removeCover } = useBooks();

  const isNew = Boolean(location.state?.isNew);
  const sourceKey = location.state?.sourceKey;

  // Ищем черновик: по sourceKey, либо по id (если sourceKey=null, ручной ввод)
  const draftBook = isNew
    ? (sourceKey ? drafts[sourceKey] : Object.values(drafts).find((d) => d.id === id))
    : null;
  const book = draftBook || books.find((item) => item.id === id);

  const [form, setForm] = useState(() =>
    book ? { status: book.status, rating: book.rating, notes: book.notes } : null,
  );
  const [baseline, setBaseline] = useState(() =>
    book ? { status: book.status, rating: book.rating, notes: book.notes } : null,
  );
  const [hasSavedAfterAdd, setHasSavedAfterAdd] = useState(!isNew);
  const [saveError, setSaveError] = useState('');
  const [deleteError, setDeleteError] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const bypassRef = useRef(false);
  const [hasCustom, setHasCustom] = useState(false);
  const [coverUploadError, setCoverUploadError] = useState('');
  const fileInputRef = useRef(null);

  // Актуальные значения для асинхронного сценария выхода без сохранения.
  // Эффект блокировки не должен перезапускаться и повторно спрашивать
  // подтверждение, пока удаление черновика ещё выполняется.
  const removeDraftRef = useRef(removeDraft);
  removeDraftRef.current = removeDraft;
  const pendingDraftRef = useRef(null);
  pendingDraftRef.current = { draftBook, sourceKey };
  const discardPendingRef = useRef(false);

  // Проверяем наличие кастомной обложки при монтировании.
  // book может быть ещё не загружен при прямом переходе по URL.
  const bookId = book?.id;
  useEffect(() => {
    if (!bookId) return undefined;
    let mounted = true;
    hasCustomCover(bookId).then((has) => {
      if (mounted) setHasCustom(has);
    });
    return () => { mounted = false; };
  }, [bookId]);

  // Форма инициализируется, когда книга появляется после асинхронной загрузки.
  useEffect(() => {
    if (!book || form) return;
    const initial = {
      status: book.status,
      rating: book.rating,
      notes: book.notes,
    };
    setForm(initial);
    setBaseline(initial);
  }, [book, form]);

  /**
   * Обрабатывает загрузку файла обложки.
   */
  const handleFileChange = async (event) => {
    const file = event.target.files?.[0];
    if (!file) {
      console.log('[cover] Нет файла в input');
      return;
    }

    console.log('[cover] Выбран файл:', file.name, file.type, file.size);

    // Проверяем, что это изображение
    if (!file.type.startsWith('image/')) {
      setCoverUploadError('Пожалуйста, выберите изображение');
      console.warn('[cover] Файл не является изображением:', file.type);
      // Очищаем input, чтобы можно было выбрать тот же файл повторно
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
      return;
    }

    setCoverUploadError('');
    try {
      const newUrl = await uploadCover(book.id, file);
      if (newUrl) {
        console.log('[cover] Обложка успешно загружена');
        setHasCustom(true);
      } else {
        console.error('[cover] uploadCover вернул null');
        setCoverUploadError('Не удалось загрузить обложку');
      }
    } catch (err) {
      console.error('[cover] Исключение при загрузке:', err);
      setCoverUploadError('Не удалось загрузить обложку');
    }

    // Очищаем input, чтобы можно было выбрать тот же файл повторно
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  /**
   * Удаляет кастомную обложку и возвращает обложку по умолчанию.
   */
  const handleRemoveCover = () => {
    if (!window.confirm('Удалить свою обложку?')) return;
    removeCover(book.id, book.openLibraryCoverUrl ?? null);
    setHasCustom(false);
  };

  const isDirty =
    !hasSavedAfterAdd ||
    (Boolean(form && baseline) &&
      (form.status !== baseline.status ||
        form.rating !== baseline.rating ||
        form.notes !== baseline.notes));

  const blocker = useBlocker(({ currentLocation, nextLocation }) => {
    if (bypassRef.current) return false;
    return isDirty && currentLocation.pathname !== nextLocation.pathname;
  });

  useEffect(() => {
    if (blocker.state !== 'blocked') {
      discardPendingRef.current = false;
      return;
    }

    // Эффект мог перезапуститься из-за обновления контекста, пока
    // IndexedDB ещё очищается. Не спрашиваем подтверждение второй раз.
    if (discardPendingRef.current) return;

    if (window.confirm('Выйти без сохранения?')) {
      discardPendingRef.current = true;

      const pending = pendingDraftRef.current;
      (async () => {
        // removeDraft дожидается удаления обложки черновика из IndexedDB.
        if (pending?.draftBook) {
          const draftKey = pending.sourceKey ?? pending.draftBook.id;
          await removeDraftRef.current(draftKey);
        }
        blocker.proceed();
      })();
    } else {
      blocker.reset();
    }
  }, [blocker]);

  // Синхронизируем черновик с формой: изменения в статусе/рейтинге/заметках
  // должны попасть в черновик, чтобы saveDraft сохранил актуальные значения.
  useEffect(() => {
    if (!draftBook) return;
    const draftKey = sourceKey ?? draftBook.id;
    draftsRef.current[draftKey] = {
      ...draftBook,
      status: form?.status ?? draftBook.status,
      rating: form?.rating ?? draftBook.rating,
      notes: form?.notes ?? draftBook.notes,
    };
  }, [form, draftBook, sourceKey]);

  useEffect(() => {
    if (!isDirty) return undefined;

    function handleBeforeUnload(event) {
      event.preventDefault();
      event.returnValue = '';
    }

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isDirty]);

  if (!book) {
    if (booksLoading) {
      return (
        <main className="page page--narrow" aria-busy="true">
          <h1>Загружаем книгу…</h1>
          <p>Это займёт пару секунд.</p>
        </main>
      );
    }

    if (booksError) {
      return (
        <main className="page page--narrow">
          <h1>Не удалось загрузить книгу</h1>
          <p className="field__error" role="alert">
            {booksError}
          </p>
          <Link className="link-button" to="/">
            ← Вернуться к списку
          </Link>
        </main>
      );
    }

    return (
      <main className="page page--narrow">
        <h1>Книга не найдена</h1>
        <p>Возможно, запись была удалена.</p>
        <Link className="link-button" to="/">
          ← Вернуться к списку
        </Link>
      </main>
    );
  }

  // Книга уже есть, но форма ещё инициализируется после загрузки списка.
  if (!form) {
    return (
      <main className="page page--narrow" aria-busy="true">
        <h1>Загружаем книгу…</h1>
      </main>
    );
  }

  function updateField(patch) {
    setForm((current) => ({ ...current, ...patch }));
    setSaveError('');
  }

  async function handleSubmit(event) {
    event.preventDefault();

    if (isSaving || isDeleting) return;

    setSaveError('');
    setIsSaving(true);

    try {
      if (draftBook) {
        // Черновик: ключ по sourceKey, либо по id (ручной ввод).
        const draftKey = sourceKey ?? draftBook.id;
        const saved = await saveDraft(draftKey, {
          status: form.status,
          rating: form.rating,
          notes: form.notes,
        });

        if (!saved) {
          setSaveError('Черновик не найден. Вернитесь к списку и добавьте книгу снова.');
          return;
        }

        // Успех подтверждён сервером: только теперь обновляем baseline.
        const savedValues = {
          status: saved.status,
          rating: saved.rating,
          notes: saved.notes,
        };
        setForm(savedValues);
        setBaseline(savedValues);
        setHasSavedAfterAdd(true);
        return;
      }

      const updated = await updateBook(book.id, {
        status: form.status,
        rating: form.rating,
        notes: form.notes,
      });

      if (!updated) {
        setSaveError('Книга не найдена. Возможно, её уже удалили.');
        return;
      }

      const updatedValues = {
        status: updated.status,
        rating: updated.rating,
        notes: updated.notes,
      };
      setForm(updatedValues);
      setBaseline(updatedValues);
      setHasSavedAfterAdd(true);
    } catch (error) {
      // Дубль source_key — отдельная причина: вторая запись не создаётся,
      // черновик и введённые данные остаются, навигации нет.
      if (isDuplicateSourceKeyError(error)) {
        setSaveError('Эта книга уже добавлена в дневник.');
      } else {
        setSaveError(getBooksErrorMessage(error));
      }
    } finally {
      setIsSaving(false);
    }
  }

  async function handleDelete() {
    if (isSaving || isDeleting) return;
    if (!window.confirm('Удалить книгу? Заметки тоже исчезнут')) return;

    setDeleteError('');
    setIsDeleting(true);

    try {
      await removeBook(book.id);
      // Уходим со страницы только после успешного удаления в Supabase.
      bypassRef.current = true;
      navigate('/', { replace: true });
    } catch (error) {
      // Книга не удалена: остаёмся на странице и не меняем bypass.
      setDeleteError(getBooksErrorMessage(error));
    } finally {
      setIsDeleting(false);
    }
  }

  return (
    <main className="page">
      <header className="page-head">
        <Link className="button" to="/">
          ← Назад
        </Link>
      </header>
      <article className="book-detail">
        <div className="book-detail__cover">
          <BookCover url={book.coverUrl} title={book.title} bookId={book.id} />
          <div className="cover-actions">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleFileChange}
              className="cover-actions__input"
              aria-label="Загрузить обложку"
            />
            <button
              type="button"
              className="cover-actions__btn"
              onClick={() => fileInputRef.current?.click()}
              title={hasCustom ? 'Заменить обложку' : 'Загрузить обложку'}
            >
              {hasCustom ? '✎' : '+'}
            </button>
            {hasCustom && (
              <button
                type="button"
                className="cover-actions__btn cover-actions__btn--remove"
                onClick={handleRemoveCover}
                title="Удалить свою обложку"
              >
                ✕
              </button>
            )}
          </div>
        </div>

        <form className="book-detail__form" onSubmit={handleSubmit}>
          <div className="book-detail__heading">
            <h1>{book.title}</h1>
            <p className="book-detail__meta">
              {book.author || 'Автор не указан'}
              {book.year ? ` · ${book.year}` : ''}
            </p>
          </div>

          <label className="field">
            <span className="field__label">Статус</span>
            <select
              className="input"
              value={form.status}
              onChange={(event) => updateField({ status: event.target.value })}
            >
              {STATUS_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>

          <fieldset className="field field--plain">
            <legend className="field__label">Рейтинг</legend>
            <RatingStars value={form.rating} onChange={(rating) => updateField({ rating })} />
          </fieldset>

          <label className="field">
            <span className="field__label">Заметки</span>
            <textarea
              className="input textarea"
              rows={10}
              value={form.notes}
              placeholder="Отзыв, мысли, цитаты и инсайты — в свободной форме"
              onChange={(event) => updateField({ notes: event.target.value })}
            />
          </label>

          <dl className="book-detail__dates">
            <div>
              <dt>Добавлено</dt>
              <dd>{formatDate(book.createdAt)}</dd>
            </div>
            <div>
              <dt>Обновлено</dt>
              <dd>{formatDate(book.updatedAt)}</dd>
            </div>
          </dl>

          {isDirty && (
            <p className="field__hint" role="status">
              Есть несохранённые изменения
            </p>
          )}

          {saveError && (
            <p className="field__error" role="alert">
              {saveError}
            </p>
          )}

          {deleteError && (
            <p className="field__error" role="alert">
              {deleteError}
            </p>
          )}

          {coverUploadError && (
            <p className="field__error" role="alert">
              {coverUploadError}
            </p>
          )}

          <div className="book-detail__actions">
            {isDirty ? (
              <button
                type="submit"
                className="button button--primary"
                disabled={isSaving || isDeleting}
              >
                {isSaving ? 'Сохраняем…' : 'Сохранить'}
              </button>
            ) : (
              <button type="button" className="button button--gray" disabled>
                Сохранено
              </button>
            )}
            <button
              type="button"
              className="button button--danger"
              onClick={handleDelete}
              disabled={isSaving || isDeleting}
            >
              {isDeleting ? 'Удаляем…' : 'Удалить'}
            </button>
          </div>
        </form>
      </article>
    </main>
  );
}
