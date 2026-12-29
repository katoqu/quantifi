import assert from 'node:assert/strict';
import test from 'node:test';

import { findWorkoutMetricMatches, parseWorkoutImportJson } from './workout-import.js';

const workoutFile = {
  format: 'quantifi-workout',
  version: 1,
  plan: {
    name: 'Upper A',
    exercises: [{
      key: 'bench',
      metric: {
        name: 'Barbell bench press',
        description: 'Classic upper body push exercise',
        category: 'Chest',
        strengthMeasure: 'reps',
        unitName: 'kg',
        loadRole: 'required',
        strengthPrimary: 'load',
        aliases: ['bench press'],
      },
      targetSets: 3,
      targetReps: 8,
    }, {
      key: 'plank',
      metric: {
        name: 'Plank',
        description: 'Core stability hold',
        category: 'Core',
        strengthMeasure: 'duration',
        loadRole: 'none',
        strengthPrimary: 'duration',
      },
      targetSets: 2,
      targetDurationSeconds: 30,
    }],
    outcomeMetrics: [{
      key: 'weight',
      metric: {
        name: 'Body weight',
        description: 'Morning body weight',
        category: 'Body',
        unitName: 'kg',
      },
      direction: 'decrease',
    }],
  },
};

test('parses versioned workout JSON into plan references and metric definitions', () => {
  const parsed = parseWorkoutImportJson(JSON.stringify(workoutFile));
  assert.deepEqual(parsed.plan, {
    name: 'Upper A',
    exercises: [
      {
        metricKey: 'bench',
        targetSets: 3,
        strengthMeasure: 'reps',
        targetReps: 8,
      },
      {
        metricKey: 'plank',
        targetSets: 2,
        strengthMeasure: 'duration',
        targetDurationSeconds: 30,
      },
    ],
    outcomeMetrics: [{ metricKey: 'weight', direction: 'decrease' }],
  });
  assert.deepEqual(parsed.metrics.map(({ key, name, description, category, metricKind, strengthMeasure, loadRole, strengthPrimary }) => ({
    key,
    name,
    description,
    category,
    metricKind,
    strengthMeasure,
    loadRole,
    strengthPrimary,
  })), [
    {
      key: 'bench',
      name: 'Barbell bench press',
      description: 'Classic upper body push exercise',
      category: 'Chest',
      metricKind: 'strength_session',
      strengthMeasure: 'reps',
      loadRole: 'required',
      strengthPrimary: 'load',
    },
    {
      key: 'plank',
      name: 'Plank',
      description: 'Core stability hold',
      category: 'Core',
      metricKind: 'strength_session',
      strengthMeasure: 'duration',
      loadRole: 'none',
      strengthPrimary: 'duration',
    },
    {
      key: 'weight',
      name: 'Body weight',
      description: 'Morning body weight',
      category: 'Body',
      metricKind: 'quantitative',
      strengthMeasure: undefined,
      loadRole: undefined,
      strengthPrimary: undefined,
    },
  ]);
});

test('rejects invalid loadRole and strengthPrimary values', () => {
  const invalidLoadRole = structuredClone(workoutFile);
  invalidLoadRole.plan.exercises[0].metric.loadRole = 'invalid';
  assert.throws(() => parseWorkoutImportJson(JSON.stringify(invalidLoadRole)), /load role/);

  const invalidStrengthPrimary = structuredClone(workoutFile);
  invalidStrengthPrimary.plan.exercises[0].metric.strengthPrimary = 'invalid';
  assert.throws(() => parseWorkoutImportJson(JSON.stringify(invalidStrengthPrimary)), /strength primary/);
});

test('rejects overly long descriptions', () => {
  const longDescription = structuredClone(workoutFile);
  longDescription.plan.exercises[0].metric.description = 'x'.repeat(501);
  assert.throws(() => parseWorkoutImportJson(JSON.stringify(longDescription)), /500 characters/);
});

test('rejects overly long category names', () => {
  const longCategory = structuredClone(workoutFile);
  longCategory.plan.exercises[0].metric.category = 'x'.repeat(81);
  assert.throws(() => parseWorkoutImportJson(JSON.stringify(longCategory)), /80 characters/);
});

test('rejects unsupported versions, duplicate keys, and invalid exercise targets', () => {
  assert.throws(
    () => parseWorkoutImportJson(JSON.stringify({ ...workoutFile, version: 2 })),
    /version 1/
  );
  const duplicateKey = structuredClone(workoutFile);
  duplicateKey.plan.exercises[1].key = 'bench';
  assert.throws(() => parseWorkoutImportJson(JSON.stringify(duplicateKey)), /duplicate key/);
  const invalidDuration = structuredClone(workoutFile);
  invalidDuration.plan.exercises[1].targetDurationSeconds = 0;
  assert.throws(() => parseWorkoutImportJson(JSON.stringify(invalidDuration)), /positive number/);
  const mismatchedTarget = structuredClone(workoutFile);
  mismatchedTarget.plan.exercises[1].targetReps = 8;
  assert.throws(() => parseWorkoutImportJson(JSON.stringify(mismatchedTarget)), /must not include targetReps/);
});

test('suggests normalized exact aliases and similar names while identifying incompatible measures', () => {
  const [parsedDefinition] = parseWorkoutImportJson(JSON.stringify(workoutFile)).metrics;
  const matches = findWorkoutMetricMatches(parsedDefinition, [
    { id: 'exact', name: 'Bench Press', metricKind: 'strength_session', strengthMeasure: 'reps', unitName: 'kg' },
    { id: 'similar', name: 'Barbell Press', metricKind: 'strength_session', strengthMeasure: 'reps', unitName: 'kg' },
    { id: 'timed', name: 'Barbell Bench Press', metricKind: 'strength_session', strengthMeasure: 'duration' },
    { id: 'unrelated', name: 'Squat', metricKind: 'strength_session', strengthMeasure: 'reps' },
  ]);
  assert.deepEqual(matches.map(({ metric, exact }) => [metric.id, exact]), [
    ['exact', true],
    ['timed', true],
    ['similar', false],
  ]);
  assert.equal(matches[1].measureMismatch, true);
  assert.equal(matches[1].compatible, false);
  assert.equal(matches[0].unitMismatch, false);
});
