import assert from 'node:assert/strict';
import test from 'node:test';

import { fillMissingDatesWithZero, getStartDateForPeriod, resampleAndProcessData } from './stats.js';

test('calculates period start dates with calendar arithmetic', () => {
  const anchor = new Date(2024, 5, 15, 12);

  assert.deepEqual(getStartDateForPeriod('Week', anchor), new Date(2024, 5, 8, 12));
  assert.deepEqual(getStartDateForPeriod('Month', anchor), new Date(2024, 4, 15, 12));
  assert.deepEqual(getStartDateForPeriod('6M', anchor), new Date(2023, 11, 15, 12));
  assert.deepEqual(getStartDateForPeriod('Year', anchor), new Date(2023, 5, 15, 12));
  assert.deepEqual(getStartDateForPeriod('All', anchor), new Date(0));
});

test('uses the latest valid entry for each day and filters by metric', () => {
  const today = new Date();
  const latestTime = new Date(today);
  latestTime.setHours(18, 0, 0, 0);
  const earlierTime = new Date(today);
  earlierTime.setHours(9, 0, 0, 0);
  const previousDay = new Date(today);
  previousDay.setDate(previousDay.getDate() - 1);
  previousDay.setHours(12, 0, 0, 0);

  const result = resampleAndProcessData([
    { metricId: 'metric-a', recordedAt: latestTime.toISOString(), value: 8 },
    { metricId: 'metric-a', recordedAt: earlierTime.toISOString(), value: 3 },
    { metricId: 'metric-a', recordedAt: previousDay.toISOString(), value: 2 },
    { metricId: 'metric-b', recordedAt: latestTime.toISOString(), value: 99 },
    { metricId: 'metric-a', recordedAt: 'not-a-date', value: 100 },
  ], { id: 'metric-a', metricKind: 'quantitative' }, 'Week', 'Max Load');

  assert.deepEqual(result.map(({ value }) => value), [2, 8]);
});

test('leaves missing days out and preserves explicitly recorded zero values', () => {
  const today = new Date();
  today.setHours(12, 0, 0, 0);
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  const twoDaysAgo = new Date(today);
  twoDaysAgo.setDate(twoDaysAgo.getDate() - 2);

  const result = resampleAndProcessData([
    { metricId: 'metric-a', recordedAt: twoDaysAgo.toISOString(), value: null },
    { metricId: 'metric-a', recordedAt: today.toISOString(), value: '' },
    { metricId: 'metric-a', recordedAt: today.toISOString(), value: 4 },
    { metricId: 'metric-a', recordedAt: yesterday.toISOString(), value: 0 },
  ], { id: 'metric-a', metricKind: 'quantitative' }, 'Week', 'Max Load');

  assert.deepEqual(result.map(({ value }) => value), [0, 4]);
});

test('fills missing dates with zeros only when the metric opt-in is enabled', () => {
  const today = new Date();
  today.setHours(12, 0, 0, 0);
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  const twoDaysAgo = new Date(today);
  twoDaysAgo.setDate(twoDaysAgo.getDate() - 2);

  const entries = [
    { metricId: 'headache', recordedAt: twoDaysAgo.toISOString(), value: 3 },
    { metricId: 'headache', recordedAt: today.toISOString(), value: 1 },
  ];
  const optOut = resampleAndProcessData(entries, {
    id: 'headache',
    metricKind: 'score',
    rangeStart: 0,
    rangeEnd: 5,
  }, 'Week', 'Max Load');
  assert.deepEqual(optOut.map(({ value }) => value), [3, 1]);

  const optIn = resampleAndProcessData(entries, {
    id: 'headache',
    metricKind: 'score',
    rangeStart: 0,
    rangeEnd: 5,
    missingValuesAsZero: true,
  }, 'Week', 'Max Load');
  assert.equal(optIn.length, 8);
  assert.equal(optIn.filter(({ value }) => value === 0).length, 6);
  assert.equal(optIn.at(-1).value, 1);
  assert.equal(optIn.find(({ value }) => value === 3)?.value, 3);
});

test('fills missing dates with reusable zero-date helper', () => {
  const start = new Date(2026, 0, 1);
  const end = new Date(2026, 0, 3);
  const points = [{ date: new Date(2026, 0, 1), dateStr: '1 Jan', value: 4 }];
  const filled = fillMissingDatesWithZero(points, start, end);
  assert.deepEqual(filled.map(({ value }) => value), [4, 0, 0]);
});

test('bounds the All period to recorded dates and returns no points for an empty metric', () => {
  const result = resampleAndProcessData([
    { metricId: 'metric-a', recordedAt: '2020-01-02T12:00:00.000Z', value: 2 },
    { metricId: 'metric-a', recordedAt: new Date().toISOString(), value: 4 },
  ], { id: 'metric-a', metricKind: 'quantitative' }, 'All', 'Max Load');

  assert.deepEqual(result.map(({ value }) => value), [2, 4]);
  assert.deepEqual(
    resampleAndProcessData([], { id: 'metric-a', metricKind: 'quantitative' }, 'All', 'Max Load'),
    []
  );
});

test('resamples strength entries using the selected aggregate', () => {
  const today = new Date();
  today.setHours(12, 0, 0, 0);

  const result = resampleAndProcessData([
    {
      metricId: 'strength',
      recordedAt: today.toISOString(),
      sets: [{ loadKg: 60, reps: 8 }, { loadKg: 70, reps: 5 }],
    },
  ], { id: 'strength', metricKind: 'strength_session' }, 'Week', 'Total Volume');

  assert.equal(result.length, 1);
  assert.equal(result[0].value, 830);
});

test('resamples timed strength entries as durations rather than loads', () => {
  const today = new Date();
  today.setHours(12, 0, 0, 0);

  const result = resampleAndProcessData([
    {
      metricId: 'plank',
      recordedAt: today.toISOString(),
      sets: [{ durationSeconds: 25 }, { durationSeconds: 30 }],
    },
  ], { id: 'plank', metricKind: 'strength_session', strengthMeasure: 'duration' }, 'Week', 'Max Duration');

  assert.equal(result[0].value, 30);
});
