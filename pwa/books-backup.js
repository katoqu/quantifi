export const BOOK_CSV_FIELDS = ['BookTitle', 'Author', 'Status', 'Genres', 'Rating', 'Comment', 'Link'];

export function bookToCsvFields(book) {
  return {
    BookTitle: book.title || '',
    Author: book.author || '',
    Status: book.status || '',
    Genres: JSON.stringify(book.genres || []),
    Rating: book.rating ?? '',
    Comment: book.comment || '',
    Link: book.link || '',
  };
}

export function bookGenresFromCsv(value) {
  try {
    const parsed = JSON.parse(String(value || '[]'));
    if (Array.isArray(parsed)) return parsed;
  } catch {
    // Fall through to comma-separated legacy values.
  }
  return String(value || '').split(',').map((genre) => genre.trim()).filter(Boolean);
}
