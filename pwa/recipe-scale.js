const FRACTIONS = [
  [1 / 8, '⅛'],
  [1 / 4, '¼'],
  [1 / 3, '⅓'],
  [1 / 2, '½'],
  [2 / 3, '⅔'],
  [3 / 4, '¾'],
];

export function scaleRecipe(recipe, targetYield) {
  const baseYield = Number(recipe?.yield?.amount);
  const target = Number(targetYield);
  if (!Number.isFinite(baseYield) || baseYield <= 0) {
    throw new Error('The recipe yield must be a positive number.');
  }
  if (!Number.isFinite(target) || target <= 0) {
    throw new Error('The target yield must be a positive number.');
  }
  const factor = target / baseYield;
  const sections = (recipe.sections || []).map((section) => ({
    ...section,
    ingredients: (section.ingredients || []).map((ingredient) => {
      if (!Number.isFinite(Number(ingredient.quantity))) return { ...ingredient };
      return { ...ingredient, scaledQuantity: Number(ingredient.quantity) * factor };
    }),
  }));
  return { factor, sections };
}

export function formatExactQuantity(value) {
  if (!Number.isFinite(Number(value))) return '';
  const number = Number(value);
  return Number.isInteger(number)
    ? String(number)
    : String(Number(number.toFixed(3))).replace('.', '.');
}

function roundPractical(value, unit) {
  const metricUnits = new Set(['g', 'kg', 'ml', 'l']);
  if (metricUnits.has(unit)) {
    if (value >= 100) return Math.round(value / 5) * 5;
    if (value >= 10) return Math.round(value);
    return Math.round(value * 10) / 10;
  }
  // Household units snap to common fractions so thirds stay thirds (1/3, not 1/4).
  const whole = Math.floor(value);
  const remainder = value - whole;
  const grid = [0, 1 / 8, 1 / 4, 1 / 3, 1 / 2, 2 / 3, 3 / 4, 1];
  const snapped = grid.reduce((best, candidate) => (
    Math.abs(candidate - remainder) < Math.abs(best - remainder) ? candidate : best
  ), grid[0]);
  return whole + snapped;
}

export function formatPracticalQuantity(value, unit) {
  const number = Number(value);
  if (!Number.isFinite(number)) return '';
  if (!unit) return formatExactQuantity(roundPractical(number, unit));

  const practical = roundPractical(number, unit);
  if (['Stück', 'Stueck', 'Scheibe', 'Bund', 'Päckchen', 'Paeckchen'].includes(unit)) {
    const whole = Math.floor(practical);
    const remainder = practical - whole;
    const fraction = FRACTIONS.find(([value]) => Math.abs(value - remainder) < 0.02);
    if (fraction) return `${whole || ''}${fraction[1]}`.trim();
  }

  const householdFraction = FRACTIONS.find(([fraction]) => (
    Math.abs(practical - fraction) < 0.02
  ));
  if (householdFraction) return householdFraction[1];
  return formatExactQuantity(practical);
}

export function quantityNeedsNonlinearWarning(item, unit) {
  const text = `${item || ''} ${unit || ''}`.toLowerCase();
  return [
    'öl', 'öl', 'öl', 'oil', 'salz', 'salt', 'gewürz', 'gewurz', 'pfeffer',
    'ei', 'egg', 'sauce', 'sauce', 'soße', 'sosse',
  ].some((term) => text.includes(term));
}
