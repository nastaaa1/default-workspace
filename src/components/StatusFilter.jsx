import { STATUS_OPTIONS } from '../context/BooksContext.jsx';

const FILTERS = [{ value: 'all', label: 'Все' }, ...STATUS_OPTIONS];

export default function StatusFilter({ value, onChange }) {
  return (
    <div className="segmented" role="group" aria-label="Фильтр по статусу">
      {FILTERS.map((option) => (
        <button
          key={option.value}
          type="button"
          className={option.value === value ? 'segmented__item is-active' : 'segmented__item'}
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
