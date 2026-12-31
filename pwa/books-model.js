export const BOOK_STATUSES = ['read', 'to read'];

export function normalizeBookStatus(value) {
  const status = String(value ?? '').trim().toLowerCase().replace(/[-_]/g, ' ').replace(/\s+/g, ' ');
  if (status === 'read') return 'read';
  if (status === 'to read' || status === 'toread') return 'to read';
  return '';
}

export function normalizeGenres(value) {
  const source = Array.isArray(value)
    ? value
    : value === undefined || value === null
      ? []
      : typeof value === 'string' ? value.split(',') : [value];
  return [...new Set(source.map((genre) => String(genre).trim()).filter(Boolean))];
}

export function normalizeBookRating(value) {
  if (value === null || value === undefined || String(value).trim() === '') return null;
  const rating = Number(value);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    throw new Error('Rating must be a whole number from 1 to 5.');
  }
  return rating;
}

export function normalizeBook(payload = {}, { allowAliases = false } = {}) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('Each book must be a JSON object.');
  }
  const title = String((allowAliases ? payload.title ?? payload.titel : payload.title) ?? '').trim();
  const author = String((allowAliases ? payload.author ?? payload.autor : payload.author) ?? '').trim();
  if (!title) throw new Error('Every book needs a title.');
  if (!author) throw new Error(`"${title}" needs an author.`);
  const status = normalizeBookStatus(payload.status);
  if (!status) throw new Error(`"${title}" has an invalid status. Use "read" or "to read".`);

  return {
    title,
    author,
    status,
    genres: normalizeGenres(allowAliases ? payload.genres ?? payload.genre : payload.genres),
    rating: normalizeBookRating(payload.rating),
    comment: String(payload.comment ?? '').trim(),
    link: String(payload.link ?? '').trim(),
  };
}

export function bookDuplicateKey(book) {
  return `${String(book.title || '').trim().toLowerCase()}\0${String(book.author || '').trim().toLowerCase()}`;
}

export function findBookDuplicate(existingBooks, book) {
  const key = bookDuplicateKey(book);
  return existingBooks.find((existing) => bookDuplicateKey(existing) === key) || null;
}

export function filterBooks(books, { section = 'all', query = '' } = {}) {
  const search = String(query).trim().toLowerCase();
  return books.filter((book) => {
    if (section === 'read' && book.status !== 'read') return false;
    if (section === 'to-read' && book.status !== 'to read') return false;
    if (!search) return true;
    return [book.title, book.author, book.status, ...(book.genres || []), book.comment, book.link]
      .some((value) => String(value || '').toLowerCase().includes(search));
  });
}

export function planBookImport(existingBooks, incomingBooks, choices = {}) {
  return incomingBooks.map((book, index) => {
    const existing = findBookDuplicate(existingBooks, book);
    if (!existing) return { action: 'create', book };
    const choice = choices[index] || 'skip';
    if (choice === 'update') return { action: 'update', book: { ...book, id: existing.id }, existing };
    if (choice === 'create') return { action: 'create', book };
    return { action: 'skip', book, existing };
  });
}

export function sortBooks(books, sortOrder = 'recent') {
  return [...books].sort((a, b) => {
    if (sortOrder === 'rating') {
      const ratingDifference = (b.rating ?? 0) - (a.rating ?? 0);
      if (ratingDifference) return ratingDifference;
    }
    if (sortOrder === 'title') {
      const titleDifference = String(a.title || '').localeCompare(String(b.title || ''), undefined, { sensitivity: 'base' });
      if (titleDifference) return titleDifference;
    }
    const recentDifference = new Date(b.updatedAt || b.createdAt || 0) - new Date(a.updatedAt || a.createdAt || 0);
    if (recentDifference) return recentDifference;
    return String(a.title || '').localeCompare(String(b.title || ''), undefined, { sensitivity: 'base' });
  });
}

export function buildRecommendationPrompt(books) {
  const read = books
    .filter((book) => book.status === 'read')
    .map((book) => ({
      title: book.title,
      author: book.author,
      ...(book.rating ? { rating: book.rating } : {}),
      ...(book.genres?.length ? { genres: book.genres } : {}),
      ...(book.comment ? { comment: book.comment } : {}),
    }));
  const toRead = books
    .filter((book) => book.status === 'to read')
    .map((book) => ({
      title: book.title,
      author: book.author,
      ...(book.genres?.length ? { genres: book.genres } : {}),
    }));

  return `I track my books in an app. Here is my library as JSON.

Books I have read (rating 1-5, genres, comment):
${JSON.stringify(read, null, 2)}

My to-read list:
${JSON.stringify(toRead, null, 2)}

Start a dialog with me to recommend ONE new book I would likely enjoy:
- Never recommend a book that is already on my lists.
- Ask me up to two short questions about my taste or current mood, then give one concrete recommendation: title, author, and why it fits my taste.
- Respond in the language of my book titles.
- When I accept a recommendation, output it as a JSON array I can paste into my app's book import: [{"title": "...", "author": "...", "status": "to read", "genres": ["..."], "link": "..."}].`;
}
