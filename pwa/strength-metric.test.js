import assert from 'node:assert/strict';
import test from 'node:test';

import {
  computeHeadline,
  headlineOptions,
  headlineSeriesValue,
  isValidHeadline,
  resolveHeadlineKind,
  resolveLoadRole,
} from './strength-metric.js';

const repsMetric = (extra = {}) => ({
  metricKind: 'strength_session',
  strengthMeasure: 'reps',
  unitName: 'kg',
  ...extra,
});

const durationMetric = (extra = {}) => ({
  metricKind: 'strength_session',
  strengthMeasure: 'duration',
  unitName: 'kg',
  ...extra,
});

const weightedSession = {
  sets: [
    { loadValue: 80, reps: 8 },
    { loadValue: 100, reps: 5 },
  ],
};

const bodyweightSession = {
  sets: [
    { reps: 10 },
    { reps: 12 },
  ],
};

const holdSession = {
  sets: [
    { durationSeconds: 45 },
    { durationSeconds: 60 },
  ],
};

const weightedHoldSession = {
  sets: [
    { durationSeconds: 45, loadValue: 10 },
    { durationSeconds: 60, loadValue: 20 },
  ],
};

test('load role defaults to optional when missing or invalid', () => {
  assert.equal(resolveLoadRole({}), 'optional');
  assert.equal(resolveLoadRole({ loadRole: 'banana' }), 'optional');
  assert.equal(resolveLoadRole(null), 'optional');
});

test('load role passes through explicit none and required', () => {
  assert.equal(resolveLoadRole({ loadRole: 'none' }), 'none');
  assert.equal(resolveLoadRole({ loadRole: 'required' }), 'required');
  assert.equal(resolveLoadRole({ loadRole: 'optional' }), 'optional');
});

test('headline options follow measure and load role', () => {
  assert.deepEqual(headlineOptions(repsMetric({ loadRole: 'none' })), ['reps']);
  assert.deepEqual(headlineOptions(repsMetric({ loadRole: 'optional' })), ['reps', 'load']);
  assert.deepEqual(headlineOptions(repsMetric({ loadRole: 'required' })), ['reps', 'load']);
  assert.deepEqual(headlineOptions(repsMetric()), ['reps', 'load']);
  assert.deepEqual(headlineOptions(durationMetric({ loadRole: 'none' })), ['duration']);
  assert.deepEqual(headlineOptions(durationMetric()), ['duration', 'load']);
});

test('isValidHeadline rejects meaningless combinations', () => {
  assert.equal(isValidHeadline(repsMetric({ loadRole: 'none' }), 'load'), false);
  assert.equal(isValidHeadline(durationMetric(), 'reps'), false);
  assert.equal(isValidHeadline(durationMetric(), 'duration'), true);
  assert.equal(isValidHeadline(repsMetric(), 'reps'), true);
});

test('explicit headline kind wins over automatic detection', () => {
  assert.equal(resolveHeadlineKind(repsMetric({ strengthPrimary: 'reps' }), weightedSession), 'reps');
  assert.equal(resolveHeadlineKind(repsMetric({ strengthPrimary: 'load' }), bodyweightSession), 'load');
});

test('automatic headline detection matches legacy behavior', () => {
  assert.equal(resolveHeadlineKind(durationMetric(), holdSession), 'duration');
  assert.equal(resolveHeadlineKind(repsMetric(), bodyweightSession), 'reps');
  assert.equal(resolveHeadlineKind(repsMetric(), weightedSession), 'load');
  assert.equal(resolveHeadlineKind(repsMetric(), { sets: [] }), 'load');
});

test('automatic detection treats present-but-empty load fields as loaded (legacy)', () => {
  assert.equal(resolveHeadlineKind(repsMetric(), { sets: [{ loadValue: null, reps: 10 }] }), 'load');
  assert.equal(resolveHeadlineKind(repsMetric(), { sets: [{ loadValue: 0, reps: 10 }] }), 'load');
  assert.equal(resolveHeadlineKind(repsMetric(), { sets: [{ reps: 10 }] }), 'reps');
});

test('computeHeadline returns null without an entry', () => {
  assert.equal(computeHeadline(repsMetric(), null), null);
});

test('legacy bodyweight metric keeps reps headline without secondary', () => {
  const headline = computeHeadline(repsMetric(), bodyweightSession);
  assert.equal(headline.kind, 'reps');
  assert.equal(headline.primary, '12 reps');
  assert.equal(headline.secondary, null);
});

test('legacy weighted metric keeps aggregate headline without secondary', () => {
  const maxLoad = computeHeadline(repsMetric(), weightedSession);
  assert.equal(maxLoad.primary, '100.0 kg');
  assert.equal(maxLoad.secondary, null);

  const volume = computeHeadline(repsMetric(), weightedSession, { strengthAgg: 'Total Volume' });
  assert.equal(volume.primary, '1140.0 kg');
});

test('legacy duration metric keeps seconds headline', () => {
  const headline = computeHeadline(durationMetric(), holdSession);
  assert.equal(headline.primary, '60.0 sec');
  assert.equal(headline.secondary, null);
});

test('explicit reps headline shows load as muted secondary', () => {
  const headline = computeHeadline(repsMetric({ strengthPrimary: 'reps' }), weightedSession);
  assert.equal(headline.primary, '8 reps');
  assert.equal(headline.secondary, '100.0 kg');
});

test('explicit load headline shows reps as secondary', () => {
  const headline = computeHeadline(repsMetric({ strengthPrimary: 'load' }), weightedSession);
  assert.equal(headline.primary, '100.0 kg');
  assert.equal(headline.secondary, '8 reps');
});

test('explicit load headline on duration metric shows seconds as secondary', () => {
  const headline = computeHeadline(durationMetric({ strengthPrimary: 'load' }), weightedHoldSession);
  assert.equal(headline.primary, '20.0 kg');
  assert.equal(headline.secondary, '60.0 sec');
});

test('explicit duration headline shows added load as secondary', () => {
  const headline = computeHeadline(durationMetric({ strengthPrimary: 'duration' }), weightedHoldSession);
  assert.equal(headline.primary, '60.0 sec');
  assert.equal(headline.secondary, '20.0 kg');
});

test('explicit reps headline without rep sets yields no primary', () => {
  const headline = computeHeadline(repsMetric({ strengthPrimary: 'reps' }), { sets: [] });
  assert.equal(headline.primary, null);
  assert.equal(headline.secondary, null);
});

test('sparkline series only applies to explicit headlines', () => {
  assert.equal(headlineSeriesValue(repsMetric(), weightedSession), null);
  assert.equal(headlineSeriesValue(repsMetric({ strengthPrimary: 'reps' }), weightedSession), 8);
  assert.equal(headlineSeriesValue(repsMetric({ strengthPrimary: 'load' }), weightedSession), 100);
  assert.equal(headlineSeriesValue(durationMetric({ strengthPrimary: 'duration' }), holdSession), 60);
});
