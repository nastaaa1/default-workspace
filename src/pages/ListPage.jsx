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

export default function ListPage() {
  const { books, filter, setFilter } = useBooks();
  const { email, logout } = useAuth();
  const visibleBooks = filter === 'all' ? books : books.filter((book) => book.status === filter);

  const counterText =
    books.length === 0 || filter === 'all'
      ? `${books.length} ${pluralizeBooks(books.length)}`
      : `${visibleBooks.length} из ${books.length} ${pluralizeBooksFrom(books.length)}`;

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

      <StatusFilter value={filter} onChange={setFilter} />

      {books.length === 0 && (
        <section className="empty-state">
          <h2>Пока пусто. Добавьте первую книгу</h2>
          <Link className="button button--primary" to="/search">
            + Добавить книгу
          </Link>
        </section>
      )}

      {books.length > 0 && visibleBooks.length === 0 && (
        <section className="empty-state">
          <h2>В этом статусе книг нет</h2>
          <button type="button" className="link-button" onClick={() => setFilter('all')}>
            Показать все
          </button>
        </section>
      )}

      {visibleBooks.length > 0 && (
        <section className="book-grid" aria-label="Список книг">
          {visibleBooks.map((book) => (
            <BookCard key={book.id} book={book} />
          ))}
        </section>
      )}
    </main>
  );
}
