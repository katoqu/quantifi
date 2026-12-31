import assert from 'node:assert/strict';
import test from 'node:test';
import {
  bookDuplicateKey,
  buildRecommendationPrompt,
  filterBooks,
  findBookDuplicate,
  normalizeBook,
  normalizeBookStatus,
  planBookImport,
  sortBooks,
} from './books-model.js';
import { parseBooksJson } from './books-import.js';

test('normalizes canonical book statuses and aliases', () => {
  assert.equal(normalizeBookStatus('read'), 'read');
  assert.equal(normalizeBookStatus('to_read'), 'to read');
  assert.equal(normalizeBookStatus('invalid'), '');
  assert.deepEqual(parseBooksJson(JSON.stringify([{
    titel: 'Dune',
    autor: 'Frank Herbert',
    status: 'read',
    genre: ['Science Fiction'],
  }])), [{
    title: 'Dune',
    author: 'Frank Herbert',
    status: 'read',
    genres: ['Science Fiction'],
    rating: null,
    comment: '',
    link: '',
  }]);
});

test('validates ratings and creates a stable duplicate key', () => {
  assert.throws(() => normalizeBook({
    title: 'Dune',
    author: 'Frank Herbert',
    status: 'read',
    rating: 6,
  }), /1 to 5/);
  assert.equal(
    bookDuplicateKey({ title: ' Dune ', author: 'Frank Herbert' }),
    'dune\u0000frank herbert'
  );
});

test('rejects malformed book JSON imports', () => {
  assert.throws(() => parseBooksJson('{"books":{}}'), /top-level array/);
  assert.throws(() => parseBooksJson('[{"title":"Dune"}]'), /needs an author/);
});

test('sorts books by rating, title, or entry recency', () => {
  const books = [
    { title: 'Zulu', rating: 3, createdAt: '2026-01-01T00:00:00Z' },
    { title: 'Alpha', rating: 5, createdAt: '2026-01-02T00:00:00Z' },
    { title: 'Bravo', rating: null, createdAt: '2026-01-03T00:00:00Z' },
  ];
  assert.deepEqual(sortBooks(books, 'rating').map((book) => book.title), ['Alpha', 'Zulu', 'Bravo']);
  assert.deepEqual(sortBooks(books, 'title').map((book) => book.title), ['Alpha', 'Bravo', 'Zulu']);
  assert.deepEqual(sortBooks(books, 'recent').map((book) => book.title), ['Bravo', 'Alpha', 'Zulu']);
});

test('filters books by status and search fields', () => {
  const books = [
    { title: 'Dune', author: 'Frank Herbert', status: 'read', genres: ['Science Fiction'], comment: 'Favorite', link: '' },
    { title: 'Piranesi', author: 'Susanna Clarke', status: 'to read', genres: ['Fantasy'], comment: '', link: 'example.com' },
  ];
  assert.deepEqual(filterBooks(books, { section: 'read' }).map((book) => book.title), ['Dune']);
  assert.deepEqual(filterBooks(books, { section: 'all', query: 'fantasy' }).map((book) => book.title), ['Piranesi']);
  assert.deepEqual(filterBooks(books, { query: 'favorite' }).map((book) => book.title), ['Dune']);
});

test('plans duplicate imports as skip, update, or create', () => {
  const existing = [{ id: 'dune-id', title: 'Dune', author: 'Frank Herbert' }];
  const incoming = [{ title: 'Dune', author: 'Frank Herbert' }];
  assert.equal(findBookDuplicate(existing, incoming[0])?.id, 'dune-id');
  assert.deepEqual(planBookImport(existing, incoming).map((operation) => operation.action), ['skip']);
  assert.equal(planBookImport(existing, incoming, { 0: 'update' })[0].book.id, 'dune-id');
  assert.deepEqual(planBookImport(existing, incoming, { 0: 'create' }).map((operation) => operation.action), ['create']);
});

test('uses updatedAt before createdAt for recency', () => {
  const books = [
    { title: 'Older added, newer edited', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-03-01T00:00:00Z' },
    { title: 'Newer added', createdAt: '2026-02-01T00:00:00Z', updatedAt: '2026-02-01T00:00:00Z' },
  ];
  assert.equal(sortBooks(books, 'recent')[0].title, 'Older added, newer edited');
});

test('builds a recommendation prompt from read and to-read books', () => {
  const prompt = buildRecommendationPrompt([
    { title: 'Dune', author: 'Frank Herbert', status: 'read', genres: ['Science Fiction'], rating: 5, comment: 'Loved it', link: '' },
    { title: "Old Man's War", author: 'John Scalzi', status: 'to read', genres: ['Science Fiction'], rating: null, comment: '', link: '' },
  ]);
  const [librarySection, dialogSection] = prompt.split('Start a dialog');
  assert.match(librarySection, /"title": "Dune"/);
  assert.match(librarySection, /"rating": 5/);
  assert.match(librarySection, /"comment": "Loved it"/);
  assert.match(librarySection, /"title": "Old Man's War"/);
  assert.doesNotMatch(librarySection.split('My to-read list')[0], /Old Man's War/);
  assert.match(dialogSection, /ONE new book/);
  assert.match(dialogSection, /already on my lists/);
});

test('omits empty optional fields from the recommendation prompt', () => {
  const prompt = buildRecommendationPrompt([
    { title: 'Dune', author: 'Frank Herbert', status: 'read', genres: [], rating: null, comment: '', link: '' },
  ]);
  const [librarySection] = prompt.split('Start a dialog');
  assert.ok(!librarySection.includes('"rating"'));
  assert.ok(!librarySection.includes('"comment"'));
  assert.ok(!librarySection.includes('"genres"'));
  assert.match(librarySection, /"title": "Dune"/);
});
