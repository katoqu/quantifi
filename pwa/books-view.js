import { renderBackButton, renderButton } from './ui-buttons.js';
import { parseBooksJson } from './books-import.js';
import { escapeHtml, safeLink } from './dom-utils.js';
import { icon } from './icons.js';
import { renderActionCard } from './action-card.js';
import { buildRecommendationPrompt, filterBooks, findBookDuplicate, planBookImport, sortBooks } from './books-model.js';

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
  let sortOrder = 'recent';

  async function refresh() {
    books = await listBooks();
  }

  function statusLabel(status) {
    return status === 'read' ? 'Read' : 'To read';
  }

  function renderCard(book) {
    const ratingStr = book.rating ? `${'★'.repeat(book.rating)}${'☆'.repeat(5 - book.rating)}` : '☆'.repeat(5);
    const actions = [
      `<button type="button" class="secondary compact-icon-button" data-edit-book="${escapeHtml(book.id)}" aria-label="Edit ${escapeHtml(book.title)}" title="Edit book">${icon('pencil', 16)}</button>`,
      `<button type="button" class="secondary compact-icon-button" data-delete-book="${escapeHtml(book.id)}" aria-label="Delete ${escapeHtml(book.title)}" title="Delete book">${icon('trash', 16)}</button>`,
    ].join('');

    const detailParts = [book.author, statusLabel(book.status), ratingStr].filter(Boolean);
    const MAX_VISIBLE_TAGS = 3;
    const visibleGenres = (book.genres || []).slice(0, MAX_VISIBLE_TAGS);
    const hiddenCount = (book.genres || []).length - visibleGenres.length;
    const tags = visibleGenres.length
      ? visibleGenres.map((genre) => `<span class="recipe-tag">${escapeHtml(genre)}</span>`).join('')
        + (hiddenCount > 0 ? `<span class="recipe-tag-more">+${hiddenCount}</span>` : '')
      : '';

    const content = [
      book.comment ? `<p>${escapeHtml(book.comment)}</p>` : '',
      safeLink(book.link) ? `<p><a href="${escapeHtml(safeLink(book.link))}" target="_blank" rel="noopener noreferrer">Open link</a></p>` : '',
    ].filter(Boolean).join('');

    return renderActionCard({
      layout: 'split',
      title: book.title,
      details: detailParts,
      tags,
      actions,
      actionsPosition: 'inline',
      content,
      modifiers: ['book-card'],
    });
  }

  function visibleBooks() {
    const filtered = filterBooks(books, { section, query: searchTerm });
    return sortBooks(filtered, sortOrder);
  }

  function renderBookList(container) {
    if (!container) return;
    container.innerHTML = visibleBooks().map(renderCard).join('')
      || '<p class="muted-text">No matching books.</p>';
  }

  function renderLibrary() {
    mode = 'library';
    root.innerHTML = `
      <div class="panel home-create-panel">
        <div class="home-create-toolbar">
          <div class="home-create-actions">
            ${renderButton({ label: 'New book', variant: 'selected-metric-chip home-create-chip', attributes: { 'data-new-book': true } })}
            ${renderButton({ label: 'Import JSON', variant: 'selected-metric-chip home-create-chip', attributes: { 'data-import-books': true } })}
            ${renderButton({ label: 'Recommendation prompt', variant: 'selected-metric-chip home-create-chip', attributes: { 'data-book-prompt-open': true } })}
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
        <label for="bookSort" style="display: block; margin-top: 16px;">Sort books
          <select id="bookSort" class="search-field">
            <option value="recent" ${sortOrder === 'recent' ? 'selected' : ''}>Recently added or edited</option>
            <option value="rating" ${sortOrder === 'rating' ? 'selected' : ''}>Rating: high to low</option>
            <option value="title" ${sortOrder === 'title' ? 'selected' : ''}>Title</option>
          </select>
        </label>
        <div class="list recipe-list"></div>
      </div>
      <dialog class="workout-prompt-dialog" data-book-prompt-dialog aria-labelledby="bookPromptHeading">
        <div class="workout-prompt-dialog-content">
          <h2 id="bookPromptHeading" class="workflow-card-heading">Prompt for your LLM</h2>
          <p class="muted-text">Copy this prompt into your LLM and follow its instructions. It contains your read books and to-read list.</p>
          <textarea data-book-prompt readonly rows="22" aria-label="Book recommendation prompt"></textarea>
          <div class="workout-exercise-actions">
            ${renderButton({ label: 'Copy prompt', variant: 'primary', attributes: { 'data-book-prompt-copy': true } })}
            ${renderButton({ label: 'Close', attributes: { 'data-book-prompt-close': true } })}
          </div>
          <p data-book-prompt-status aria-live="polite"></p>
        </div>
      </dialog>
    `;
    renderBookList(root.querySelector('.recipe-list'));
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
    return preview.filter((item) => findBookDuplicate(books, item));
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
              const existing = findBookDuplicate(books, book);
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
    if (event.target.closest('[data-book-prompt-open]')) {
      root.querySelector('[data-book-prompt]').value = buildRecommendationPrompt(books);
      root.querySelector('[data-book-prompt-dialog]').showModal();
      return;
    }
    if (event.target.closest('[data-book-prompt-close]')) {
      root.querySelector('[data-book-prompt-dialog]').close();
      return;
    }
    if (event.target.closest('[data-book-prompt-copy]')) {
      const status = root.querySelector('[data-book-prompt-status]');
      try {
        if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is unavailable.');
        await navigator.clipboard.writeText(root.querySelector('[data-book-prompt]').value);
        status.textContent = 'Prompt copied. Paste it into your LLM.';
      } catch (error) {
        status.textContent = `Could not copy the prompt: ${error.message} Select the prompt above and copy it manually.`;
      }
      return;
    }
    if (event.target.closest('[data-preview-books]')) {
      importText = root.querySelector('#booksImportText').value;
      importError = '';
      importPreview = [];
      try {
        importPreview = parseBooksJson(importText);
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
      for (const operation of planBookImport(books, importPreview, importChoices)) {
        if (operation.action === 'create' || operation.action === 'update') await saveBook(operation.book);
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
      renderBookList(event.target.closest('.panel')?.querySelector('.recipe-list'));
    }
  });

  root.addEventListener('change', (event) => {
    if (event.target.matches('[data-book-import-choice]')) {
      importChoices[event.target.dataset.bookImportChoice] = event.target.value;
    }
    if (event.target.id === 'bookSort') {
      sortOrder = event.target.value;
      renderBookList(event.target.closest('.panel')?.querySelector('.recipe-list'));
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
