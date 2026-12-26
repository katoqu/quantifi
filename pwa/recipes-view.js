import {
  applyRecipePartEdit,
  parseRecipeArchiveImportJson,
  parseRecipeImportJson,
  serializeRecipeIngredientLines,
} from './recipe-model.js';
import {
  formatExactQuantity,
  formatPracticalQuantity,
  quantityNeedsNonlinearWarning,
  scaleRecipe,
} from './recipe-scale.js';
import { matchesRecipeSearch } from './recipe-search.js';
import { renderBackButton, renderButton } from './ui-buttons.js';
import { mountRecipesSettingsView } from './recipes-settings-view.js';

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

function renderRecipeSectionHeading(title, part, label) {
  if (part && label) {
    return `
      <div class="recipe-section-heading">
        <h2>${escapeHtml(title)}</h2>
        <button type="button" class="recipe-section-edit compact-icon-button" data-edit-recipe-part="${escapeHtml(part)}" aria-label="${escapeHtml(label)}" title="${escapeHtml(label)}">✎</button>
      </div>
    `;
  }
  return `
    <div class="recipe-section-heading">
      <h2>${escapeHtml(title)}</h2>
    </div>
  `;
}

function downloadJson(filename, value) {
  const blob = new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

const RECIPE_CHATBOT_PROMPT = `Convert the recipe I provide into Quantifi recipe JSON.

Recipe content and descriptive values should remain in German. JSON keys and enum/control values must remain in English.
Preserve exact ingredient quantities and preparation details. Use metric units or recognized European household units:
g, kg, ml, l, TL, EL, Stück, Prise, Päckchen, Tasse, Bund, Scheibe.

Return only valid JSON in this exact structure; do not wrap it in Markdown fences:
{
  "schemaVersion": 1,
  "name": "German recipe name",
  "description": "German description",
  "source": "Optional source",
  "status": "unknown",
  "tags": ["German tag"],
  "yield": { "amount": 4, "unit": "servings" },
  "sections": [
    {
      "name": "German section name",
      "ingredients": [
        { "item": "German ingredient name", "quantity": 250, "unit": "g" },
        { "item": "German ingredient name", "text": "German free-text quantity or instruction" }
      ]
    }
  ],
  "steps": [
    { "text": "German step text", "tricks": "Optional German tip" }
  ],
  "tricks": ["Optional German tip"],
  "timings": { "prepMinutes": 15, "cookMinutes": 30 },
  "nutrition": {
    "basis": "whole recipe",
    "source": "LLM estimate",
    "confidence": "rough",
    "calories": 0,
    "protein_g": 0,
    "carbs_g": 0,
    "fat_g": 0,
    "fiber_g": 0,
    "saturated_fat_g": 0,
    "vegetables_g": 0,
    "assumptions": ["Optional assumptions"]
  }
}

Rules:
- name and yield are required.
- status must be unknown, tried, or untried.
- Use canonical structured ingredients when quantities and units are clear.
- Text-only quantities may use {"item":"...", "text":"..."}.
- Put ingredients in useful sections; use one section if the recipe has no groups.
- steps should be ordered objects with text; tricks are optional.
- timings and nutrition are optional. Do not invent nutrition unless I ask for estimates.
- If a unit is unclear or cannot be represented safely, preserve it clearly and do not silently convert it.
- Return JSON only.

Recipe to convert:
[Paste the complete recipe here]`;

export function mountRecipesView(root, { listRecipes, saveRecipe, deleteRecipe }) {
  let recipes = [];
  let pendingImport = null;
  let pendingImports = [];
  let mode = 'library';
  let selectedRecipeId = null;
  let targetYield = null;
  let showExact = false;
  let editingPart = null;
  let duplicateRecipe = null;
  let editingId = null;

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
        <div class="recipe-card-actions">
          <button type="button" class="primary recipe-cook-button" data-open-recipe="${escapeHtml(recipe.id)}">
            Cook <strong>${escapeHtml(recipe.name)}</strong>
          </button>
          <button type="button" class="secondary recipe-copy-button compact-icon-button" data-copy-recipe="${escapeHtml(recipe.id)}" aria-label="Copy ${escapeHtml(recipe.name)} JSON" title="Copy recipe JSON">⧉</button>
          <button type="button" class="secondary compact-icon-button" data-edit-recipe="${escapeHtml(recipe.id)}" aria-label="Edit ${escapeHtml(recipe.name)}" title="Edit recipe">✎</button>
          <button type="button" class="secondary compact-icon-button" data-delete-recipe="${escapeHtml(recipe.id)}" aria-label="Delete ${escapeHtml(recipe.name)}" title="Delete recipe">×</button>
        </div>
        <p class="muted-text recipe-yield">${escapeHtml(yieldLabel(recipe))}</p>
        ${recipe.tags?.length ? `<p>${recipe.tags.map((tag) => `<span class="recipe-tag">${escapeHtml(tag)}</span>`).join('')}</p>` : ''}
        ${recipe.description ? `<p>${escapeHtml(recipe.description)}</p>` : ''}
      </article>
    `).join('');
    root.querySelector('#recipeList').innerHTML = recipeCards
      || `<p class="muted-text">${query ? 'No matching recipes.' : 'No recipes yet. Import one to get started.'}</p>`;
  };

  function renderRecipeEditor() {
    let recipe = recipes.find((item) => String(item.id) === String(editingId));
    if (!recipe) {
      recipe = {
        id: '',
        name: '',
        description: '',
        source: '',
        status: 'unknown',
        yield: { amount: 1, unit: 'servings' },
        tags: [],
        sections: [{ name: '', ingredients: [] }],
        steps: [],
      };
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
          <span><strong>${index + 1}.</strong> ${escapeHtml(step.text)}
            ${step.tricks ? `<span class="recipe-tip">Tip: ${escapeHtml(step.tricks)}</span>` : ''}
          </span>
        </label>
      `;
    }).join('');

    root.innerHTML = `
      ${renderBackButton('data-back-to-recipes')}
      <div class="panel workflow-card">
        ${renderRecipeSectionHeading(editingPart === 'title-yield' ? 'Edit title and yield' : recipe.name, 'title-yield', 'Edit title and yield')}
        ${editingPart === 'title-yield' ? renderTitleYieldEditorFull(recipe) : `
          ${recipe.description ? `<p>${escapeHtml(recipe.description)}</p>` : ''}
          <div class="recipe-yield-controls">
            <label>Yield / people<input id="recipeTargetYield" type="number" min="0.25" step="0.25" value="${escapeHtml(targetYield)}" /></label>
            <button type="button" id="recipeResetYield" class="secondary">Reset</button>
            <label class="recipe-exact-toggle"><input id="recipeShowExact" type="checkbox" ${showExact ? 'checked' : ''} />Show exact values</label>
          </div>
          <p class="muted-text">${escapeHtml(yieldLabel(recipe))}</p>
          ${recipe.tags?.length ? `<p>${recipe.tags.map((tag) => `<span class="recipe-tag">${escapeHtml(tag)}</span>`).join('')}</p>` : ''}
          ${recipe.source ? `<p class="muted-text">Source: ${escapeHtml(recipe.source)}</p>` : ''}
          ${recipe.tricks?.length ? `<p class="recipe-tip"><strong>Tricks:</strong> ${recipe.tricks.map(escapeHtml).join(' • ')}</p>` : ''}
        `}
      </div>
      <div class="recipe-cooking-layout">
        <section class="panel">
          ${renderRecipeSectionHeading('Ingredients', 'ingredients', 'Edit ingredients')}
          ${editingPart === 'ingredients' ? renderIngredientsEditor(recipe) : `${ingredientRows || '<p class="muted-text">No ingredients.</p>'}`}
        </section>
        <section class="panel">
          ${renderRecipeSectionHeading('Steps', 'steps', 'Edit steps')}
          ${editingPart === 'steps' ? renderStepsEditor(recipe) : `${stepRows || '<p class="muted-text">No steps.</p>'}`}
        </section>
      </div>
      ${editingPart ? `
        <div class="recipe-part-editor">
          <div class="recipe-actions">
            ${renderButton({ label: 'Save', variant: 'primary', attributes: { 'data-save-recipe-part': editingPart } })}
            ${renderButton({ label: 'Cancel', variant: 'secondary', attributes: { 'data-cancel-recipe-part': true } })}
          </div>
        </div>
      ` : ''}
    `;

    root.querySelector('[data-back-to-recipes]').addEventListener('click', async () => {
      editingId = null;
      editingPart = null;
      mode = 'library';
      await render();
    });
    root.querySelectorAll('[data-edit-recipe-part]').forEach((button) => {
      button.addEventListener('click', () => {
        editingPart = button.dataset.editRecipePart;
        renderRecipeEditor();
      });
    });
    root.querySelector('#recipeTargetYield')?.addEventListener('change', (event) => {
      const value = Number(event.target.value);
      if (!Number.isFinite(value) || value <= 0) return;
      targetYield = value;
      renderRecipeEditor();
    });
    root.querySelector('#recipeResetYield')?.addEventListener('click', () => {
      targetYield = Number(recipe.yield?.amount) || 1;
      renderRecipeEditor();
    });
    root.querySelector('#recipeShowExact')?.addEventListener('change', (event) => {
      showExact = event.target.checked;
      renderRecipeEditor();
    });
    root.querySelector('[data-cancel-recipe-part]')?.addEventListener('click', () => {
      editingPart = null;
      renderRecipeEditor();
    });
    root.querySelectorAll('[data-save-recipe-part]').forEach((button) => {
      button.addEventListener('click', async () => {
        await saveRecipePart(button.dataset.saveRecipePart, recipe);
        editingPart = null;
        await render();
      });
    });
  }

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
            <button type="button" class="selected-metric-chip home-create-chip" data-new-recipe>New Recipe</button>
            <button type="button" class="selected-metric-chip home-create-chip" data-recipe-mode="import">Import Recipe</button>
            <button type="button" class="selected-metric-chip home-create-chip" id="recipeExportArchive">Export Archive</button>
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

    root.querySelector('[data-recipe-mode="import"]').addEventListener('click', () => {
      mode = 'import';
      renderImport();
    });
    root.querySelector('[data-new-recipe]').addEventListener('click', () => {
      editingId = null;
      renderEditor();
    });
    root.querySelector('#recipeExportArchive').addEventListener('click', () => {
      downloadJson('quantifi-recipes.json', { schemaVersion: 1, recipes });
    });

    const searchInput = root.querySelector('#recipeSearch');
    searchInput.addEventListener('input', () => {
      renderRecipeCards(searchInput.value);
      renderSearchSuggestions(searchInput.value);
    });
    root.querySelector('#recipeList').addEventListener('click', async (event) => {
      const copyButton = event.target.closest('[data-copy-recipe]');
      if (copyButton) {
        const copyId = copyButton.dataset.copyRecipe;
        const recipe = recipes.find((item) => String(item.id) === String(copyId));
        if (recipe) {
          const text = JSON.stringify(recipe, null, 2);
          try {
            if (!navigator.clipboard) throw new Error('Clipboard API unavailable');
            await navigator.clipboard.writeText(text);
          } catch {
            const textarea = document.createElement('textarea');
            textarea.value = text;
            document.body.append(textarea);
            textarea.select();
            document.execCommand('copy');
            textarea.remove();
          }
          copyButton.textContent = '✓';
          copyButton.title = 'Copied';
          setTimeout(() => {
            copyButton.textContent = '⧉';
            copyButton.title = 'Copy recipe JSON';
          }, 1200);
        }
        return;
      }
      const editButton = event.target.closest('[data-edit-recipe]');
      if (editButton) {
        editingId = editButton.dataset.editRecipe;
        renderEditor();
        return;
      }
      const deleteButton = event.target.closest('[data-delete-recipe]');
      if (deleteButton) {
        const deleteId = deleteButton.dataset.deleteRecipe;
        const recipe = recipes.find((item) => String(item.id) === String(deleteId));
        if (recipe && window.confirm(`Delete "${recipe.name}"?`)) {
          try {
            await deleteRecipe(recipe.id);
            await render();
          } catch (error) {
            window.alert(`Failed to delete recipe: ${error.message}`);
          }
        }
        return;
      }
      const button = event.target.closest('[data-open-recipe]');
      if (!button) return;
      selectedRecipeId = button.dataset.openRecipe;
      targetYield = null;
      editingPart = null;
      mode = 'cook';
      renderCookingView();
    });
    renderSearchSuggestions();
    renderRecipeCards();
  };

  function renderEditor() {
    mode = 'editor';
    editingPart = null;
    renderRecipeEditor();
  }

  const renderImport = () => {
    root.innerHTML = `
      ${renderBackButton('data-back-to-recipes')}
      <div class="panel workflow-card">
        <h2 class="workflow-card-heading">Import Recipe</h2>
        <div class="workout-import-json-header">
          <label for="recipeJsonInput">Paste recipe JSON</label>
          ${renderButton({ label: 'AI prompt', attributes: { 'data-recipe-prompt-open': true } })}
        </div>
        <textarea id="recipeJsonInput" rows="14" spellcheck="false" placeholder='{"name":"Nudelgericht","yield":{"amount":4,"unit":"servings"},...}'></textarea>
        <div class="recipe-actions">
          <button id="recipeReviewButton" type="button" class="primary">Review JSON</button>
          <button id="recipeFileButton" type="button" class="secondary">Choose JSON file</button>
          <input id="recipeFileInput" type="file" accept=".json,application/json" hidden />
        </div>
        <div id="recipeImportReview" class="hidden" aria-live="polite">
          <h3>Review import</h3>
          <p id="recipeImportWarnings" class="info-banner warning hidden"></p>
          <pre id="recipeImportPreview" class="recipe-import-preview"></pre>
          <label id="recipeDuplicateField" class="hidden">Duplicate handling
            <select id="recipeDuplicateAction">
              <option value="copy">Import as separate copy</option>
              <option value="replace">Replace existing recipe</option>
              <option value="skip">Skip import</option>
            </select>
          </label>
          <div class="recipe-actions">
            <button id="recipeImportSave" type="button" class="primary">Import recipe</button>
            <button id="recipeImportCancel" type="button" class="secondary">Cancel</button>
          </div>
        </div>
        <dialog class="workout-prompt-dialog" data-recipe-prompt-dialog aria-labelledby="recipePromptHeading">
          <div class="workout-prompt-dialog-content">
            <h2 id="recipePromptHeading" class="workflow-card-heading">Prompt for your LLM</h2>
            <p class="muted-text">Copy this prompt, then add or paste the source recipe where indicated. The JSON result can be pasted into this import screen.</p>
            <textarea data-recipe-prompt readonly rows="22" aria-label="Recipe JSON prompt">${escapeHtml(RECIPE_CHATBOT_PROMPT)}</textarea>
            <div class="workout-exercise-actions">
              ${renderButton({ label: 'Copy prompt', variant: 'primary', attributes: { 'data-recipe-prompt-copy': true } })}
              ${renderButton({ label: 'Close', attributes: { 'data-recipe-prompt-close': true } })}
            </div>
            <p data-recipe-prompt-status aria-live="polite"></p>
          </div>
        </dialog>
      </div>
    `;

    root.querySelector('[data-back-to-recipes]').addEventListener('click', renderLibrary);
    root.querySelector('[data-recipe-prompt-open]').addEventListener('click', () => {
      root.querySelector('[data-recipe-prompt-dialog]').showModal();
    });
    root.querySelector('[data-recipe-prompt-close]').addEventListener('click', () => {
      root.querySelector('[data-recipe-prompt-dialog]').close();
    });
    root.querySelector('[data-recipe-prompt-copy]').addEventListener('click', async () => {
      const status = root.querySelector('[data-recipe-prompt-status]');
      try {
        if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is unavailable.');
        await navigator.clipboard.writeText(RECIPE_CHATBOT_PROMPT);
        status.textContent = 'Prompt copied. Paste it into your LLM.';
      } catch (error) {
        status.textContent = `Could not copy the prompt: ${error.message} Select the prompt above and copy it manually.`;
      }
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
      if (!pendingImport && !pendingImports.length) return;
      const action = root.querySelector('#recipeDuplicateAction')?.value || 'copy';
      const imports = pendingImports.length ? pendingImports : [pendingImport];
      for (const imported of imports) {
        const duplicate = recipes.find((recipe) => (
          String(recipe.name || '').trim().toLowerCase() === String(imported.name || '').trim().toLowerCase()
          && String(recipe.source || '').trim().toLowerCase() === String(imported.source || '').trim().toLowerCase()
        ));
        if (duplicate && action === 'skip') continue;
        const payload = duplicate && action === 'replace'
          ? { ...imported, id: duplicate.id }
          : { ...imported, id: undefined };
        await saveRecipe(payload);
      }
      pendingImport = null;
      pendingImports = [];
      duplicateRecipe = null;
      await render();
    });
  };

  const reviewText = (text) => {
    try {
      let archiveResults;
      try {
        archiveResults = parseRecipeArchiveImportJson(text);
      } catch {
        archiveResults = null;
      }
      if (archiveResults) {
        pendingImports = archiveResults.map((result) => result.recipe);
        pendingImport = null;
        duplicateRecipe = pendingImports.some((recipe) => recipes.some((existing) => (
          String(existing.name).trim().toLowerCase() === String(recipe.name).trim().toLowerCase()
          && String(existing.source).trim().toLowerCase() === String(recipe.source).trim().toLowerCase()
        ))) ? { name: 'One or more archive recipes' } : null;
        const warnings = [...new Set(archiveResults.flatMap((result) => result.warnings))];
        const warningsElement = root.querySelector('#recipeImportWarnings');
        warningsElement.textContent = warnings.join(' • ');
        warningsElement.classList.toggle('hidden', !warnings.length);
        root.querySelector('#recipeDuplicateField').classList.toggle('hidden', !duplicateRecipe);
        root.querySelector('#recipeImportPreview').textContent = JSON.stringify({ recipes: pendingImports }, null, 2);
        root.querySelector('#recipeImportReview').classList.remove('hidden');
        return;
      }
      const result = parseRecipeImportJson(text);
      pendingImport = result.recipe;
      pendingImports = [];
      const normalizeName = (value) => String(value || '').trim().toLowerCase();
      duplicateRecipe = recipes.find((recipe) => (
        normalizeName(recipe.name) === normalizeName(pendingImport.name)
        && normalizeName(recipe.source) === normalizeName(pendingImport.source)
      )) || null;
      const warnings = root.querySelector('#recipeImportWarnings');
      const combinedWarnings = [
        ...result.warnings,
        ...(duplicateRecipe ? [`Duplicate match: ${duplicateRecipe.name} (${duplicateRecipe.source || 'no source'})`] : []),
      ];
      warnings.textContent = combinedWarnings.join(' • ');
      warnings.classList.toggle('hidden', !combinedWarnings.length);
      root.querySelector('#recipeDuplicateField').classList.toggle('hidden', !duplicateRecipe);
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

  function renderIngredientsEditor(recipe) {
    const sections = recipe.sections?.length ? recipe.sections : [{ name: '', ingredients: [] }];
    const sectionEditors = sections.map((section, index) => `
      <label>${escapeHtml(section.name || `Section ${index + 1}`)}
        <textarea data-edit-section-ingredients="${index}" rows="8">${escapeHtml(serializeRecipeIngredientLines(section))}</textarea>
      </label>
    `).join('');
    return `
      <div class="recipe-part-editor">
        ${sectionEditors}
        <div class="recipe-actions">
          <button type="button" class="primary" data-save-recipe-part="ingredients">Save ingredients</button>
          <button type="button" class="secondary" data-cancel-recipe-part>Cancel</button>
        </div>
      </div>
    `;
  }

  function renderStepsEditor(recipe) {
    const steps = (recipe.steps || []).map((step) => step.text).join('\n');
    return `
      <div class="recipe-part-editor">
        <label>Steps (one per line)
          <textarea data-edit-recipe-steps rows="10">${escapeHtml(steps)}</textarea>
        </label>
        <div class="recipe-actions">
          <button type="button" class="primary" data-save-recipe-part="steps">Save steps</button>
          <button type="button" class="secondary" data-cancel-recipe-part>Cancel</button>
        </div>
      </div>
    `;
  }

  function renderTitleYieldEditor(recipe) {
    return `
      <div class="recipe-part-editor">
        <label>Name
          <input data-edit-recipe-name value="${escapeHtml(recipe.name)}" />
        </label>
        <label>Yield / people
          <input data-edit-recipe-yield type="number" min="0.25" step="0.25" value="${escapeHtml(recipe.yield?.amount ?? '')}" />
        </label>
        <div class="recipe-actions">
          <button type="button" class="primary" data-save-recipe-part="title-yield">Save</button>
          <button type="button" class="secondary" data-cancel-recipe-part>Cancel</button>
        </div>
      </div>
    `;
  }

  function renderTitleYieldEditorFull(recipe) {
    return `
      <div class="recipe-part-editor">
        <label>Name
          <input data-edit-recipe-name value="${escapeHtml(recipe.name)}" />
        </label>
        <label>Description
          <textarea data-edit-recipe-description rows="3">${escapeHtml(recipe.description || '')}</textarea>
        </label>
        <label>Source
          <input data-edit-recipe-source value="${escapeHtml(recipe.source || '')}" />
        </label>
        <label>Status
          <select data-edit-recipe-status>
            <option value="unknown" ${recipe.status === 'unknown' ? 'selected' : ''}>Unknown</option>
            <option value="tried" ${recipe.status === 'tried' ? 'selected' : ''}>Tried</option>
            <option value="untried" ${recipe.status === 'untried' || !recipe.status ? 'selected' : ''}>Untried</option>
          </select>
        </label>
        <label>Yield amount
          <input data-edit-recipe-yield type="number" min="0.25" step="0.25" value="${escapeHtml(recipe.yield?.amount ?? '')}" />
        </label>
        <label>Yield unit
          <input data-edit-recipe-yield-unit value="${escapeHtml(recipe.yield?.unit ?? 'servings')}" />
        </label>
        <label>Tags (comma separated)
          <input data-edit-recipe-tags value="${escapeHtml((recipe.tags || []).join(', '))}" />
        </label>
      </div>
    `;
  }

  async function saveRecipePart(part, recipe) {
    try {
      let updatedRecipe;
      if (part === 'ingredients') {
        const sections = recipe.sections?.length ? recipe.sections : [{ name: '', ingredients: [] }];
        updatedRecipe = applyRecipePartEdit(recipe, part, {
          sections: sections.map((_, index) => root.querySelector(`[data-edit-section-ingredients="${index}"]`).value),
        });
      } else if (part === 'steps') {
        updatedRecipe = applyRecipePartEdit(recipe, part, root.querySelector('[data-edit-recipe-steps]').value);
      } else if (part === 'title-yield') {
        const name = root.querySelector('[data-edit-recipe-name]').value;
        const description = root.querySelector('[data-edit-recipe-description]')?.value || '';
        const source = root.querySelector('[data-edit-recipe-source]')?.value || '';
        const status = root.querySelector('[data-edit-recipe-status]')?.value || 'unknown';
        const yieldAmount = root.querySelector('[data-edit-recipe-yield]').value;
        const yieldUnit = root.querySelector('[data-edit-recipe-yield-unit]')?.value || 'servings';
        const tags = (root.querySelector('[data-edit-recipe-tags]')?.value || '')
          .split(',')
          .map((tag) => tag.trim())
          .filter(Boolean);
        
        updatedRecipe = {
          ...recipe,
          name,
          description,
          source,
          status,
          yield: {
            amount: Number(yieldAmount) || null,
            unit: yieldUnit,
          },
          tags,
        };
      }
      await saveRecipe(updatedRecipe);
      editingPart = null;
      await render();
    } catch (error) {
      window.alert(error.message);
    }
  }

  function renderCookingView() {
    const recipe = recipes.find((item) => String(item.id) === String(selectedRecipeId));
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
        ${renderRecipeSectionHeading(recipe.name)}
        ${recipe.description ? `<p>${escapeHtml(recipe.description)}</p>` : ''}
        <div class="recipe-yield-controls">
          <label>Yield / people<input id="recipeTargetYield" type="number" min="0.25" step="0.25" value="${escapeHtml(targetYield)}" /></label>
          <button type="button" id="recipeResetYield" class="secondary">Reset</button>
          <label class="recipe-exact-toggle"><input id="recipeShowExact" type="checkbox" ${showExact ? 'checked' : ''} />Show exact values</label>
        </div>
        ${recipe.tricks?.length ? `<p class="recipe-tip"><strong>Tricks:</strong> ${recipe.tricks.map(escapeHtml).join(' • ')}</p>` : ''}
      </div>
      <div class="recipe-cooking-layout">
        <section class="panel">
          ${renderRecipeSectionHeading('Ingredients')}
          ${ingredientRows || '<p class="muted-text">No ingredients.</p>'}
        </section>
        <section class="panel">
          ${renderRecipeSectionHeading('Steps')}
          ${stepRows || '<p class="muted-text">No steps.</p>'}
        </section>
      </div>
    `;

    root.querySelector('[data-back-to-recipes]').addEventListener('click', renderLibrary);
    root.querySelector('#recipeTargetYield')?.addEventListener('change', (event) => {
      const value = Number(event.target.value);
      if (!Number.isFinite(value) || value <= 0) return;
      targetYield = value;
      renderCookingView();
    });
    root.querySelector('#recipeResetYield')?.addEventListener('click', () => {
      targetYield = Number(recipe.yield?.amount) || 1;
      renderCookingView();
    });
    root.querySelector('#recipeShowExact')?.addEventListener('change', (event) => {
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
    else if (mode === 'import') renderImport();
    else if (mode === 'cook') renderCookingView();
    else if (mode === 'editor') renderEditor();
  }

  render();
  return { render };
}
