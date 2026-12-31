import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildNutritionPrompt,
  formatNutrientTrendVerdict,
  getEffectiveNutritionTarget,
  getNutritionTargetRevisionsForPeriod,
  getNutritionPreviewRecords,
  filterNutritionDaysForPeriod,
  normalizeNutritionDay,
  NUTRIENTS,
  NUTRITION_PREVIEW_LIMIT,
  normalizeNutritionTarget,
  parseNutritionImportJson,
  summarizeNutrientTrend,
} from './nutrition.js';

test('finds effective nutrition targets and revisions for chart periods', () => {
  const targets = [
    { nutrientId: 'protein', type: 'minimum', value: 120, effectiveFrom: '2026-01-01' },
    { nutrientId: 'protein', type: 'minimum', value: 140, effectiveFrom: '2026-01-10' },
  ];
  assert.equal(getEffectiveNutritionTarget(targets, 'protein', '2026-01-05').value, 120);
  assert.deepEqual(
    getNutritionTargetRevisionsForPeriod(targets, 'protein', '2026-01-05', '2026-01-15')
      .map((target) => [target.effectiveFrom, target.value]),
    [['2026-01-01', 120], ['2026-01-10', 140]]
  );
});

test('filters nutrition days by the selected period and returns them chronologically', () => {
  const days = [
    { date: '2026-11-15', values: {} },
    { date: '2026-11-07', values: {} },
    { date: '2026-11-08', values: {} },
    { date: '2026-11-16', values: {} },
  ];
  const endDate = new Date(2026, 10, 15, 12);

  assert.deepEqual(
    filterNutritionDaysForPeriod(days, 'Week', endDate).map((day) => day.date),
    ['2026-11-08', '2026-11-15']
  );
  assert.deepEqual(
    filterNutritionDaysForPeriod(days, 'All', endDate).map((day) => day.date),
    ['2026-11-07', '2026-11-08', '2026-11-15']
  );
});

test('parses a JSON array and fills unspecified nutrients with null', () => {
  const parsed = parseNutritionImportJson(JSON.stringify([
    { date: '2026-11-08', calories: 2140, protein_g: 142, carbs_g: 230, fat_g: 72 },
  ]));
  assert.equal(parsed.records.length, 1);
  assert.deepEqual(parsed.records[0].values, {
    calories: 2140,
    protein: 142,
    carbs: 230,
    fat: 72,
    saturated_fat: null,
    fiber: null,
    vegetables: null,
  });
  assert.deepEqual(parsed.unknownFields, []);
});

test('accepts a days wrapper and reports unknown fields without importing them', () => {
  const parsed = parseNutritionImportJson(JSON.stringify({
    days: [{ date: '2026-11-08', calories: 2000, salt_g: 5 }],
  }));
  assert.deepEqual(parsed.unknownFields, ['salt_g']);
  assert.equal(parsed.records[0].values.calories, 2000);
});

test('normalizes daily vegetable intake in grams', () => {
  const parsed = parseNutritionImportJson(JSON.stringify([
    { date: '2026-11-08', vegetables_g: 400 },
  ]));
  assert.equal(parsed.records[0].values.vegetables, 400);
  assert.deepEqual(parsed.unknownFields, []);
});

test('limits preview to 30 days while retaining the full import count', () => {
  const records = Array.from({ length: 42 }, (_, index) => ({ date: `2026-01-${String(index + 1).padStart(2, '0')}` }));
  const preview = getNutritionPreviewRecords(records);
  assert.equal(NUTRITION_PREVIEW_LIMIT, 30);
  assert.equal(preview.records.length, 30);
  assert.equal(preview.omittedCount, 12);
  assert.equal(preview.totalCount, 42);
  assert.equal(preview.records[0], records[0]);
  assert.equal(preview.records.at(-1), records[29]);
});

test('normalizes nutrition targets and rejects invalid range values', () => {
  const target = normalizeNutritionTarget({
    nutrientId: 'calories',
    type: 'range',
    minValue: 1800,
    maxValue: 2200,
    effectiveFrom: '2026-11-08',
    note: '  Training day  ',
  });
  assert.equal(target.id, 'calories-2026-11-08');
  assert.equal(target.note, 'Training day');
  assert.throws(() => normalizeNutritionTarget({
    nutrientId: 'protein',
    type: 'range',
    minValue: 150,
    maxValue: 100,
    effectiveFrom: '2026-11-08',
  }), /minimum no greater than the maximum/);
  assert.throws(() => normalizeNutritionTarget({
    nutrientId: 'unknown',
    type: 'minimum',
    value: 1,
    effectiveFrom: '2026-11-08',
  }), /supported nutrition value/);
});

test('rejects invalid dates, negative values, duplicate days, and empty records', () => {
  assert.throws(() => normalizeNutritionDay({ date: '2026-02-30', calories: 1 }), /Invalid nutrition date/);
  assert.throws(() => normalizeNutritionDay({ date: '2026-11-08', calories: -1 }), /non-negative number/);
  assert.throws(() => normalizeNutritionDay({ date: '2026-11-08' }), /at least one numeric/);
  assert.throws(() => parseNutritionImportJson(JSON.stringify([
    { date: '2026-11-08', calories: 1 },
    { date: '2026-11-08', calories: 2 },
  ])), /more than one record/);
});

test('summarizes nutrient trends against per-day effective targets', () => {
  const protein = NUTRIENTS.find((nutrient) => nutrient.id === 'protein');
  const days = [
    { date: '2026-01-10', values: { protein: 150 } },
    { date: '2026-01-01', values: { protein: 120 } },
    { date: '2026-01-02', values: { protein: null } },
    { date: '2026-01-03', values: {} },
  ];
  const targets = [
    { nutrientId: 'protein', type: 'minimum', value: 130, effectiveFrom: '2026-01-01' },
    { nutrientId: 'protein', type: 'minimum', value: 140, effectiveFrom: '2026-01-05' },
  ];
  const summary = summarizeNutrientTrend(days, protein, targets);
  assert.equal(summary.daysWithData, 2);
  assert.equal(summary.average, 135);
  assert.equal(summary.daysWithTarget, 2);
  assert.equal(summary.metDays, 1);
  assert.equal(summary.target.value, 140);
});

test('summarizes trends without targets or data', () => {
  const protein = NUTRIENTS.find((nutrient) => nutrient.id === 'protein');
  const noTargets = summarizeNutrientTrend([{ date: '2026-01-01', values: { protein: 100 } }], protein, []);
  assert.equal(noTargets.target, null);
  assert.equal(noTargets.daysWithTarget, 0);
  assert.equal(noTargets.average, 100);

  const noData = summarizeNutrientTrend([{ date: '2026-01-01', values: {} }], protein, [
    { nutrientId: 'protein', type: 'minimum', value: 100, effectiveFrom: '2026-01-01' },
  ]);
  assert.equal(noData.daysWithData, 0);
  assert.equal(noData.average, null);
  assert.equal(noData.target.value, 100);
});

test('formats trend verdicts for each target type', () => {
  const protein = NUTRIENTS.find((nutrient) => nutrient.id === 'protein');
  const calories = NUTRIENTS.find((nutrient) => nutrient.id === 'calories');
  const base = { daysWithData: 7, metDays: 3, daysWithTarget: 7 };

  assert.equal(
    formatNutrientTrendVerdict({ ...base, average: 95, target: { type: 'minimum', value: 100 } }, protein),
    'Avg 95.0 g/day vs ≥ 100.0 g — 5.0 g short · met on 3 of 7 days'
  );
  assert.equal(
    formatNutrientTrendVerdict({ ...base, average: 105, metDays: 6, target: { type: 'minimum', value: 100 } }, protein),
    'Avg 105.0 g/day vs ≥ 100.0 g — 5.0 g above · met on 6 of 7 days'
  );
  assert.equal(
    formatNutrientTrendVerdict({ ...base, average: 100, target: { type: 'minimum', value: 100 } }, protein),
    'Avg 100.0 g/day vs ≥ 100.0 g — on target · met on 3 of 7 days'
  );
  assert.equal(
    formatNutrientTrendVerdict({ ...base, average: 2100, metDays: 5, target: { type: 'maximum', value: 2000 } }, calories),
    'Avg 2100 kcal/day vs ≤ 2000 kcal — 100 kcal over · within limit on 5 of 7 days'
  );
  assert.equal(
    formatNutrientTrendVerdict({ ...base, average: 1900, target: { type: 'maximum', value: 2000 } }, calories),
    'Avg 1900 kcal/day vs ≤ 2000 kcal — 100 kcal under · within limit on 3 of 7 days'
  );
  assert.equal(
    formatNutrientTrendVerdict({ ...base, average: 120, metDays: 6, target: { type: 'range', minValue: 100, maxValue: 150 } }, protein),
    'Avg 120.0 g/day vs 100.0–150.0 g · in range on 6 of 7 days'
  );
  assert.equal(
    formatNutrientTrendVerdict({ ...base, average: 90, target: { type: 'range', minValue: 100, maxValue: 150 } }, protein),
    'Avg 90.0 g/day vs 100.0–150.0 g — 10.0 g below range · in range on 3 of 7 days'
  );
  assert.equal(
    formatNutrientTrendVerdict({ ...base, average: 160, target: { type: 'range', minValue: 100, maxValue: 150 } }, protein),
    'Avg 160.0 g/day vs 100.0–150.0 g — 10.0 g above range · in range on 3 of 7 days'
  );
  assert.equal(
    formatNutrientTrendVerdict({ ...base, average: 95, target: null }, protein),
    'Avg 95.0 g/day · no target set'
  );
  assert.equal(
    formatNutrientTrendVerdict({ daysWithData: 0, average: null, metDays: 0, daysWithTarget: 0, target: null }, protein),
    ''
  );
});

test('formatNutrientTrendVerdict handles partial target coverage and singular days', () => {
  const protein = NUTRIENTS.find((nutrient) => nutrient.id === 'protein');
  assert.equal(
    formatNutrientTrendVerdict(
      { daysWithData: 2, average: 130, metDays: 1, daysWithTarget: 1, target: { type: 'minimum', value: 120 } },
      protein
    ),
    'Avg 130.0 g/day vs ≥ 120.0 g — 10.0 g above · met on 1 of 1 day'
  );
  assert.equal(
    formatNutrientTrendVerdict(
      { daysWithData: 2, average: 130, metDays: 0, daysWithTarget: 0, target: { type: 'minimum', value: 120 } },
      protein
    ),
    'Avg 130.0 g/day vs ≥ 120.0 g — 10.0 g above'
  );
});

test('builds a nutrition tracking prompt with all nutrient keys', () => {
  const prompt = buildNutritionPrompt();
  for (const nutrient of NUTRIENTS) {
    assert.ok(prompt.includes(`"${nutrient.key}"`), `prompt missing key ${nutrient.key}`);
  }
  assert.match(prompt, /COMPLETE updated array/);
  assert.match(prompt, /One record per date/);
  assert.doesNotMatch(prompt, /standard meals/);
});

test('includes standard meals in the prompt when provided', () => {
  const meals = [{ name: 'Oatmeal', calories: 400, protein_g: 15, carbs_g: 60, fat_g: 10 }];
  const prompt = buildNutritionPrompt(meals);
  assert.match(prompt, /My standard meals/);
  assert.match(prompt, /"name": "Oatmeal"/);
  assert.match(prompt, /"calories": 400/);
});
