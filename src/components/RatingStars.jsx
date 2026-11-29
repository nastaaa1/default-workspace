const STARS = [1, 2, 3, 4, 5];

/**
 * Пять звёзд. В режиме редактирования повторный клик по текущей
 * оценке сбрасывает её в 0.
 */
export default function RatingStars({ value = 0, onChange, readOnly = false }) {
  if (readOnly) {
    return (
      <span className="rating rating--readonly" aria-label={`Оценка: ${value} из 5`}>
        {STARS.map((star) => (
          <span
            key={star}
            className={star <= value ? 'star star--filled' : 'star'}
            aria-hidden="true"
          >
            ★
          </span>
        ))}
      </span>
    );
  }

  return (
    <span className="rating" role="group" aria-label="Оценка книги">
      {STARS.map((star) => (
        <button
          key={star}
          type="button"
          className={star <= value ? 'star star--filled star--button' : 'star star--button'}
          aria-label={`${star} из 5`}
          aria-pressed={star <= value}
          onClick={() => onChange?.(star === value ? 0 : star)}
        >
          ★
        </button>
      ))}
    </span>
  );
}
