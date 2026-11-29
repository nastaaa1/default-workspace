import { useEffect, useRef, useState } from 'react';
import { Link, useBlocker, useLocation, useNavigate, useParams } from 'react-router-dom';
import BookCover from '../components/BookCover.jsx';
import RatingStars from '../components/RatingStars.jsx';
import { STATUS_OPTIONS, draftsRef, useBooks } from '../context/BooksContext.jsx';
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
  const { books, drafts, createDraft, saveDraft, updateBook, removeBook, uploadCover, removeCover } = useBooks();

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
  const bypassRef = useRef(false);
  const [hasCustom, setHasCustom] = useState(false);
  const [coverUploadError, setCoverUploadError] = useState('');
  const fileInputRef = useRef(null);

  // Проверяем наличие кастомной обложки при монтировании
  useEffect(() => {
    let mounted = true;
    hasCustomCover(book.id).then((has) => {
      if (mounted) setHasCustom(has);
    });
    return () => { mounted = false; };
  }, [book.id]);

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
    if (blocker.state !== 'blocked') return;

    if (window.confirm('Выйти без сохранения?')) {
      // Чистим черновик при уходе без сохранения
      if (draftBook) {
        const draftKey = sourceKey ?? draftBook.id;
        removeDraft(draftKey);
      }
      blocker.proceed();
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

  if (!book || !form) {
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

  function updateField(patch) {
    setForm((current) => ({ ...current, ...patch }));
    setSaveError('');
  }

  function handleSubmit(event) {
    event.preventDefault();

    try {
      if (draftBook) {
        // Черновик: ищем ключ по sourceKey, либо по id
        const draftKey = sourceKey ?? draftBook.id;
        const saved = saveDraft(draftKey);
        if (saved) {
          setForm({ status: saved.status, rating: saved.rating, notes: saved.notes });
          setBaseline({ status: saved.status, rating: saved.rating, notes: saved.notes });
          setHasSavedAfterAdd(true);
        }
      } else {
        updateBook(book.id, {
          status: form.status,
          rating: form.rating,
          notes: form.notes,
        });
        setBaseline({ ...form });
        setHasSavedAfterAdd(true);
      }
      setSaveError('');
    } catch {
      setSaveError('Не удалось сохранить изменения');
    }
  }

  function handleDelete() {
    if (!window.confirm('Удалить книгу? Заметки тоже исчезнут')) return;

    bypassRef.current = true;
    removeBook(book.id);
    navigate('/', { replace: true });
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

          {coverUploadError && (
            <p className="field__error" role="alert">
              {coverUploadError}
            </p>
          )}

          <div className="book-detail__actions">
            {isDirty ? (
              <button type="submit" className="button button--primary">
                Сохранить
              </button>
            ) : (
              <button type="button" className="button button--gray" disabled>
                Сохранено
              </button>
            )}
            <button type="button" className="button button--danger" onClick={handleDelete}>
              Удалить
            </button>
          </div>
        </form>
      </article>
    </main>
  );
}
