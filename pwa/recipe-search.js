export function recipeSearchText(recipe) {
  return [
    recipe.name,
    recipe.description,
    ...(recipe.tags || []),
    ...(recipe.sections || []).flatMap((section) => (section.ingredients || []).map((ingredient) => (
      ingredient.item || ingredient.text || ''
    ))),
  ].filter(Boolean).join(' ').toLowerCase();
}

export function matchesRecipeSearch(recipe, query) {
  const tokens = String(query || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  const haystack = recipeSearchText(recipe);
  return tokens.every((token) => haystack.includes(token));
}
