import assert from 'node:assert/strict';
import test from 'node:test';
import {
  formatPracticalQuantity,
  quantityNeedsNonlinearWarning,
  scaleRecipe,
} from './recipe-scale.js';

test('scales recipe ingredients by target yield', () => {
  const scaled = scaleRecipe({
    yield: { amount: 4, unit: 'servings' },
    sections: [{ ingredients: [
      { item: 'Mehl', quantity: 200, unit: 'g' },
      { item: 'Salz', text: 'nach Geschmack' },
    ] }],
  }, 2);

  assert.equal(scaled.factor, 0.5);
  assert.equal(scaled.sections[0].ingredients[0].scaledQuantity, 100);
  assert.equal(scaled.sections[0].ingredients[1].text, 'nach Geschmack');
});

test('formats practical metric and household quantities', () => {
  assert.equal(formatPracticalQuantity(247, 'g'), '245');
  assert.equal(formatPracticalQuantity(0.5, 'EL'), '½');
  assert.equal(formatPracticalQuantity(1.5, 'Stück'), '1½');
});

test('keeps third fractions instead of rounding them to quarters', () => {
  assert.equal(formatPracticalQuantity(1 / 3, 'TL'), '⅓');
  assert.equal(formatPracticalQuantity(2 / 3, 'TL'), '⅔');
  assert.equal(formatPracticalQuantity(4 / 3, 'Stück'), '1⅓');
});

test('identifies ingredients that may not scale linearly', () => {
  assert.equal(quantityNeedsNonlinearWarning('Olivenöl', 'EL'), true);
  assert.equal(quantityNeedsNonlinearWarning('Mehl', 'g'), false);
});
