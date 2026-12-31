export const RECIPE_UNITS = [
  'g', 'kg', 'ml', 'l', 'TL', 'EL', 'Stueck', 'Stück', 'Prise', 'Paeckchen',
  'Päckchen', 'Tasse', 'Bund', 'Scheibe',
];

const UNIT_ALIASES = new Map([
  ['gramm', 'g'],
  ['gram', 'g'],
  ['kilogramm', 'kg'],
  ['milliliter', 'ml'],
  ['liter', 'l'],
  ['essloeffel', 'EL'],
  ['esslöffel', 'EL'],
  ['el', 'EL'],
  ['teeloeffel', 'TL'],
  ['teelöffel', 'TL'],
  ['tl', 'TL'],
  ['stueck', 'Stück'],
  ['stück', 'Stück'],
  ['prise', 'Prise'],
  ['paeckchen', 'Päckchen'],
  ['päckchen', 'Päckchen'],
  ['tasse', 'Tasse'],
  ['bund', 'Bund'],
  ['scheibe', 'Scheibe'],
]);

export function normalizeRecipeUnit(unit) {
  const original = String(unit || '').trim();
  if (!original) return '';
  const aliased = UNIT_ALIASES.get(original.toLowerCase());
  return aliased || original;
}

const FRACTION_CHARS = { '⅛': 1 / 8, '¼': 1 / 4, '⅓': 1 / 3, '½': 1 / 2, '⅔': 2 / 3, '¾': 3 / 4 };

function parseQuantityText(text) {
  const prepared = String(text ?? '')
    .replace(/[⅛¼⅓½⅔¾]/g, (char) => ` ${FRACTION_CHARS[char]} `)
    .replace(/(\d+)\s*\/\s*(\d+)/g, (match, numerator, denominator) => ` ${Number(numerator) / Number(denominator)} `)
    .replace(/,/g, '.');
  const tokens = prepared.split(/\s+/).filter(Boolean);
  if (!tokens.length) return NaN;
  const values = tokens.map(Number);
  return values.every(Number.isFinite) ? values.reduce((sum, value) => sum + value, 0) : NaN;
}

const EDIT_FRACTIONS = [[1 / 8, '⅛'], [1 / 4, '¼'], [1 / 3, '⅓'], [1 / 2, '½'], [2 / 3, '⅔'], [3 / 4, '¾']];

function formatQuantityForEdit(value) {
  const number = Number(value);
  const whole = Math.floor(number);
  const remainder = number - whole;
  const fraction = EDIT_FRACTIONS.find(([fractionValue]) => Math.abs(fractionValue - remainder) < 1e-6);
  if (fraction) return `${whole || ''}${fraction[1]}`;
  return String(Number(number.toFixed(3)));
}

export function serializeRecipeIngredientLines(section) {
  return (section?.ingredients || []).map((ingredient) => {
    if (Number.isFinite(Number(ingredient.quantity))) {
      return `${formatQuantityForEdit(ingredient.quantity)}${ingredient.unit ? ` ${ingredient.unit}` : ''} ${ingredient.item || ''}`.trim();
    }
    return ingredient.text || ingredient.item || '';
  }).join('\n');
}

export function parseRecipeEditLines(value) {
  return String(value || '').split('\n').map((line) => line.trim()).filter(Boolean);
}

export function isKnownRecipeUnit(unit) {
  return RECIPE_UNITS.includes(normalizeRecipeUnit(unit));
}

function normalizeTextIngredient(text) {
  const value = String(text || '').trim();
  const match = value.match(/^([0-9⅛¼⅓½⅔¾.,/\s]+)\s*([A-Za-zÄÖÜäöüß]+(?:\.[A-Za-zÄÖÜäöüß]+)?)?\s+(.+)$/);
  if (!match) return { item: value, text: value };
  const [, quantityText, possibleUnit, item] = match;
  const unit = normalizeRecipeUnit(possibleUnit || '');
  if (possibleUnit && (isKnownRecipeUnit(unit) || UNIT_ALIASES.has(possibleUnit.toLowerCase()))) {
    const quantity = parseQuantityText(quantityText);
    if (Number.isFinite(quantity)) {
      return {
        item: item.trim(),
        quantity,
        unit,
      };
    }
  }
  return { item: value, text: value };
}

function normalizeIngredient(ingredient) {
  if (typeof ingredient === 'string') return normalizeTextIngredient(ingredient);
  if (!ingredient || typeof ingredient !== 'object' || Array.isArray(ingredient)) {
    return { item: '', text: '' };
  }
  if (typeof ingredient.text === 'string' && !ingredient.item && (!Object.hasOwn(ingredient, 'quantity'))) {
    return normalizeTextIngredient(ingredient.text);
  }
  const unit = normalizeRecipeUnit(ingredient.unit);
  const quantity = ingredient.quantity === '' || ingredient.quantity == null
    ? null
    : parseQuantityText(ingredient.quantity);
  return {
    item: String(ingredient.item || ingredient.name || '').trim(),
    ...(Number.isFinite(quantity) ? { quantity } : {}),
    ...(unit ? { unit } : {}),
    ...(ingredient.text ? { text: String(ingredient.text).trim() } : {}),
  };
}

export function normalizeRecipeImport(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('The recipe must be a JSON object.');
  }
  const unknownFields = [];
  const knownFields = new Set([
    'schemaVersion', 'name', 'description', 'source', 'status', 'tags', 'yield',
    'sections', 'ingredients', 'steps', 'tricks', 'timings', 'nutrition',
  ]);
  for (const key of Object.keys(payload)) {
    if (!knownFields.has(key)) unknownFields.push(key);
  }

  const warnings = [];
  let sections = Array.isArray(payload.sections) ? payload.sections : [];
  if (!sections.length && Array.isArray(payload.ingredients)) {
    sections = [{ name: '', ingredients: payload.ingredients }];
  }
  sections = sections.map((section) => ({
    name: String(section?.name || '').trim(),
    ingredients: (Array.isArray(section?.ingredients) ? section.ingredients : [])
      .map(normalizeIngredient)
      .filter((ingredient) => ingredient.item || ingredient.text),
  }));

  const unknownUnits = [];
  for (const section of sections) {
    for (const ingredient of section.ingredients) {
      if (ingredient.unit && !isKnownRecipeUnit(ingredient.unit) && !unknownUnits.includes(ingredient.unit)) {
        unknownUnits.push(ingredient.unit);
      }
    }
  }
  if (unknownUnits.length) warnings.push(`Unknown units: ${unknownUnits.join(', ')}`);
  if (unknownFields.length) warnings.push(`Unknown fields: ${unknownFields.join(', ')}`);
  if (!String(payload.name || '').trim()) warnings.push('Name is missing.');
  if (!payload.yield?.amount) warnings.push('Yield is missing.');

  const steps = (Array.isArray(payload.steps) ? payload.steps : []).map((step) => {
    if (typeof step === 'string') return { text: step };
    return {
      text: String(step?.text || '').trim(),
      ...(step?.tricks ? { tricks: String(step.tricks).trim() } : {}),
    };
  }).filter((step) => step.text);

  const recipe = {
    id: payload.id || '',
    schemaVersion: 1,
    name: String(payload.name || 'Untitled recipe').trim(),
    description: String(payload.description || '').trim(),
    source: String(payload.source || '').trim(),
    status: ['unknown', 'tried', 'untried'].includes(payload.status) ? payload.status : 'unknown',
    tags: Array.isArray(payload.tags) ? payload.tags.map((tag) => String(tag).trim()).filter(Boolean) : [],
    yield: {
      amount: Number(payload.yield?.amount) || null,
      unit: String(payload.yield?.unit || 'servings').trim(),
    },
    sections,
    steps,
    tricks: Array.isArray(payload.tricks)
      ? payload.tricks.map((trick) => String(trick).trim()).filter(Boolean)
      : [],
    timings: {
      prepMinutes: payload.timings?.prepMinutes == null ? null : Number(payload.timings.prepMinutes),
      cookMinutes: payload.timings?.cookMinutes == null ? null : Number(payload.timings.cookMinutes),
    },
    nutrition: payload.nutrition && typeof payload.nutrition === 'object'
      ? payload.nutrition
      : null,
  };
  return { recipe, warnings, unknownFields, unknownUnits };
}

export function applyRecipePartEdit(recipe, part, edit) {
  const payload = { ...recipe };
  if (part === 'ingredients') {
    const sections = recipe.sections?.length ? recipe.sections : [{ name: '', ingredients: [] }];
    payload.sections = sections.map((section, index) => ({
      name: section.name || '',
      ingredients: parseRecipeEditLines(edit.sections?.[index]),
    }));
  } else if (part === 'steps') {
    payload.steps = parseRecipeEditLines(edit)
      .map((text, index) => ({
        text,
        ...(recipe.steps?.[index]?.tricks ? { tricks: recipe.steps[index].tricks } : {}),
      }));
  } else if (part === 'title-yield') {
    payload.name = String(edit.name || '');
    payload.yield = {
      amount: Number(edit.yieldAmount) || null,
      unit: recipe.yield?.unit || 'servings',
    };
  } else {
    throw new Error(`Unknown recipe edit part: ${part}`);
  }
  return normalizeRecipeImport(payload).recipe;
}

export function parseRecipeImportJson(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('The file does not contain valid JSON.');
  }
  const payload = Array.isArray(parsed) ? parsed[0] : (parsed?.recipe || parsed);
  if (!payload || typeof payload !== 'object') {
    throw new Error('The import file must contain a recipe object.');
  }
  return normalizeRecipeImport(payload);
}

export function parseRecipeArchiveImportJson(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('The file does not contain valid JSON.');
  }
  if (!Array.isArray(parsed?.recipes)) {
    throw new Error('The archive must contain a "recipes" array.');
  }
  return parsed.recipes.map((recipe) => normalizeRecipeImport(recipe));
}
