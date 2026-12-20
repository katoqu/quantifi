import { parseRecipeImportJson } from './recipe-model.js';

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}[character]));

function yieldLabel(recipe) {
  const amount = recipe.yield?.amount;
  if (!amount) return 'Yield not specified';
  const unit = recipe.yield?.unit === 'servings' ? 'servings' : recipe.yield?.unit;
  return `${amount} ${unit || ''}`.trim();
}

export function mountRecipesView(root, { listRecipes, saveRecipe }) {
  let recipes = [];
  let pendingImport = null;

  const renderLibrary = () => {
    const library = root.querySelector('#recipeLibrary');
    if (!recipes.length) {
      library.innerHTML = '<p class="muted-text">No recipes saved yet.</p>';
      return;
    }
    library.innerHTML = recipes.map((recipe) => `
      <article class="panel recipe-card">
        <h3>${escapeHtml(recipe.name)}</h3>
        <p class="muted-text">${escapeHtml(yieldLabel(recipe))}</p>
        ${recipe.tags?.length ? `<p>${recipe.tags.map((tag) => `<span class="recipe-tag">${escapeHtml(tag)}</span>`).join('')}</p>` : ''}
        ${recipe.description ? `<p>${escapeHtml(recipe.description)}</p>` : ''}
      </article>
    `).join('');
  };

  root.innerHTML = `
    <nav class="workflow-section-switch" aria-label="Recipes">
      <button type="button" class="active" data-recipe-page="library" aria-pressed="true">Library</button>
      <button type="button" data-recipe-page="import" aria-pressed="false">Import JSON</button>
    </nav>
    <section data-recipe-section="library">
      <div class="panel workflow-card">
        <h2 class="workflow-card-heading">Recipes</h2>
        <div id="recipeLibrary"></div>
      </div>
    </section>
    <section data-recipe-section="import" class="hidden">
      <div class="panel workflow-card">
        <label for="recipeJsonInput">Paste recipe JSON
          <textarea id="recipeJsonInput" rows="14" spellcheck="false" placeholder='{"name":"Nudelgericht","yield":{"amount":4,"unit":"servings"},...}'></textarea>
        </label>
        <div class="recipe-actions">
          <button id="recipeReviewButton" type="button" class="primary">Review import</button>
          <button id="recipeFileButton" type="button" class="secondary">Choose JSON file</button>
          <input id="recipeFileInput" type="file" accept=".json,application/json" hidden />
        </div>
        <div id="recipeImportReview" class="hidden" aria-live="polite">
          <h3>Review import</h3>
          <p id="recipeImportWarnings" class="info-banner warning hidden"></p>
          <pre id="recipeImportPreview" class="recipe-import-preview"></pre>
          <div class="recipe-actions">
            <button id="recipeImportSave" type="button" class="primary">Save recipe</button>
            <button id="recipeImportCancel" type="button" class="secondary">Cancel</button>
          </div>
        </div>
      </div>
    </section>
  `;

  const showPage = (page) => {
    root.querySelectorAll('[data-recipe-page]').forEach((button) => {
      const active = button.dataset.recipePage === page;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', String(active));
    });
    root.querySelectorAll('[data-recipe-section]').forEach((section) => {
      section.classList.toggle('hidden', section.dataset.recipeSection !== page);
    });
  };

  const reviewText = (text) => {
    try {
      const result = parseRecipeImportJson(text);
      pendingImport = result.recipe;
      const warnings = root.querySelector('#recipeImportWarnings');
      warnings.textContent = result.warnings.length ? result.warnings.join(' • ') : '';
      warnings.classList.toggle('hidden', !result.warnings.length);
      root.querySelector('#recipeImportPreview').textContent = JSON.stringify(result.recipe, null, 2);
      root.querySelector('#recipeImportReview').classList.remove('hidden');
    } catch (error) {
      pendingImport = null;
      const warnings = root.querySelector('#recipeImportWarnings');
      warnings.textContent = error.message;
      warnings.classList.remove('hidden');
      root.querySelector('#recipeImportReview').classList.add('hidden');
    }
  };

  root.querySelectorAll('[data-recipe-page]').forEach((button) => {
    button.addEventListener('click', () => showPage(button.dataset.recipePage));
  });
  root.querySelector('#recipeReviewButton').addEventListener('click', () => {
    reviewText(root.querySelector('#recipeJsonInput').value);
  });
  root.querySelector('#recipeFileButton').addEventListener('click', () => {
    root.querySelector('#recipeFileInput').click();
  });
  root.querySelector('#recipeFileInput').addEventListener('change', async (event) => {
    const [file] = event.target.files;
    if (!file) return;
    const text = await file.text();
    root.querySelector('#recipeJsonInput').value = text;
    reviewText(text);
  });
  root.querySelector('#recipeImportCancel').addEventListener('click', () => {
    pendingImport = null;
    root.querySelector('#recipeImportReview').classList.add('hidden');
  });
  root.querySelector('#recipeImportSave').addEventListener('click', async () => {
    if (!pendingImport) return;
    await saveRecipe(pendingImport);
    pendingImport = null;
    root.querySelector('#recipeImportReview').classList.add('hidden');
    root.querySelector('#recipeJsonInput').value = '';
    await render();
    showPage('library');
  });

  async function render() {
    recipes = await listRecipes();
    renderLibrary();
  }

  render();
  return { render };
}
