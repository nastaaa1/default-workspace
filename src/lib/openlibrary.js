const SEARCH_ENDPOINT = 'https://openlibrary.org/search.json';
const FIELDS = 'key,title,author_name,first_publish_year,cover_i';
const RESULT_LIMIT = 10;

function toResult(doc) {
  return {
    sourceKey: doc.key,
    title: doc.title,
    author: Array.isArray(doc.author_name) ? doc.author_name[0] ?? '' : '',
    year: Number.isInteger(doc.first_publish_year) ? doc.first_publish_year : null,
    coverUrl: doc.cover_i
      ? `https://covers.openlibrary.org/b/id/${doc.cover_i}-M.jpg`
      : null,
  };
}

/**
 * Ищет книги в Open Library по названию или автору.
 * Бросает ошибку при сетевом сбое или ответе не 2xx;
 * отменённый запрос отклоняется с AbortError.
 */
export async function searchBooks(query, signal) {
  const params = new URLSearchParams({
    q: query,
    limit: String(RESULT_LIMIT),
    fields: FIELDS,
  });

  const response = await fetch(`${SEARCH_ENDPOINT}?${params}`, { signal });

  if (!response.ok) {
    throw new Error(`Open Library ответил ${response.status}`);
  }

  const data = await response.json();
  const docs = Array.isArray(data.docs) ? data.docs : [];

  return docs
    .filter((doc) => typeof doc.key === 'string' && typeof doc.title === 'string')
    .map(toResult);
}
