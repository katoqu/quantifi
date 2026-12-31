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

test('parses fraction quantities in text and object ingredients', () => {
  const result = normalizeRecipeImport({
    name: 'Test',
    yield: { amount: 4 },
    sections: [{ ingredients: [
      '1 ⅓ TL Salz',
      '⅓ TL Pfeffer',
      '1/3 TL Zucker',
      '1 1/2 EL Öl',
      { item: 'Muskat', quantity: '1/3', unit: 'TL' },
    ] }],
  });
  const ingredients = result.recipe.sections[0].ingredients;
  assert.equal(ingredients[0].item, 'Salz');
  assert.equal(ingredients[0].unit, 'TL');
  assert.ok(Math.abs(ingredients[0].quantity - 4 / 3) < 1e-9);
  assert.deepEqual(ingredients[1], { item: 'Pfeffer', quantity: 1 / 3, unit: 'TL' });
  assert.deepEqual(ingredients[2], { item: 'Zucker', quantity: 1 / 3, unit: 'TL' });
  assert.deepEqual(ingredients[3], { item: 'Öl', quantity: 1.5, unit: 'EL' });
  assert.deepEqual(ingredients[4], { item: 'Muskat', quantity: 1 / 3, unit: 'TL' });
});

test('round-trips fraction quantities through the ingredients editor', () => {
  const recipe = normalizeRecipeImport({
    name: 'Test',
    yield: { amount: 4 },
    sections: [{ ingredients: ['1 ⅓ TL Salz', '2 EL Öl'] }],
  }).recipe;
  const lines = serializeRecipeIngredientLines(recipe.sections[0]);
  assert.equal(lines, '1⅓ TL Salz\n2 EL Öl');
  const edited = applyRecipePartEdit(recipe, 'ingredients', { sections: [lines] });
  assert.deepEqual(edited.sections[0].ingredients, recipe.sections[0].ingredients);
});
