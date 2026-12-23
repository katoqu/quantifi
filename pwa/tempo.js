export function normalizeTempo(tempo) {
  const value = String(tempo ?? '').trim();
  if (!value) return null;
  const parts = value.split('-');
  if (parts.length !== 4 || parts.some((part) => !/^\d+$/.test(part))) {
    throw new Error('Enter tempo as four dash-separated whole numbers, for example 3-1-1-0.');
  }
  return parts.join('-');
}
