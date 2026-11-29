import { Link } from 'react-router-dom';
import BookCover from './BookCover.jsx';

export default function BookCard({ book }) {
  const author = book.author?.trim() || 'Автор не указан';

  return (
    <Link to={`/book/${book.id}`} className="book-card">
      <BookCover url={book.coverUrl} title={book.title} />

      <div className="book-card__body">
        <h2 className="book-card__title">{book.title}</h2>
        <p className="book-card__author">{author}</p>
      </div>
    </Link>
  );
}
