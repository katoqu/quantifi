import { computeDurationValue, computeStrengthValue } from './strength.js';

export const LOAD_ROLES = ['none', 'optional', 'required'];
export const HEADLINE_KINDS = ['reps', 'load', 'duration'];

const setLoad = (set) => Number(set?.loadValue ?? set?.loadKg ?? set?.load_kg);
// Legacy auto-detection predicate: a set counts as loaded when any load
// field is present (even null/0), matching the original home card logic.
const hasLoadField = (set) => set?.loadValue !== undefined
  || set?.loadKg !== undefined
  || set?.load_kg !== undefined;
const setReps = (set) => Number(set?.reps);

function maxReps(entry) {
  const reps = (entry?.sets || []).map(setReps).filter(Number.isFinite);
  return reps.length ? Math.max(...reps) : null;
}

function maxLoad(entry) {
  const loads = (entry?.sets || []).map(setLoad).filter((value) => Number.isFinite(value) && value > 0);
  return loads.length ? Math.max(...loads) : null;
}

/**
 * Effective load role for a metric. Lazy default: metrics without an
 * explicit loadRole keep today's behavior ('optional').
 */
export function resolveLoadRole(metric) {
  const role = metric?.loadRole;
  return role === 'none' || role === 'required' ? role : 'optional';
}

/**
 * Headline kinds that make sense for a metric's measure + load role.
 * Reps headline requires reps measure; load headline requires a load role
 * other than 'none'; duration headline requires duration measure.
 */
export function headlineOptions(metric) {
  const measure = metric?.strengthMeasure === 'duration' ? 'duration' : 'reps';
  const options = [measure];
  if (resolveLoadRole(metric) !== 'none') options.push('load');
  return options;
}

export function isValidHeadline(metric, kind) {
  return headlineOptions(metric).includes(kind);
}

/**
 * Headline kind for a metric + latest entry. Explicit strengthPrimary wins;
 * otherwise the legacy automatic detection is used:
 * duration measure -> duration, reps measure without any load -> reps,
 * reps measure with load -> load.
 */
export function resolveHeadlineKind(metric, entry) {
  if (metric?.strengthPrimary && HEADLINE_KINDS.includes(metric.strengthPrimary)) {
    return metric.strengthPrimary;
  }
  if (metric?.strengthMeasure === 'duration') return 'duration';
  const sets = Array.isArray(entry?.sets) ? entry.sets : [];
  if (sets.length && sets.every((set) => !hasLoadField(set))) return 'reps';
  return 'load';
}

/**
 * Headline for the home card. Returns null when there is no entry.
 * primary/secondary are formatted display strings; secondary is only set
 * when the metric has an explicit strengthPrimary (legacy cards unchanged).
 * options.strengthAgg preserves the legacy global aggregate for automatic
 * load headlines; explicit load headlines always use Max Load.
 */
export function computeHeadline(metric, entry, options = {}) {
  if (!entry) return null;
  const kind = resolveHeadlineKind(metric, entry);
  const explicit = Boolean(metric?.strengthPrimary);
  const loadUnit = metric?.unitName || '';
  const loadSuffix = loadUnit ? ` ${loadUnit}` : '';

  let primary = null;
  if (kind === 'reps') {
    const reps = maxReps(entry);
    if (reps !== null) primary = `${reps.toFixed(0)} reps`;
  } else if (kind === 'duration') {
    const value = computeDurationValue(entry, 'Max Duration');
    if (Number.isFinite(value)) primary = `${Number(value).toFixed(1)} sec`;
  } else {
    const agg = explicit ? 'Max Load' : (options.strengthAgg || 'Max Load');
    const value = computeStrengthValue(entry, agg);
    if (Number.isFinite(value)) primary = `${Number(value).toFixed(1)}${loadSuffix}`;
  }

  let secondary = null;
  if (explicit && primary) {
    if (kind === 'load') {
      if (metric?.strengthMeasure === 'duration') {
        const value = computeDurationValue(entry, 'Max Duration');
        if (Number.isFinite(value)) secondary = `${Number(value).toFixed(1)} sec`;
      } else {
        const reps = maxReps(entry);
        if (reps !== null) secondary = `${reps.toFixed(0)} reps`;
      }
    } else {
      const load = maxLoad(entry);
      if (load !== null) secondary = `${load.toFixed(1)}${loadSuffix}`;
    }
  }

  return { kind, primary, secondary };
}

/**
 * Per-entry series value for the home card sparkline. Only used when the
 * metric has an explicit strengthPrimary; returns null otherwise so callers
 * can keep the legacy sparkline logic for automatic metrics.
 */
export function headlineSeriesValue(metric, entry) {
  const kind = metric?.strengthPrimary;
  if (!HEADLINE_KINDS.includes(kind)) return null;
  if (kind === 'reps') return maxReps(entry);
  if (kind === 'duration') return computeDurationValue(entry, 'Max Duration');
  return computeStrengthValue(entry, 'Max Load');
}
