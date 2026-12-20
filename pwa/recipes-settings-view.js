import { renderBackButton } from './ui-buttons.js';

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}[character]));

export function mountRecipesSettingsView(root, { listRecipes, deleteRecipe }) {
  let recipes = [];

  function render() {
    root.innerHTML = `
      ${renderBackButton({ 'data-recipe-settings-back': true })}
      <div class="panel workflow-card">
        <h2 class="workflow-card-heading">Delete recipes</h2>
        <p class="muted-text">Deletion is permanent. Export a recipe first if you may need it again.</p>
        <label for="recipeDeleteSearch">Search recipes
          <input id="recipeDeleteSearch" class="search-field" type="search" list="recipeDeleteSuggestions" placeholder="Search recipes..." autocomplete="off" />
          <datalist id="recipeDeleteSuggestions"></datalist>
        </label>
        <div id="recipeDeleteList" class="list recipe-delete-list"></div>
      </div>
    `;
    root.querySelector('[data-recipe-settings-back]').addEventListener('click', () => {
      root.dispatchEvent(new CustomEvent('recipe-settings-close', { bubbles: true }));
    });
    root.querySelector('#recipeDeleteSearch').addEventListener('input', (event) => {
      renderList(event.target.value);
    });
    root.querySelector('#recipeDeleteList').addEventListener('click', async (event) => {
      const button = event.target.closest('[data-delete-recipe]');
      if (!button) return;
      const recipe = recipes.find((item) => item.id === button.dataset.deleteRecipe);
      if (!recipe) return;
      if (!window.confirm(`Delete "${recipe.name}"? This cannot be undone.`)) return;
      await deleteRecipe(recipe.id);
      await refresh();
    });
    renderSuggestions('');
    renderList('');
  }

  function renderSuggestions(query) {
    const suggestions = root.querySelector('#recipeDeleteSuggestions');
    if (!suggestions) return;
    const lowerQuery = String(query || '').trim().toLowerCase();
    suggestions.innerHTML = recipes
      .filter((recipe) => !lowerQuery || String(recipe.name || '').toLowerCase().includes(lowerQuery))
      .slice(0, 30)
      .map((recipe) => `<option value="${escapeHtml(recipe.name)}"></option>`)
      .join('');
  }

  function renderList(query) {
    const list = root.querySelector('#recipeDeleteList');
    if (!list) return;
    const lowerQuery = String(query || '').trim().toLowerCase();
    const matches = recipes.filter((recipe) => (
      !lowerQuery
      || String(recipe.name || '').toLowerCase().includes(lowerQuery)
      || String(recipe.description || '').toLowerCase().includes(lowerQuery)
      || (recipe.tags || []).some((tag) => String(tag).toLowerCase().includes(lowerQuery))
    ));
    list.innerHTML = matches.length
      ? matches.map((recipe) => `
        <article class="panel recipe-delete-row">
          <div>
            <strong>${escapeHtml(recipe.name)}</strong>
            ${recipe.description ? `<p class="muted-text">${escapeHtml(recipe.description)}</p>` : ''}
          </div>
          <button type="button" class="secondary" data-delete-recipe="${escapeHtml(recipe.id)}">Delete</button>
        </article>
      `).join('')
      : '<p class="muted-text">No matching recipes.</p>';
  }

  async function refresh() {
    recipes = await listRecipes();
    render();
  }

  refresh();
  return { refresh };
}
