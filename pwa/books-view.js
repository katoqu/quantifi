import { renderBackButton, renderButton } from './ui-buttons.js';

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&#39;',
}[character]));

function normalizeStatus(value) {
  const status = String(value ?? '').trim().toLowerCase();
  return status === 'read' ? 'read' : status === 'to read' || status === 'to_read' || status === 'toread' ? 'to read' : '';
}

function normalizeGenres(value) {
  const source = Array.isArray(value) ? value : value === undefined || value === null
    ? []
    : typeof value === 'string' ? value.split(',') : [value];
  return [...new Set(source.map((genre) => String(genre).trim()).filter(Boolean))];
}

function safeLink(link) {
  try {
    const url = new URL(link);
    return ['http:', 'https:'].includes(url.protocol) ? url.href : '';
  } catch {
    return '';
  }
}

function normalizeImportedBook(record) {
  if (!record || typeof record !== 'object' || Array.isArray(record)) {
    throw new Error('Each book must be a JSON object.');
  }
  const title = String(record.title ?? record.titel ?? '').trim();
  const author = String(record.author ?? record.autor ?? '').trim();
  const status = normalizeStatus(record.status);
  if (!title) throw new Error('Every book needs a title.');
  if (!author) throw new Error(`"${title}" needs an author.`);
  if (!status) throw new Error(`"${title}" has an invalid status. Use "read" or "to read".`);
  const rating = record.rating === null || record.rating === '' || record.rating === undefined
    ? null
    : Number(record.rating);
  if (rating !== null && (!Number.isInteger(rating) || rating < 1 || rating > 5)) {
    throw new Error(`"${title}" has an invalid rating. Use 1 to 5 or leave it blank.`);
  }
  return {
    title,
    author,
    status,
    genres: normalizeGenres(record.genres ?? record.genre),
    rating,
    comment: String(record.comment ?? '').trim(),
    link: String(record.link ?? '').trim(),
  };
}

export function mountBooksView(root, { listBooks, saveBook, deleteBook }) {
  let books = [];
  let mode = 'library';
  let section = 'all';
  let searchTerm = '';
  let editingId = null;
  let importText = '';
  let importPreview = [];
  let importError = '';
  let importChoices = {};

  async function refresh() {
    books = await listBooks();
  }

  function statusLabel(status) {
    return status === 'read' ? 'Read' : 'To read';
  }

  function renderCard(book) {
    return `
      <article class="panel recipe-card book-card">
        <div class="recipe-card-actions">
          <button type="button" class="primary recipe-cook-button" data-edit-book="${escapeHtml(book.id)}">
            <strong>${escapeHtml(book.title)}</strong>
          </button>
          <button type="button" class="secondary compact-icon-button" data-edit-book="${escapeHtml(book.id)}" aria-label="Edit ${escapeHtml(book.title)}" title="Edit book">✎</button>
          <button type="button" class="secondary compact-icon-button" data-delete-book="${escapeHtml(book.id)}" aria-label="Delete ${escapeHtml(book.title)}" title="Delete book">×</button>
        </div>
        <p class="muted-text">${escapeHtml(book.author)} · ${statusLabel(book.status)}${book.rating ? ` · ${'★'.repeat(book.rating)}${'☆'.repeat(5 - book.rating)}` : ' · Unrated'}</p>
        ${book.genres?.length ? `<p>${book.genres.map((genre) => `<span class="recipe-tag">${escapeHtml(genre)}</span>`).join('')}</p>` : ''}
        ${book.comment ? `<p>${escapeHtml(book.comment)}</p>` : ''}
        ${safeLink(book.link) ? `<p><a href="${escapeHtml(safeLink(book.link))}" target="_blank" rel="noopener noreferrer">Open link</a></p>` : ''}
      </article>
    `;
  }

  function visibleBooks() {
    const query = searchTerm.trim().toLowerCase();
    return books.filter((book) => {
      if (section === 'read' && book.status !== 'read') return false;
      if (section === 'to-read' && book.status !== 'to read') return false;
      if (!query) return true;
      return [book.title, book.author, book.status, ...(book.genres || []), book.comment, book.link]
        .some((value) => String(value || '').toLowerCase().includes(query));
    });
  }

  function renderLibrary() {
    mode = 'library';
    root.innerHTML = `
      <div class="panel home-create-panel">
        <div class="home-create-toolbar">
          <div class="home-create-actions">
            ${renderButton({ label: 'New book', variant: 'selected-metric-chip home-create-chip', attributes: { 'data-new-book': true } })}
            ${renderButton({ label: 'Import JSON', variant: 'selected-metric-chip home-create-chip', attributes: { 'data-import-books': true } })}
            ${renderButton({ label: 'Copy read JSON', variant: 'selected-metric-chip home-create-chip', attributes: { 'data-copy-read-books': true } })}
          </div>
        </div>
      </div>
      <div class="panel">
        <div class="segmented-control book-status-tabs" aria-label="Book status">
          <button type="button" class="segment ${section === 'all' ? 'active' : ''}" data-book-section="all">All</button>
          <button type="button" class="segment ${section === 'read' ? 'active' : ''}" data-book-section="read">Read</button>
          <button type="button" class="segment ${section === 'to-read' ? 'active' : ''}" data-book-section="to-read">To read</button>
        </div>
        <label for="bookSearch" style="display: block; margin-top: 16px;">Search books
          <input id="bookSearch" class="search-field" type="search" placeholder="Title, author, genre, status..." value="${escapeHtml(searchTerm)}" />
        </label>
        <div class="list recipe-list">${visibleBooks().map(renderCard).join('') || '<p class="muted-text">No matching books.</p>'}</div>
      </div>
    `;
  }

  function bookFormMarkup(book = {}) {
    return `
      ${renderBackButton('data-back-to-books')}
      <div class="panel">
        <h2 class="workflow-card-heading">${book.id ? 'Edit book' : 'New book'}</h2>
        <form id="bookForm" class="stacked-form">
          <label>Title<input name="title" required value="${escapeHtml(book.title || '')}" /></label>
          <label>Author<input name="author" required value="${escapeHtml(book.author || '')}" /></label>
          <label>Status
            <select name="status" required>
              <option value="read" ${book.status === 'read' ? 'selected' : ''}>Read</option>
              <option value="to read" ${book.status === 'to read' || !book.status ? 'selected' : ''}>To read</option>
            </select>
          </label>
          <label>Genres (comma separated)<input name="genres" value="${escapeHtml((book.genres || []).join(', '))}" /></label>
          <label>Rating
            <select name="rating">
              <option value="">Unrated</option>
              ${[1, 2, 3, 4, 5].map((rating) => `<option value="${rating}" ${book.rating === rating ? 'selected' : ''}>${rating}</option>`).join('')}
            </select>
          </label>
          <label>Comment<textarea name="comment" rows="4">${escapeHtml(book.comment || '')}</textarea></label>
          <label>Link<input name="link" type="url" value="${escapeHtml(book.link || '')}" /></label>
          <div class="workout-form-actions">
            ${renderButton({ label: 'Save', variant: 'primary', type: 'submit' })}
            ${renderButton({ label: 'Cancel', variant: 'secondary', attributes: { 'data-back-to-books': true } })}
          </div>
        </form>
      </div>
    `;
  }

  function renderEditor() {
    mode = 'editor';
    root.innerHTML = bookFormMarkup(books.find((book) => book.id === editingId) || {});
  }

  function duplicatesFor(preview) {
    return preview.filter((item) => books.some((book) =>
      book.title.trim().toLowerCase() === item.title.trim().toLowerCase()
      && book.author.trim().toLowerCase() === item.author.trim().toLowerCase()
    ));
  }

  function renderImport() {
    mode = 'import';
    const duplicates = duplicatesFor(importPreview);
    root.innerHTML = `
      ${renderBackButton('data-back-to-books')}
      <div class="panel">
        <h2 class="workflow-card-heading">Import books JSON</h2>
        <p class="muted-text">Paste a JSON array containing title/titel, author/autor, status, genres/genre, rating, comment, and link.</p>
        <label>JSON
          <textarea id="booksImportText" rows="12" placeholder='[{ "title": "Example", "author": "Author", "status": "read" }]'>${escapeHtml(importText)}</textarea>
        </label>
        ${importError ? `<p class="muted-text">${escapeHtml(importError)}</p>` : ''}
        ${renderButton({ label: 'Preview import', variant: 'primary', attributes: { 'data-preview-books': true } })}
        ${importPreview.length ? `
          <h3>Import preview</h3>
          <div class="list">
            ${importPreview.map((book, index) => {
              const duplicate = duplicates.includes(book);
              if (!duplicate) return `<p><strong>${escapeHtml(book.title)}</strong> — ${escapeHtml(book.author)} (new)</p>`;
              const existing = books.find((item) =>
                item.title.trim().toLowerCase() === book.title.trim().toLowerCase()
                && item.author.trim().toLowerCase() === book.author.trim().toLowerCase()
              );
              importChoices[index] ??= 'skip';
              return `
                <label><strong>${escapeHtml(book.title)}</strong> — ${escapeHtml(book.author)} (duplicate)
                  <select data-book-import-choice="${index}">
                    <option value="skip" ${importChoices[index] === 'skip' ? 'selected' : ''}>Skip</option>
                    <option value="update" ${importChoices[index] === 'update' ? 'selected' : ''}>Update existing</option>
                    <option value="create" ${importChoices[index] === 'create' ? 'selected' : ''}>Create separately</option>
                  </select>
                </label>
                <input type="hidden" data-existing-book-id="${existing?.id || ''}" />
              `;
            }).join('')}
          </div>
          ${renderButton({ label: 'Import', variant: 'primary', attributes: { 'data-confirm-books-import': true } })}
        ` : ''}
      </div>
    `;
  }

  function render() {
    if (mode === 'editor') renderEditor();
    else if (mode === 'import') renderImport();
    else renderLibrary();
  }

  root.addEventListener('click', async (event) => {
    const back = event.target.closest('[data-back-to-books]');
    if (back) {
      editingId = null;
      mode = 'library';
      await refresh();
      render();
      return;
    }
    if (event.target.closest('[data-new-book]')) {
      editingId = null;
      renderEditor();
      return;
    }
    if (event.target.closest('[data-import-books]')) {
      renderImport();
      return;
    }
    if (event.target.closest('[data-copy-read-books]')) {
      const readBooks = books.filter((book) => book.status === 'read');
      try {
        await navigator.clipboard.writeText(JSON.stringify(readBooks, null, 2));
        event.target.closest('[data-copy-read-books]').textContent = 'Copied';
      } catch {
        window.alert('Clipboard access is unavailable.');
      }
      return;
    }
    if (event.target.closest('[data-preview-books]')) {
      importText = root.querySelector('#booksImportText').value;
      importError = '';
      importPreview = [];
      try {
        const parsed = JSON.parse(importText);
        const records = Array.isArray(parsed) ? parsed : parsed?.books;
        if (!Array.isArray(records)) throw new Error('JSON must be a top-level array or an object with a books array.');
        importPreview = records.map(normalizeImportedBook);
        importChoices = {};
      } catch (error) {
        importError = error.message;
      }
      renderImport();
      return;
    }
    if (event.target.closest('[data-confirm-books-import]')) {
      root.querySelectorAll('[data-book-import-choice]').forEach((select) => {
        importChoices[select.dataset.bookImportChoice] = select.value;
      });
      const duplicates = duplicatesFor(importPreview);
      for (let index = 0; index < importPreview.length; index += 1) {
        const book = importPreview[index];
        const existing = books.find((item) =>
          item.title.trim().toLowerCase() === book.title.trim().toLowerCase()
          && item.author.trim().toLowerCase() === book.author.trim().toLowerCase()
        );
        if (existing) {
          const choice = importChoices[index] || 'skip';
          if (choice === 'update') await saveBook({ ...book, id: existing.id });
          if (choice === 'create') await saveBook(book);
        } else {
          await saveBook(book);
        }
      }
      importText = '';
      importPreview = [];
      importChoices = {};
      await refresh();
      renderLibrary();
      return;
    }
    const editButton = event.target.closest('[data-edit-book]');
    if (editButton) {
      editingId = editButton.dataset.editBook;
      renderEditor();
      return;
    }
    const deleteButton = event.target.closest('[data-delete-book]');
    if (deleteButton) {
      const book = books.find((item) => item.id === deleteButton.dataset.deleteBook);
      if (book && window.confirm(`Delete "${book.title}"?`)) {
        await deleteBook(book.id);
        await refresh();
        renderLibrary();
      }
      return;
    }
    const sectionButton = event.target.closest('[data-book-section]');
    if (sectionButton) {
      section = sectionButton.dataset.bookSection;
      renderLibrary();
    }
  });

  root.addEventListener('input', (event) => {
    if (event.target.id === 'bookSearch') {
      searchTerm = event.target.value;
      const panel = event.target.closest('.panel');
      const list = panel?.querySelector('.recipe-list');
      if (list) list.innerHTML = visibleBooks().map(renderCard).join('') || '<p class="muted-text">No matching books.</p>';
    }
  });

  root.addEventListener('change', (event) => {
    if (event.target.matches('[data-book-import-choice]')) {
      importChoices[event.target.dataset.bookImportChoice] = event.target.value;
    }
  });

  root.addEventListener('submit', async (event) => {
    if (event.target.id !== 'bookForm') return;
    event.preventDefault();
    const form = event.target;
    await saveBook({
      id: editingId || undefined,
      title: form.elements.title.value,
      author: form.elements.author.value,
      status: form.elements.status.value,
      genres: form.elements.genres.value,
      rating: form.elements.rating.value,
      comment: form.elements.comment.value,
      link: form.elements.link.value,
    });
    editingId = null;
    await refresh();
    renderLibrary();
  });

  return {
    async render() {
      await refresh();
      render();
    },
  };
}
