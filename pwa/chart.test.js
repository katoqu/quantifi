import assert from 'node:assert/strict';
import test from 'node:test';

import {
  generateComparisonSvgChart,
  generateNutritionSvgChart,
  generateSvgChart,
  isSparseChartData,
  renderSparkline,
} from './chart.js';

const sampleData = [
  { date: new Date(2026, 0, 1), dateStr: 'Jan 1', value: 2 },
  { date: new Date(2026, 0, 2), dateStr: 'Jan 2', value: 4 },
];

test('renders one single-axis card per nutrient with verdict lines and sparse values', () => {
  const chart = generateNutritionSvgChart([
    {
      date: '2026-01-01',
      values: {
        calories: 2000,
        protein: 130,
        carbs: 220,
        fat: 70,
        saturated_fat: 18,
        fiber: 28,
        vegetables: 400,
      },
    },
    {
      date: '2026-01-02',
      values: {
        calories: 2100,
        protein: 135,
        carbs: null,
        fat: 72,
        saturated_fat: null,
        fiber: 30,
        vegetables: null,
      },
    },
  ]);

  assert.equal((chart.match(/<svg/g) || []).length, 7);
  assert.equal((chart.match(/nutrition-trend-card-title/g) || []).length, 7);
  assert.match(chart, /Calories \(kcal\)/);
  assert.match(chart, /Protein \(g\)/);
  assert.match(chart, /aria-label="Protein trend in g"/);
  assert.doesNotMatch(chart, /Grams \(g\)/);
  assert.doesNotMatch(chart, /days plotted/);
  assert.doesNotMatch(chart, /nutrition-trend-group-heading/);
  for (const nutrient of ['Calories', 'Protein', 'Carbs', 'Fat', 'Saturated fat', 'Fiber', 'Vegetables']) {
    assert.match(chart, new RegExp(nutrient));
  }
  assert.match(chart, /aria-label="Jan 2: Protein 135\.0 g"/);
  assert.doesNotMatch(chart, /Jan 2: Carbs/);
  assert.doesNotMatch(chart, /Jan 2: Saturated fat/);
  assert.match(chart, /aria-label="Jan 1: Vegetables 400\.0 g"/);
  assert.match(chart, /Avg 2050 kcal\/day · no target set/);
  assert.match(chart, /Avg 132\.5 g\/day · no target set/);
});

test('renders a no-data message for an empty nutrition period', () => {
  assert.match(generateNutritionSvgChart([]), /No nutrition data in this period\./);
});

test('preserves fractional values on data-driven nutrition axes', () => {
  const chart = generateNutritionSvgChart([{
    date: '2026-01-01',
    values: { calories: 2000, protein: 1 },
  }]);

  assert.match(chart, />0\.75<\/text>/);
  assert.match(chart, />1\.25<\/text>/);
  assert.match(chart, />1800<\/text>/);
  assert.doesNotMatch(chart, />0<\/text>/);
});

test('starts the y axis near the data instead of zero', () => {
  const chart = generateNutritionSvgChart([
    { date: '2026-01-01', values: { protein: 95 } },
    { date: '2026-01-02', values: { protein: 105 } },
  ]);

  // data 95–105 → nice-stepped axis 80–120 (capped at ~5 intervals), not 0–105
  assert.match(chart, />80<\/text>/);
  assert.match(chart, />120<\/text>/);
  assert.doesNotMatch(chart, />0<\/text>/);
});

test('keeps target values inside the y axis range', () => {
  const chart = generateNutritionSvgChart([
    { date: '2026-01-01', values: { protein: 100 } },
    { date: '2026-01-02', values: { protein: 110 } },
  ], [
    { nutrientId: 'protein', type: 'minimum', value: 60, effectiveFrom: '2026-01-01' },
  ]);

  // target 60 sits below the data (100–110); the axis must extend down to include it
  assert.match(chart, />40<\/text>/);
  assert.match(chart, /Protein target: 60/);
  assert.match(chart, /stroke-dasharray="5,4"/);
});

test('guards against overzoom when data is flat', () => {
  const chart = generateNutritionSvgChart([
    { date: '2026-01-01', values: { protein: 100 } },
    { date: '2026-01-02', values: { protein: 101 } },
  ]);

  // flat data 100–101 must not zoom to a 100–101 axis; min span ≈ 20% of max
  assert.match(chart, />90<\/text>/);
  assert.match(chart, />115<\/text>/);
  assert.doesNotMatch(chart, />85<\/text>/);
});

test('groups nutrition trend cards by target direction', () => {
  const chart = generateNutritionSvgChart([{
    date: '2026-01-01',
    values: { calories: 2000, protein: 130, fat: 70 },
  }], [
    { nutrientId: 'protein', type: 'minimum', value: 140, effectiveFrom: '2026-01-01' },
    { nutrientId: 'fat', type: 'maximum', value: 80, effectiveFrom: '2026-01-01' },
  ]);

  assert.match(chart, /More of/);
  assert.match(chart, /Stay below/);
  assert.match(chart, /Other/);
  assert.match(chart, /Protein \(g\)/);
  assert.match(chart, /Fat \(g\)/);
  assert.match(chart, /Calories \(kcal\)/);
  assert.equal((chart.match(/nutrition-trend-card-title/g) || []).length, 3);
  assert.match(chart, /Avg 130\.0 g\/day vs ≥ 140\.0 g — 10\.0 g short · met on 0 of 1 day/);
  assert.match(chart, /Avg 70\.0 g\/day vs ≤ 80\.0 g — 10\.0 g under · within limit on 1 of 1 day/);
  assert.match(chart, /Avg 2000 kcal\/day · no target set/);
});

test('renders nutrition target lines and ranges in cards', () => {
  const chart = generateNutritionSvgChart([{
    date: '2026-01-01',
    values: { calories: 2000, protein: 130, fat: 70 },
  }], [
    { nutrientId: 'protein', type: 'minimum', value: 140, effectiveFrom: '2026-01-01' },
    { nutrientId: 'fat', type: 'range', minValue: 60, maxValue: 80, effectiveFrom: '2026-01-01' },
  ]);

  assert.match(chart, /Protein target: 140/);
  assert.match(chart, /<rect x="44"[^>]+opacity="0\.10"/);
  assert.match(chart, /stroke-dasharray="5,4"/);
  assert.match(chart, /Avg 70\.0 g\/day vs 60\.0–80\.0 g · in range on 1 of 1 day/);
});

test('renders nutrition target revisions as effective-date segments', () => {
  const chart = generateNutritionSvgChart([
    { date: '2026-01-01', values: { protein: 120 } },
    { date: '2026-01-10', values: { protein: 130 } },
  ], [
    { nutrientId: 'protein', type: 'minimum', value: 140, effectiveFrom: '2026-01-01' },
    { nutrientId: 'protein', type: 'minimum', value: 150, effectiveFrom: '2026-01-05' },
  ]);

  assert.match(chart, /Protein target: 140/);
  assert.match(chart, /Protein target: 150/);
  assert.match(chart, /Avg 125\.0 g\/day vs ≥ 150\.0 g — 25\.0 g short · met on 0 of 2 days/);
});

test('renders muted cards for targets without data and omits nutrients without either', () => {
  const chart = generateNutritionSvgChart([
    { date: '2026-01-01', values: { protein: 130 } },
  ], [
    { nutrientId: 'fiber', type: 'minimum', value: 30, effectiveFrom: '2026-01-01' },
  ]);

  assert.match(chart, /Protein \(g\)/);
  assert.match(chart, /Fiber \(g\)/);
  assert.match(chart, /No data logged in this period · target: At least 30\.0 g/);
  assert.doesNotMatch(chart, /Carbs \(g\)/);
  assert.doesNotMatch(chart, /Calories \(kcal\)/);
  assert.equal((chart.match(/nutrition-trend-card-title/g) || []).length, 2);
});

test('falls back to the no-data message when no nutrient has data or a target', () => {
  const chart = generateNutritionSvgChart([{ date: '2026-01-01', values: {} }], []);
  assert.match(chart, /No nutrition data in this period\./);
  assert.doesNotMatch(chart, /<svg/);
});

test('renders a no-data message for an empty period', () => {
  assert.match(generateSvgChart([], { metricKind: 'quantitative' }), /No data in this period\./);
  assert.doesNotMatch(generateSvgChart([], { metricKind: 'quantitative' }), /<svg/);
});

test('renders quantitative values as a line chart with average and unit', () => {
  const chart = generateSvgChart(sampleData, {
    metricKind: 'quantitative',
    unitName: 'reps',
  });

  assert.match(chart, /<svg[^>]+viewBox="0 0 600 240"/);
  assert.match(chart, /<path d="M [\d.]+ [\d.]+ C /);
  assert.equal((chart.match(/<circle class="chart-mark"/g) || []).length, 2);
  assert.match(chart, /Average: 3\.0 \(reps\)/);
  assert.match(chart, /2 recorded days/);
  assert.match(chart, /aria-label="Jan 1: 2 reps"/);
  assert.match(chart, /<title>Jan 1: 2 reps<\/title>/);
  assert.match(chart, /class="chart-tooltip"/);
});

test('identifies widely spaced observations as sparse data', () => {
  assert.equal(isSparseChartData([
    { date: new Date(2026, 0, 1), value: 1 },
    { date: new Date(2026, 0, 31), value: 3 },
  ]), true);
  assert.equal(isSparseChartData([
    { date: new Date(2026, 0, 1), value: 1 },
    { date: new Date(2026, 0, 8), value: 3 },
  ]), false);
});

test('renders sparse quantitative observations as lollipops instead of thin curves', () => {
  const chart = generateSvgChart([
    { date: new Date(2026, 0, 1), dateStr: 'Jan 1', value: 2 },
    { date: new Date(2026, 0, 31), dateStr: 'Jan 31', value: 4 },
  ], { metricKind: 'quantitative', unitName: 'kg' });

  assert.doesNotMatch(chart, /<path /);
  assert.equal((chart.match(/<line x1=/g) || []).length >= 3, true);
  assert.equal((chart.match(/<circle class="chart-mark"/g) || []).length, 2);
  assert.match(chart, /r="6"/);
});

test('renders comparison series with independent axes, colors, and original values in tooltips', () => {
  const chart = generateComparisonSvgChart(
    [
      { date: new Date(2026, 0, 1), dateStr: 'Jan 1', value: 2 },
      { date: new Date(2026, 0, 2), dateStr: 'Jan 2', value: 4 },
    ],
    { name: 'Weight', metricKind: 'quantitative', unitName: 'kg' },
    [
      { date: new Date(2026, 0, 1), dateStr: 'Jan 1', value: 1000 },
      { date: new Date(2026, 0, 2), dateStr: 'Jan 2', value: 2000 },
    ],
    { name: 'Cadence', metricKind: 'quantitative', unitName: 'rpm' }
  );

  assert.match(chart, /Weight \(kg\)/);
  assert.match(chart, /Cadence \(rpm\)/);
  assert.match(chart, /fill="#3b82f6"/);
  assert.match(chart, /fill="#c2410c"/);
  assert.match(chart, /aria-label="Weight: Jan 1: 2 kg"/);
  assert.match(chart, /aria-label="Cadence: Jan 1: 1000 rpm"/);
  assert.match(chart, /x="576" y="[\d.]+" font-size="10" fill="#c2410c"/);
});

test('preserves integer score ticks and marks long gaps in comparison series', () => {
  const chart = generateComparisonSvgChart(
    [
      { date: new Date(2026, 0, 1), dateStr: 'Jan 1', value: 1 },
      { date: new Date(2026, 0, 2), dateStr: 'Jan 2', value: 3 },
      { date: new Date(2026, 0, 7), dateStr: 'Jan 7', value: 5 },
      { date: new Date(2026, 0, 8), dateStr: 'Jan 8', value: 4 },
    ],
    { name: 'Mood', metricKind: 'score', rangeStart: 1, rangeEnd: 5 },
    [{ date: new Date(2026, 0, 1), dateStr: 'Jan 1', value: 10 }],
    { name: 'Steps', metricKind: 'count' }
  );
  const scoreTicks = [...chart.matchAll(/<text x="58" y="[\d.]+" font-size="10" fill="#3b82f6" text-anchor="end">([^<]+)<\/text>/g)]
    .map(([, tick]) => tick);

  assert.deepEqual(scoreTicks, ['1', '2', '3', '4', '5']);
  assert.match(chart, /stroke-dasharray="4,4"/);
});

test('renders a comparison series when the primary has no data and an empty message when both are empty', () => {
  const comparisonMetric = { name: 'Cadence', metricKind: 'quantitative', unitName: 'rpm' };
  const comparisonData = [{ date: new Date(2026, 0, 1), dateStr: 'Jan 1', value: 90 }];
  const chart = generateComparisonSvgChart(
    [],
    { name: 'Weight', metricKind: 'quantitative', unitName: 'kg' },
    comparisonData,
    comparisonMetric
  );

  assert.match(chart, /Cadence: Jan 1: 90 rpm/);
  assert.match(
    generateComparisonSvgChart([], { name: 'Weight' }, [], comparisonMetric),
    /No data in this period\./
  );
});

test('renders dotted curves for gaps beyond the metric cadence and smooth curves otherwise', () => {
  const chart = generateSvgChart([
    { date: new Date(2026, 0, 1), dateStr: 'Jan 1', value: 2 },
    { date: new Date(2026, 0, 2), dateStr: 'Jan 2', value: 3 },
    { date: new Date(2026, 0, 7), dateStr: 'Jan 7', value: 4 },
    { date: new Date(2026, 0, 8), dateStr: 'Jan 8', value: 5 },
  ], { metricKind: 'quantitative' });

  assert.match(chart, /<path d="M [\d.]+ [\d.]+ C /);
  assert.match(chart, /stroke-dasharray="4,4"/);
  assert.match(chart, /<path d="M [\d.]+ [\d.]+ C [^"]+"[^>]*stroke-dasharray="4,4"/);
  assert.equal((chart.match(/<circle class="chart-mark"/g) || []).length, 4);
});

test('keeps regular weekly measurements connected with smooth solid curves', () => {
  const chart = generateSvgChart([
    { date: new Date(2026, 0, 1), dateStr: 'Jan 1', value: 2 },
    { date: new Date(2026, 0, 8), dateStr: 'Jan 8', value: 4 },
    { date: new Date(2026, 0, 15), dateStr: 'Jan 15', value: 3 },
  ], { metricKind: 'quantitative' });
  const solidPath = chart.match(/<path d="([^"]+)" fill="none" stroke="var\(--primary, #3b82f6\)" stroke-width="4" \/>/)?.[1];

  assert.ok(solidPath);
  assert.equal((solidPath.match(/\bC\b/g) || []).length, 2);
  assert.doesNotMatch(chart, /<path[^>]*stroke-dasharray="4,4"/);
});

test('uses rounded, evenly spaced guide values for quantitative y-axis labels', () => {
  const data = [
    { date: new Date(2026, 0, 1), dateStr: 'Jan 1', value: 12 },
    { date: new Date(2026, 0, 2), dateStr: 'Jan 2', value: 19 },
  ];
  const chart = generateSvgChart(data, { metricKind: 'quantitative' });
  const yAxisLabels = [...chart.matchAll(/<text x="40" y="[\d.]+"[^>]*>([^<]+)<\/text>/g)]
    .map(([, label]) => label);

  assert.deepEqual(yAxisLabels, ['10', '12', '14', '16', '18', '20']);
});

test('uses clean decimal guide values when the data range is small', () => {
  const data = [
    { date: new Date(2026, 0, 1), dateStr: 'Jan 1', value: 0.1 },
    { date: new Date(2026, 0, 2), dateStr: 'Jan 2', value: 0.2 },
  ];
  const chart = generateSvgChart(data, { metricKind: 'quantitative' });
  const yAxisLabels = [...chart.matchAll(/<text x="40" y="[\d.]+"[^>]*>([^<]+)<\/text>/g)]
    .map(([, label]) => label);

  assert.deepEqual(yAxisLabels, ['0.05', '0.1', '0.15', '0.2', '0.25']);
});

test('preserves exact values in accessible chart point labels and tooltips', () => {
  const chart = generateSvgChart([
    { date: new Date(2026, 0, 1), dateStr: 'Jan 1', value: 2.345678 },
  ], {
    metricKind: 'quantitative',
    unitName: 'kg',
  });

  assert.match(chart, /aria-label="Jan 1: 2\.345678 kg"/);
  assert.match(chart, /<title>Jan 1: 2\.345678 kg<\/title>/);
  assert.match(chart, />Jan 1: 2\.345678 kg<\/text>/);
});

test('renders count metrics as bars', () => {
  const chart = generateSvgChart(sampleData, { metricKind: 'count' });

  assert.equal((chart.match(/<rect class="chart-mark"/g) || []).length, 2);
  assert.doesNotMatch(chart, /<path /);
});

test('keeps count bars from overlapping when dates are clustered', () => {
  const data = Array.from({ length: 10 }, (_, index) => {
    const date = new Date(2026, 0, index < 9 ? index + 1 : 31);
    return { date, dateStr: date.toDateString(), value: index + 1 };
  });
  const chart = generateSvgChart(data, { metricKind: 'count' });
  const bars = [...chart.matchAll(/<rect class="chart-mark" x="([\d.]+)"[^>]*width="([\d.]+)"/g)]
    .map(([, x, width]) => ({ x: Number(x), width: Number(width) }));

  assert.equal(bars.length, data.length);
  assert.ok(bars.every((bar, index) => index === 0 || bars[index - 1].x + bars[index - 1].width <= bar.x));
});

test('renders score metrics as bars and respects the score range', () => {
  const chart = generateSvgChart(sampleData, {
    metricKind: 'score',
    rangeStart: 1,
    rangeEnd: 5,
  });

  assert.equal((chart.match(/<rect class="chart-mark"/g) || []).length, 2);
  assert.match(chart, /<text[^>]*>1<\/text>/);
  assert.match(chart, /<text[^>]*>5<\/text>/);
});

test('renders a placeholder for empty sparkline data', () => {
  assert.match(renderSparkline([], 'red'), /<span[^>]*>—<\/span>/);
  assert.match(renderSparkline([undefined, 'invalid'], 'red'), /<span[^>]*>—<\/span>/);
});

test('renders quantitative sparklines and keeps a single value centered', () => {
  const sparkline = renderSparkline([1, 3, 2], 'purple');
  assert.match(sparkline, /<polyline[^>]*stroke="purple"/);
  assert.match(sparkline, /points="4\.00,[\d.]+ 96\.00,[\d.]+ 188\.00,[\d.]+"/);

  const singleValue = renderSparkline([5], 'purple');
  assert.match(singleValue, /points="4,14 188,14"/);
});

test('renders count sparklines as bars with a marker for the latest value', () => {
  const sparkline = renderSparkline([2, 4, 3], 'orange', { kind: 'count' });
  assert.equal((sparkline.match(/<rect /g) || []).length, 3);
  assert.match(sparkline, /fill="orange"/);
  assert.equal((sparkline.match(/<circle /g) || []).length, 1);
});

test('colors score sparklines according to range and direction', () => {
  const higherIsBetter = renderSparkline([1, 5], 'blue', {
    kind: 'score',
    rangeStart: 1,
    rangeEnd: 5,
  });
  const lowerIsBetter = renderSparkline([1, 5], 'blue', {
    kind: 'score',
    rangeStart: 1,
    rangeEnd: 5,
    higherIsBetter: false,
  });

  assert.match(higherIsBetter, /fill="rgb\(40,180,80\)"/);
  assert.match(lowerIsBetter, /fill="rgb\(220,60,70\)"/);
});
