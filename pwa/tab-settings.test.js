import assert from 'node:assert/strict';
import test from 'node:test';
import {
  loadVisibleOptionalTabs,
  normalizeVisibleOptionalTabs,
  saveVisibleOptionalTabs,
  TAB_VISIBILITY_KEY,
} from './tab-settings.js';

test('tab visibility filters unknown IDs and defaults when storage is absent', () => {
  assert.deepEqual(
    [...normalizeVisibleOptionalTabs(['books', 'unknown', 'workouts'])].sort(),
    ['books', 'workouts']
  );
  const storage = { getItem: () => null };
  assert.equal(loadVisibleOptionalTabs(storage).size, 5);
});

test('tab visibility round-trips through storage', () => {
  let value;
  const storage = {
    getItem: () => value,
    setItem: (key, stored) => {
      assert.equal(key, TAB_VISIBILITY_KEY);
      value = stored;
    },
  };
  saveVisibleOptionalTabs(new Set(['books', 'recipes']), storage);
  assert.deepEqual([...loadVisibleOptionalTabs(storage)].sort(), ['books', 'recipes']);
});
