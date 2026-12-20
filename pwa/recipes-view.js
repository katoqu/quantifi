import { parseRecipeImportJson } from './recipe-model.js';
import {
  formatExactQuantity,
  formatPracticalQuantity,
  quantityNeedsNonlinearWarning,
  scaleRecipe,
} from './recipe-scale.js';
import { matchesRecipeSearch } from './recipe-search.js';
import { renderBackButton } from './ui-buttons.js';

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&#39;',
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
  let mode = 'library';
  let selectedRecipeId = null;
  let targetYield = null;
  let showExact = false;

  const progressKey = (recipeId) => `quantifi-recipe-progress-${recipeId}`;
  const loadProgress = (recipeId) => {
    try {
      return JSON.parse(localStorage.getItem(progressKey(recipeId)) || '{}');
    } catch {
      return {};
    }
  };
  const saveProgress = (recipeId, progress) => {
    localStorage.setItem(progressKey(recipeId), JSON.stringify(progress));
  };

  const renderRecipeCards = (query = '') => {
    const filteredRecipes = recipes.filter((recipe) => matchesRecipeSearch(recipe, query));
    const recipeCards = filteredRecipes.map((recipe) => `
      <article class="panel recipe-card">
        <button type="button" class="primary recipe-cook-button" data-open-recipe="${escapeHtml(recipe.id)}">
          Cook <strong>${escapeHtml(recipe.name)}</strong>
        </button>
        <p class="muted-text recipe-yield">${escapeHtml(yieldLabel(recipe))}</p>
        ${recipe.tags?.length ? `<p>${recipe.tags.map((tag) => `<span class="recipe-tag">${escapeHtml(tag)}</span>`).join('')}</p>` : ''}
        ${recipe.description ? `<p>${escapeHtml(recipe.description)}</p>` : ''}
      </article>
    `).join('');
    root.querySelector('#recipeList').innerHTML = recipeCards
      || `<p class="muted-text">${query ? 'No matching recipes.' : 'No recipes yet. Import or create one to get started.'}</p>`;
  };

  const renderSearchSuggestions = (query = '') => {
    const suggestions = new Set();
    for (const recipe of recipes) {
      if (!matchesRecipeSearch(recipe, query)) continue;
      suggestions.add(recipe.name);
      for (const tag of recipe.tags || []) suggestions.add(tag);
      for (const section of recipe.sections || []) {
        for (const ingredient of section.ingredients || []) {
          if (ingredient.item) suggestions.add(ingredient.item);
        }
      }
    }
    root.querySelector('#recipeSearchSuggestions').innerHTML = [...suggestions]
      .slice(0, 20)
      .map((suggestion) => `<option value="${escapeHtml(suggestion)}"></option>`)
      .join('');
  };

  const renderLibrary = () => {
    root.innerHTML = `
      <div class="panel home-create-panel recipe-create-panel">
        <div class="home-create-toolbar">
          <div class="home-create-actions">
            <button type="button" class="selected-metric-chip home-create-chip" data-recipe-mode="create">Create Recipe</button>
            <button type="button" class="selected-metric-chip home-create-chip" data-recipe-mode="import">Import Recipe</button>
          </div>
        </div>
      </div>
      <div class="panel">
        <label for="recipeSearch">Search recipes
          <input id="recipeSearch" class="search-field" type="search" list="recipeSearchSuggestions" placeholder="Name, tag, description, or ingredient" autocomplete="off" />
          <datalist id="recipeSearchSuggestions"></datalist>
        </label>
        <div id="recipeList" class="list recipe-list"></div>
      </div>
    `;

    root.querySelector('[data-recipe-mode="create"]').addEventListener('click', () => {
      mode = 'create';
      renderCreate();
    });
    root.querySelector('[data-recipe-mode="import"]').addEventListener('click', () => {
      mode = 'import';
      renderImport();
    });

    const searchInput = root.querySelector('#recipeSearch');
    searchInput.addEventListener('input', () => {
      renderRecipeCards(searchInput.value);
      renderSearchSuggestions(searchInput.value);
    });
    root.querySelector('#recipeList').addEventListener('click', (event) => {
      const button = event.target.closest('[data-open-recipe]');
      if (!button) return;
      selectedRecipeId = button.dataset.openRecipe;
      targetYield = null;
      mode = 'cook';
      renderCookingView();
    });
    renderSearchSuggestions();
    renderRecipeCards();
  };

  const renderCreate = () => {
    root.innerHTML = `
      ${renderBackButton('data-back-to-recipes')}
      <div class="panel workflow-card">
        <h2 class="workflow-card-heading">Create Recipe</h2>
        <p>Manual recipe editing is coming later.</p>
        <p class="muted-text">For now, use Import Recipe to add a recipe from JSON.</p>
        <button type="button" class="primary" data-create-import>Import Recipe</button>
      </div>
    `;
    root.querySelector('[data-back-to-recipes]').addEventListener('click', renderLibrary);
    root.querySelector('[data-create-import]').addEventListener('click', () => {
      mode = 'import';
      renderImport();
    });
  };

  const renderImport = () => {
    root.innerHTML = `
      ${renderBackButton('data-back-to-recipes')}
      <div class="panel workflow-card">
        <h2 class="workflow-card-heading">Import Recipe</h2>
        <label for="recipeJsonInput">Paste recipe JSON
          <textarea id="recipeJsonInput" rows="14" spellcheck="false" placeholder='{"name":"Nudelgericht","yield":{"amount":4,"unit":"servings"},...}'></textarea>
        </label>
        <div class="recipe-actions">
          <button id="recipeReviewButton" type="button" class="primary">Review JSON</button>
          <button id="recipeFileButton" type="button" class="secondary">Choose JSON file</button>
          <input id="recipeFileInput" type="file" accept=".json,application/json" hidden />
        </div>
        <div id="recipeImportReview" class="hidden" aria-live="polite">
          <h3>Review import</h3>
          <p id="recipeImportWarnings" class="info-banner warning hidden"></p>
          <pre id="recipeImportPreview" class="recipe-import-preview"></pre>
          <div class="recipe-actions">
            <button id="recipeImportSave" type="button" class="primary">Import recipe</button>
            <button id="recipeImportCancel" type="button" class="secondary">Cancel</button>
          </div>
        </div>
      </div>
    `;

    root.querySelector('[data-back-to-recipes]').addEventListener('click', renderLibrary);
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
      await render();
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

  function renderCookingView() {
    const recipe = recipes.find((item) => item.id === selectedRecipeId);
    if (!recipe) {
      mode = 'library';
      renderLibrary();
      return;
    }
    if (targetYield == null) targetYield = Number(recipe.yield?.amount) || 1;

    let scaled;
    try {
      scaled = scaleRecipe(recipe, targetYield);
    } catch (error) {
      root.innerHTML = `${renderBackButton('data-back-to-recipes')}<div class="panel">${escapeHtml(error.message)}</div>`;
      root.querySelector('[data-back-to-recipes]').addEventListener('click', renderLibrary);
      return;
    }

    const progress = loadProgress(recipe.id);
    const ingredientRows = scaled.sections.map((section, sectionIndex) => `
      ${section.name ? `<h3>${escapeHtml(section.name)}</h3>` : ''}
      ${(section.ingredients || []).map((ingredient, ingredientIndex) => {
        const key = `ingredient-${sectionIndex}-${ingredientIndex}`;
        const hasQuantity = Number.isFinite(Number(ingredient.scaledQuantity));
        const practical = hasQuantity
          ? `${formatPracticalQuantity(ingredient.scaledQuantity, ingredient.unit)}${ingredient.unit ? ` ${escapeHtml(ingredient.unit)}` : ''}`
          : '';
        const exact = hasQuantity
          ? `${formatExactQuantity(ingredient.scaledQuantity)}${ingredient.unit ? ` ${escapeHtml(ingredient.unit)}` : ''}`
          : '';
        const differs = practical !== exact;
        const warning = quantityNeedsNonlinearWarning(ingredient.item, ingredient.unit);
        return `
          <label class="recipe-check-row">
            <input type="checkbox" data-progress-key="${key}" ${progress[key] ? 'checked' : ''} />
            <span>
              ${hasQuantity ? `<strong>${practical}</strong>${showExact && differs ? ` <span class="muted-text">(exact: ${exact})</span>` : ''} ` : ''}
              ${escapeHtml(ingredient.item || ingredient.text || '')}
              ${warning ? '<span class="recipe-warning">May not scale linearly</span>' : ''}
            </span>
          </label>
        `;
      }).join('')}
    `).join('');
    const stepRows = (recipe.steps || []).map((step, index) => {
      const key = `step-${index}`;
      return `
        <label class="recipe-check-row">
          <input type="checkbox" data-progress-key="${key}" ${progress[key] ? 'checked' : ''} />
          <span><strong>${index + 1}.</strong> ${escapeHtml(step.text)}
            ${step.tricks ? `<span class="recipe-tip">Tip: ${escapeHtml(step.tricks)}</span>` : ''}
          </span>
        </label>
      `;
    }).join('');

    root.innerHTML = `
      ${renderBackButton('data-back-to-recipes')}
      <div class="panel workflow-card">
        <h2>${escapeHtml(recipe.name)}</h2>
        ${recipe.description ? `<p>${escapeHtml(recipe.description)}</p>` : ''}
        <div class="recipe-yield-controls">
          <label>Yield / people<input id="recipeTargetYield" type="number" min="0.25" step="0.25" value="${escapeHtml(targetYield)}" /></label>
          <button type="button" id="recipeResetYield" class="secondary">Reset</button>
          <label class="recipe-exact-toggle"><input id="recipeShowExact" type="checkbox" ${showExact ? 'checked' : ''} />Show exact values</label>
        </div>
        ${recipe.tricks?.length ? `<p class="recipe-tip"><strong>Tricks:</strong> ${recipe.tricks.map(escapeHtml).join(' • ')}</p>` : ''}
      </div>
      <div class="recipe-cooking-layout">
        <section class="panel"><h2>Ingredients</h2>${ingredientRows || '<p class="muted-text">No ingredients.</p>'}</section>
        <section class="panel"><h2>Steps</h2>${stepRows || '<p class="muted-text">No steps.</p>'}</section>
      </div>
    `;

    root.querySelector('[data-back-to-recipes]').addEventListener('click', renderLibrary);
    root.querySelector('#recipeTargetYield').addEventListener('change', (event) => {
      const value = Number(event.target.value);
      if (!Number.isFinite(value) || value <= 0) return;
      targetYield = value;
      renderCookingView();
    });
    root.querySelector('#recipeResetYield').addEventListener('click', () => {
      targetYield = Number(recipe.yield?.amount) || 1;
      renderCookingView();
    });
    root.querySelector('#recipeShowExact').addEventListener('change', (event) => {
      showExact = event.target.checked;
      renderCookingView();
    });
    root.querySelectorAll('[data-progress-key]').forEach((checkbox) => {
      checkbox.addEventListener('change', () => {
        const current = loadProgress(recipe.id);
        current[checkbox.dataset.progressKey] = checkbox.checked;
        saveProgress(recipe.id, current);
      });
    });
  }

  async function render() {
    recipes = await listRecipes();
    if (mode === 'library') renderLibrary();
    else if (mode === 'create') renderCreate();
    else if (mode === 'import') renderImport();
    else if (mode === 'cook') renderCookingView();
  }

  render();
  return { render };
}
