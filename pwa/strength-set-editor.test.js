import assert from 'node:assert/strict';
import test from 'node:test';

import { normalizeStrengthSet, resolveStrengthSetPrefill } from './strength-set-editor.js';

test('resolves strength set prefill with previous-set then exercise defaults', () => {
  assert.deepEqual(resolveStrengthSetPrefill(
    [{ loadValue: 50, reps: 8, tempo: '3-1-1-0' }],
    0,
    'reps',
    { reps: 10, tempo: '2-0-1-0' }
  ), { loadValue: 50, measureValue: 8, tempo: '3-1-1-0' });
  assert.deepEqual(resolveStrengthSetPrefill([], 0, 'reps', { reps: 10, tempo: '2-0-1-0' }),
    { loadValue: '', measureValue: 10, tempo: '2-0-1-0' });
});

test('normalizes valid strength sets and rejects invalid load or reps', () => {
  assert.deepEqual(normalizeStrengthSet('62.5', '8'), { loadValue: 62.5, reps: 8 });
  assert.deepEqual(normalizeStrengthSet('', '8'), { reps: 8 });
  assert.deepEqual(normalizeStrengthSet('50', '8', 'reps', '3-1-1-0'), { loadValue: 50, reps: 8, tempo: '3-1-1-0' });
  assert.throws(() => normalizeStrengthSet('50', '8', 'reps', '3-1-1'), /four dash-separated/);
  assert.throws(() => normalizeStrengthSet('50', '0'), /whole-number rep count/);
  assert.throws(() => normalizeStrengthSet('50', '8.5'), /whole-number rep count/);
});

test('normalizes timed sets with optional added load', () => {
  assert.deepEqual(normalizeStrengthSet('', '30', 'duration'), { durationSeconds: 30 });
  assert.deepEqual(normalizeStrengthSet('5', '30', 'duration'), { loadValue: 5, durationSeconds: 30 });
  assert.throws(() => normalizeStrengthSet('', '0', 'duration'), /duration/);
});
