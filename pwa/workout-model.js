import { computeStrengthValue } from './strength.js';
import { normalizeTempo } from './tempo.js';

export function validateWorkoutPlan(plan) {
  const name = String(plan.name || '').trim();
  if (!name) throw new Error('Enter a workout plan name.');

  const exercises = Array.isArray(plan.exercises) ? plan.exercises : [];
  if (exercises.length === 0) throw new Error('Add at least one exercise.');

  const exerciseMetricIds = new Set();
  const normalizedExercises = exercises.map((exercise) => {
    const metricId = String(exercise.metricId || '').trim();
    const targetSets = Number(exercise.targetSets);
    const strengthMeasure = exercise.strengthMeasure === 'duration' ? 'duration' : 'reps';
    const targetValue = Number(strengthMeasure === 'duration'
      ? exercise.targetDurationSeconds
      : exercise.targetReps);
    if (!metricId) throw new Error('Choose a strength metric for every exercise.');
    if (exerciseMetricIds.has(metricId)) throw new Error('Add each strength metric only once to a plan.');
    if (!Number.isInteger(targetSets) || targetSets < 1) {
      throw new Error('Target sets must be a whole number greater than zero.');
    }
    if (!Number.isFinite(targetValue) || targetValue <= 0
      || (strengthMeasure === 'reps' && !Number.isInteger(targetValue))) {
      throw new Error(strengthMeasure === 'duration'
        ? 'Target duration must be greater than zero seconds.'
        : 'Target reps must be a whole number greater than zero.');
    }
    exerciseMetricIds.add(metricId);
    const tempo = normalizeTempo(exercise.targetTempo);
    return {
      metricId,
      targetSets,
      strengthMeasure,
      ...(strengthMeasure === 'duration' ? { targetDurationSeconds: targetValue } : { targetReps: targetValue }),
      ...(tempo ? { targetTempo: tempo } : {}),
    };
  });

  const outcomeMetrics = Array.isArray(plan.outcomeMetrics) ? plan.outcomeMetrics : [];
  if (outcomeMetrics.length > 2) throw new Error('Link no more than two outcome metrics.');
  const outcomeMetricIds = new Set();
  const normalizedOutcomes = outcomeMetrics.map((outcome) => {
    const metricId = String(outcome.metricId || '').trim();
    const direction = outcome.direction;
    if (!metricId) throw new Error('Choose a metric for every workout outcome.');
    if (outcomeMetricIds.has(metricId)) throw new Error('Choose each outcome metric only once.');
    if (!['increase', 'decrease'].includes(direction)) {
      throw new Error('Choose whether each outcome metric should increase or decrease.');
    }
    outcomeMetricIds.add(metricId);
    return { metricId, direction };
  });

  return {
    name,
    exercises: normalizedExercises,
    outcomeMetrics: normalizedOutcomes,
    ...(Number.isFinite(Number(plan.sortIndex)) ? { sortIndex: Number(plan.sortIndex) } : {}),
  };
}

function getEntryBestEstimatedOneRepMax(entry) {
  if (!Array.isArray(entry?.sets) || entry.sets.length === 0) return null;
  return computeStrengthValue(entry, 'Max e1RM');
}

function getEntryBestDuration(entry) {
  const durations = (entry?.sets || []).map((set) => Number(set.durationSeconds)).filter(Number.isFinite);
  return durations.length ? Math.max(...durations) : null;
}

function compareOutcomeValues(first, last, direction) {
  if (first === last) return 'unchanged';
  const increased = last > first;
  return increased === (direction === 'increase') ? 'toward-goal' : 'away-from-goal';
}

function getEntryNumericValue(entry) {
  if (entry.value === null || entry.value === undefined || entry.value === '') return null;
  const value = Number(entry.value);
  return Number.isFinite(value) ? value : null;
}

export function summarizeWorkoutBlock({ plan, sessions, entries, metrics, startAt, endAt }) {
  const start = new Date(startAt).getTime();
  const end = new Date(endAt).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end) {
    throw new Error('Choose a valid workout block date range.');
  }

  const planExercises = Array.isArray(plan.exercises) ? plan.exercises : [];
  const planMetricIds = new Set(planExercises.map((exercise) => exercise.metricId));
  const includedSessions = sessions
    .filter((session) => session.planId === plan.id)
    .filter((session) => {
      const recordedAt = new Date(session.recordedAt).getTime();
      return Number.isFinite(recordedAt) && recordedAt >= start && recordedAt <= end;
    })
    .sort((a, b) => new Date(a.recordedAt) - new Date(b.recordedAt));
  const sessionEntryMap = new Map();
  for (const entry of entries) {
    if (!entry.workoutSessionId) continue;
    const group = sessionEntryMap.get(entry.workoutSessionId) || [];
    group.push(entry);
    sessionEntryMap.set(entry.workoutSessionId, group);
  }

  const metricMap = new Map(metrics.map((metric) => [metric.id, metric]));
  const exerciseProgress = planExercises.map((exercise) => {
    const readings = [];
    const sessionDetails = [];
    for (const session of includedSessions) {
      const matchingEntry = (sessionEntryMap.get(session.id) || [])
        .find((entry) => entry.metricId === exercise.metricId);
      const strengthMeasure = exercise.strengthMeasure || 'reps';
      const best = strengthMeasure === 'duration'
        ? getEntryBestDuration(matchingEntry)
        : getEntryBestEstimatedOneRepMax(matchingEntry);
      if (best !== null && Number.isFinite(best)) readings.push(best);

      if (matchingEntry) {
        const sets = Array.isArray(matchingEntry.sets) ? matchingEntry.sets : [];
        const loads = sets
          .map((set) => Number(set.loadValue ?? set.loadKg ?? set.load_kg))
          .filter(Number.isFinite);
        const reps = sets
          .map((set) => Number(set.reps))
          .filter(Number.isFinite);
        const durations = sets
          .map((set) => Number(set.durationSeconds))
          .filter(Number.isFinite);
        const tempos = [...new Set(sets.map((set) => set.tempo).filter(Boolean))];
        const sessionExercise = (session.exercises || [])
          .find((item) => item.metricId === exercise.metricId);
        sessionDetails.push({
          recordedAt: session.recordedAt,
          completedSets: sets.length,
          skippedSets: Number(sessionExercise?.skippedSets) || 0,
          ...(strengthMeasure === 'duration'
            ? {
              bestDurationSeconds: durations.length ? Math.max(...durations) : null,
              totalDurationSeconds: durations.reduce((sum, value) => sum + value, 0),
              maxAddedLoad: loads.length ? Math.max(...loads) : null,
            }
            : {
              bestLoad: loads.length ? Math.max(...loads) : null,
              totalReps: reps.reduce((sum, value) => sum + value, 0),
              totalVolume: sets.reduce((sum, set) => sum + (Number(set.loadValue ?? set.loadKg ?? set.load_kg ?? 0) * Number(set.reps ?? 0)), 0),
              estimatedOneRepMax: best,
            }),
          tempos,
        });
      }
    }
    const first = readings[0] ?? null;
    const latest = readings.at(-1) ?? null;
    return {
      metricId: exercise.metricId,
      metricName: metricMap.get(exercise.metricId)?.name || 'Unknown exercise',
      strengthMeasure: exercise.strengthMeasure || 'reps',
      targetSets: exercise.targetSets ?? null,
      ...(exercise.strengthMeasure === 'duration'
        ? { targetDurationSeconds: exercise.targetDurationSeconds ?? null }
        : { targetReps: exercise.targetReps ?? null }),
      ...(exercise.targetTempo ? { targetTempo: exercise.targetTempo } : {}),
      sessions: readings.length,
      firstValue: first,
      latestValue: latest,
      change: readings.length < 2 ? null : latest - first,
      sessionsDetail: sessionDetails,
    };
  });

  const outcomeProgress = (plan.outcomeMetrics || []).map((outcome) => {
    const readings = entries
      .filter((entry) => entry.metricId === outcome.metricId)
      .filter((entry) => {
        const recordedAt = new Date(entry.recordedAt).getTime();
        return Number.isFinite(recordedAt) && recordedAt >= start && recordedAt <= end;
      })
      .map((entry) => ({ recordedAt: new Date(entry.recordedAt).getTime(), value: getEntryNumericValue(entry) }))
      .filter((entry) => entry.value !== null)
      .sort((a, b) => a.recordedAt - b.recordedAt);
    const first = readings[0]?.value ?? null;
    const latest = readings.at(-1)?.value ?? null;
    return {
      metricId: outcome.metricId,
      metricName: metricMap.get(outcome.metricId)?.name || 'Unknown metric',
      direction: outcome.direction,
      firstValue: first,
      latestValue: latest,
      progress: readings.length < 2
        ? 'not-enough-data'
        : compareOutcomeValues(first, latest, outcome.direction),
    };
  });

  return {
    sessionsCompleted: includedSessions.length,
    exerciseProgress,
    outcomeProgress,
  };
}
