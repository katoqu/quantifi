import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyRecipePartEdit,
  normalizeRecipeImport,
  normalizeRecipeUnit,
  parseRecipeArchiveImportJson,
  parseRecipeImportJson,
  serializeRecipeIngredientLines,
} from './recipe-model.js';

test('serializes and applies targeted recipe edits', () => {
  const recipe = normalizeRecipeImport({
    name: 'Soup',
    yield: { amount: 4, unit: 'servings' },
    sections: [{ name: 'Main', ingredients: [{ item: 'Salt', quantity: 1, unit: 'Prise' }] }],
    steps: [{ text: 'Mix', tricks: 'Stir gently' }],
  }).recipe;

  assert.equal(serializeRecipeIngredientLines(recipe.sections[0]), '1 Prise Salt');
  assert.equal(applyRecipePartEdit(recipe, 'title-yield', { name: 'Stew', yieldAmount: 6 }).name, 'Stew');
  assert.equal(applyRecipePartEdit(recipe, 'steps', 'Cook\nServe').steps[0].tricks, 'Stir gently');
});

test('normalizes German units and mixed ingredients', () => {
  const result = normalizeRecipeImport({
    name: 'Kartoffelsuppe',
    yield: { amount: 4, unit: 'servings' },
    sections: [{
      name: 'Suppe',
      ingredients: [
        { item: 'Kartoffeln', quantity: '500', unit: 'gramm' },
        '2 Essloeffel Oel',
        { item: 'Salz', text: 'nach Geschmack' },
      ],
    }],
  });

  assert.equal(normalizeRecipeUnit('Esslöffel'), 'EL');
  assert.equal(normalizeRecipeUnit('Teelöffel'), 'TL');
  assert.deepEqual(result.recipe.sections[0].ingredients[0], { item: 'Kartoffeln', quantity: 500, unit: 'g' });
  assert.deepEqual(result.recipe.sections[0].ingredients[1], { item: 'Oel', quantity: 2, unit: 'EL' });
});

test('warns about unknown fields and units without rejecting the recipe', () => {
  const result = normalizeRecipeImport({
    name: 'Test',
    yield: { amount: 2, unit: 'servings' },
    sections: [{ ingredients: [{ item: 'Something', quantity: 1, unit: 'handful' }] }],
    experimental: true,
  });

  assert.deepEqual(result.unknownFields, ['experimental']);
  assert.deepEqual(result.unknownUnits, ['handful']);
  assert.equal(result.recipe.name, 'Test');
});

test('parses JSON and applies defaults for a missing name', () => {
  const result = parseRecipeImportJson(JSON.stringify({
    yield: { amount: 1, unit: 'servings' },
  }));
  assert.equal(result.recipe.name, 'Untitled recipe');
  assert.ok(result.warnings.includes('Name is missing.'));
});

test('parses a recipe archive', () => {
  const results = parseRecipeArchiveImportJson(JSON.stringify({
    schemaVersion: 1,
    recipes: [
      { name: 'One', yield: { amount: 2, unit: 'servings' } },
      { name: 'Two', yield: { amount: 4, unit: 'servings' } },
    ],
  }));
  assert.equal(results.length, 2);
  assert.equal(results[0].recipe.name, 'One');
  assert.equal(results[1].recipe.name, 'Two');
});
