import { normalizeBook } from './books-model.js';

export function parseBooksJson(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new Error(`Invalid JSON: ${error.message}`);
  }
  const records = Array.isArray(parsed) ? parsed : parsed?.books;
  if (!Array.isArray(records)) {
    throw new Error('JSON must be a top-level array or an object with a books array.');
  }
  return records.map((record) => normalizeBook(record, { allowAliases: true }));
}
