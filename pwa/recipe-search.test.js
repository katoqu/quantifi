import assert from 'node:assert/strict';
import test from 'node:test';
import { matchesRecipeSearch } from './recipe-search.js';

test('recipe search matches multiple words across supported fields', () => {
  const recipe = {
    name: 'Rotes Curry',
    description: 'Schnelles Abendessen',
    tags: ['Vegetarisch'],
    sections: [{ ingredients: [{ item: 'Rote Linsen' }] }],
  };

  assert.equal(matchesRecipeSearch(recipe, 'curry vegetarisch'), true);
  assert.equal(matchesRecipeSearch(recipe, 'linsen abendessen'), true);
  assert.equal(matchesRecipeSearch(recipe, 'linsen fleisch'), false);
});
