import { useEffect, useState } from 'react';
import { loadCover } from '../lib/cover-store.js';

function getInitials(title) {
  const words = String(title ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2);

  if (words.length === 0) return '?';
  return words.map((word) => word[0].toUpperCase()).join('');
}

/**
 * Обложка книги. Если обложки нет или она не загрузилась —
 * заглушка с инициалами из названия.
 *
 * Для blob URL (кастомные обложки из IndexedDB) при ошибке загрузки
 * пытается восстановить изображение из IndexedDB.
 */
export default function BookCover({ url, title, bookId, size = 'large' }) {
  const [failed, setFailed] = useState(false);
  const [retryKey, setRetryKey] = useState(0);

  useEffect(() => {
    setFailed(false);
    setRetryKey(0);
  }, [url]);

  const className = `cover cover--${size}`;

  /**
   * Если blob URL не загрузился — пробуем восстановить из IndexedDB.
   */
  const handleFallback = async () => {
    if (!bookId) {
      setFailed(true);
      return;
    }
    try {
      const blob = await loadCover(bookId);
      if (blob) {
        const blobUrl = URL.createObjectURL(blob);
        // eslint-disable-next-line no-unused-vars
        const _img = new Image();
        _img.onload = () => setRetryKey((k) => k + 1);
        _img.src = blobUrl;
        return;
      }
    } catch {
      // IndexedDB ошибка
    }
    setFailed(true);
  };

  if (!url || failed) {
    return (
      <div className={`${className} cover--placeholder`} aria-hidden="true">
        <span>{getInitials(title)}</span>
      </div>
    );
  }

  return (
    <>
      <img
        key={retryKey}
        className={className}
        src={url}
        alt={`Обложка «${title}»`}
        loading="lazy"
        onLoad={(event) => {
          // Open Library отдаёт пустую картинку 1×1, если обложки на самом деле нет.
          if (event.currentTarget.naturalWidth <= 1) setFailed(true);
        }}
        onError={(event) => {
          if (url.startsWith('blob:')) {
            // Пробуем восстановить из IndexedDB
            handleFallback();
          } else {
            setFailed(true);
          }
        }}
      />
      {failed && (
        <button
          className="cover-reload-btn"
          type="button"
          onClick={handleFallback}
          title="Попробовать загрузить обложку снова"
        >
          ↻
        </button>
      )}
    </>
  );
}
