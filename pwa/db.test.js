import assert from 'node:assert/strict';
import test from 'node:test';

const stores = new Map();
for (const storeName of ['categories', 'metrics', 'entries', 'changeEvents', 'nutritionDays', 'nutritionTargets', 'recipes', 'books']) {
  stores.set(storeName, new Map());
}

globalThis.indexedDB = {
  open() {
    const request = {};
    queueMicrotask(() => {
      const database = {
        objectStoreNames: { contains: () => true },
        transaction(storeName) {
          const transaction = {
            objectStore(name) {
              if (!stores.has(name)) stores.set(name, new Map());
              const records = stores.get(name);
              return {
                get(id) {
                  return createRequest(() => records.get(id) || null);
                },
                getAll() {
                  return createRequest(() => [...records.values()]);
                },
                delete(id) {
                  return createRequest(() => records.delete(id));
                },
                put(record) {
                  return createRequest(() => {
                    records.set(record.id, record);
                    return record.id;
                  });
                },
              };
            },
          };
          setTimeout(() => transaction.oncomplete?.(), 0);
          return transaction;
        },
      };
      request.result = database;
      const upgradeTransaction = {
        objectStore(name) {
          if (!stores.has(name)) stores.set(name, new Map());
          const records = stores.get(name);
          return {
            openCursor() {
              const cursorRequest = {};
              const rows = [...records.entries()];
              let index = 0;
              const continueCursor = () => queueMicrotask(() => {
                if (index >= rows.length) {
                  cursorRequest.result = null;
                  cursorRequest.onsuccess?.();
                  request.onsuccess?.();
                  return;
                }
                const [id, value] = rows[index];
                cursorRequest.result = {
                  value,
                  update(record) {
                    records.set(id, record);
                  },
                  continue() {
                    index += 1;
                    continueCursor();
                  },
                };
                cursorRequest.onsuccess?.();
              });
              continueCursor();
              return cursorRequest;
            },
          };
        },
      };
      request.transaction = upgradeTransaction;
      request.onupgradeneeded?.({ target: { result: database }, oldVersion: 2 });
    });
    return request;
  },
};

function createRequest(operation) {
  const request = {};
  queueMicrotask(() => {
    request.result = operation();
    request.onsuccess?.();
  });
  return request;
}

test('deletes archived metrics and their entries but refuses active metrics', async () => {
  stores.get('entries').set('legacy-load', {
    id: 'legacy-load',
    metricId: 'legacy-metric',
    loadKg: 72.5,
    sets: [{ loadKg: 72.5, reps: 8 }],
  });
  const { deleteMetric, STORE_NAMES } = await import('./db.js');
  const { listEntries } = await import('./db.js');
  const [migratedEntry] = await listEntries();
  assert.equal(migratedEntry.loadValue, 72.5);
  assert.equal(Object.hasOwn(migratedEntry, 'loadKg'), false);
  assert.deepEqual(migratedEntry.sets, [{ loadValue: 72.5, reps: 8 }]);
  const metricStore = stores.get(STORE_NAMES.metrics);
  const entryStore = stores.get(STORE_NAMES.entries);

  metricStore.set('active', { id: 'active', isArchived: false });
  entryStore.set('active-entry', { id: 'active-entry', metricId: 'active' });

  await assert.rejects(deleteMetric('active'), /Only archived metrics can be deleted/);
  assert.equal(metricStore.has('active'), true);
  assert.equal(entryStore.has('active-entry'), true);

  metricStore.set('archived', { id: 'archived', isArchived: true });
  entryStore.set('archived-entry', { id: 'archived-entry', metricId: 'archived' });
  entryStore.set('unrelated-entry', { id: 'unrelated-entry', metricId: 'other' });

  await deleteMetric('archived');
  assert.equal(metricStore.has('archived'), false);
  assert.equal(entryStore.has('archived-entry'), false);
  assert.equal(entryStore.has('unrelated-entry'), true);
});

test('seeds the bundled dummy recipes only when the recipe store is empty', async () => {
  stores.get('recipes').clear();
  const { seedBaseRecipes, listRecipes } = await import('./db.js');
  const { DUMMY_RECIPES } = await import('./dummy-recipes.js');

  assert.equal(await seedBaseRecipes(), true);
  const recipes = await listRecipes();
  assert.equal(recipes.length, DUMMY_RECIPES.length);
  for (const dummy of DUMMY_RECIPES) {
    assert.ok(recipes.some((recipe) => recipe.name === dummy.name));
  }
  assert.equal(await seedBaseRecipes(), false);
});

test('deletes a recipe by ID', async () => {
  const { saveRecipe, deleteRecipe, listRecipes } = await import('./db.js');
  const recipe = await saveRecipe({
    name: 'Delete me',
    yield: { amount: 2, unit: 'servings' },
  });
  await deleteRecipe(recipe.id);
  assert.equal((await listRecipes()).some((item) => item.id === recipe.id), false);
});

test('saves grouped workout entries and includes plans and sessions in CSV backups', async () => {
  for (const records of stores.values()) records.clear();
  const [
    { createMetric, exportDataAsCsv, importCsvText, listEntries },
    { listWorkoutPlans, listWorkoutSessions, saveWorkoutPlan, saveWorkoutSession },
  ] = await Promise.all([
    import('./db.js'),
    import('./workout-data.js'),
  ]);
  const bench = await createMetric({ name: 'workout-test-bench', metricKind: 'strength_session' });
  const row = await createMetric({ name: 'workout-test-weight', metricKind: 'quantitative' });
  const plan = await saveWorkoutPlan({
    name: 'Workout test plan',
    exercises: [{ metricId: bench.id, targetSets: 3, targetReps: 8 }],
    outcomeMetrics: [{ metricId: row.id, direction: 'decrease' }],
  });

  const session = await saveWorkoutSession(plan, {
    recordedAt: '2026-10-11T10:00:00.000Z',
    startedAt: '2026-10-11T10:01:00.000Z',
    completedAt: '2026-10-11T10:22:00.000Z',
    exercises: [{
      metricId: bench.id,
      metricName: bench.name,
      sets: [{ loadValue: 50, reps: 8 }, { loadValue: 52.5, reps: 7 }],
    }],
  });

  const entries = await listEntries();
  const exerciseEntry = entries.find((entry) => entry.workoutSessionId === session.id);
  assert.ok(exerciseEntry);
  assert.equal(exerciseEntry.metricId, bench.id);
  assert.equal(exerciseEntry.sets.length, 2);
  assert.deepEqual(exerciseEntry.sets, [{ loadValue: 50, reps: 8 }, { loadValue: 52.5, reps: 7 }]);
  assert.equal(session.durationSeconds, 21 * 60);
  assert.equal(session.exercises[0].skippedSets, 1);
  await assert.rejects(
    saveWorkoutSession(plan, {
      recordedAt: '2026-10-11T10:00:00.000Z',
      startedAt: '2026-10-11T10:30:00.000Z',
      completedAt: '2026-10-11T10:20:00.000Z',
      exercises: [{
        metricId: bench.id,
        metricName: bench.name,
        sets: [{ loadValue: 50, reps: 8 }],
      }],
    }),
    /Workout start and finish times must be valid and in order/
  );
  const csv = await exportDataAsCsv();
  assert.match(csv, /workout_plan/);
  assert.match(csv, /workout_session/);
  assert.match(csv, /WorkoutSessionId/);
  assert.match(csv, /LoadValue/);
  assert.match(csv, /durationSeconds/);
  assert.match(csv, /skippedSets/);
  assert.doesNotMatch(csv.split('\n')[0], /LoadKg/);
  const imported = await importCsvText(csv);
  assert.equal(imported.workoutPlans, 0);
  assert.equal(imported.workoutSessions, 0);

  const legacyCsv = [
    'RowType,Date,Metric,Kind,Unit,Value,LoadKg,Sets,RecordId,MetricId',
    'metric,,legacy-csv-strength,strength_session,lb,,,,legacy-csv-metric,',
    'entry,2026-10-12T10:00:00.000Z,legacy-csv-strength,strength_session,lb,50,50,"[{""loadKg"":50,""reps"":8}]",legacy-csv-entry,legacy-csv-metric',
  ].join('\n');
  const legacyImport = await importCsvText(legacyCsv);
  assert.equal(legacyImport.entries, 1);
  const legacyEntry = (await listEntries()).find((entry) => entry.id !== exerciseEntry.id);
  assert.deepEqual(legacyEntry.sets, [{ loadValue: 50, reps: 8 }]);
  assert.equal(legacyEntry.loadValue, 50);

  for (const records of stores.values()) records.clear();
  const restored = await importCsvText(csv);
  assert.equal(restored.metrics, 2);
  assert.equal(restored.entries, 1);
  assert.equal(restored.workoutPlans, 1);
  assert.equal(restored.workoutSessions, 1);
  const [restoredPlan] = await listWorkoutPlans();
  const [restoredSession] = await listWorkoutSessions();
  const [restoredEntry] = await listEntries();
  assert.equal(restoredPlan.exercises[0].metricId, restoredEntry.metricId);
  assert.equal(restoredSession.exercises[0].entryId, restoredEntry.id);
  assert.equal(restoredEntry.workoutSessionId, restoredSession.id);
  assert.deepEqual(restoredEntry.sets, [{ loadValue: 50, reps: 8 }, { loadValue: 52.5, reps: 7 }]);
  const confirmedSession = await saveWorkoutSession(plan, {
    recordedAt: '2026-10-11T10:00:00.000Z',
    durationSeconds: 30 * 60,
    exercises: [{
      metricId: bench.id,
      metricName: bench.name,
      sets: [{ loadValue: 50, reps: 8 }],
    }],
  });
  assert.equal(confirmedSession.durationSeconds, 30 * 60);
  assert.equal(confirmedSession.startedAt, undefined);
  const unrecordedSession = await saveWorkoutSession(plan, {
    recordedAt: '2026-10-11T10:00:00.000Z',
    exercises: [{
      metricId: bench.id,
      metricName: bench.name,
      sets: [{ loadValue: 50, reps: 8 }],
    }],
  });
  assert.equal(unrecordedSession.durationSeconds, undefined);
  await assert.rejects(
    saveWorkoutSession(plan, {
      recordedAt: '2026-10-11T10:00:00.000Z',
      durationSeconds: -1,
      exercises: [{
        metricId: bench.id,
        metricName: bench.name,
        sets: [{ loadValue: 50, reps: 8 }],
      }],
    }),
    /Workout duration must be a non-negative number of seconds/
  );
});

test('saves duration sets with optional added load and exports their metric measure', async () => {
  for (const records of stores.values()) records.clear();
  const [
    { createMetric, exportDataAsCsv, listEntries },
    { saveWorkoutPlan, saveWorkoutSession },
  ] = await Promise.all([
    import('./db.js'),
    import('./workout-data.js'),
  ]);
  const plank = await createMetric({
    name: 'workout-test-plank',
    metricKind: 'strength_session',
    strengthMeasure: 'duration',
    unitName: 'lb',
  });
  const plan = await saveWorkoutPlan({
    name: 'Timed core',
    exercises: [{
      metricId: plank.id,
      targetSets: 3,
      strengthMeasure: 'duration',
      targetDurationSeconds: 30,
    }],
  });
  await saveWorkoutSession(plan, {
    recordedAt: '2026-10-12T10:00:00.000Z',
    exercises: [{
      metricId: plank.id,
      metricName: plank.name,
      sets: [{ durationSeconds: 30 }, { durationSeconds: 25, loadValue: 5 }],
    }],
  });
  const [entry] = await listEntries();
  assert.deepEqual(entry.sets, [{ durationSeconds: 30 }, { loadValue: 5, durationSeconds: 25 }]);
  assert.equal(entry.value, 30);
  const csv = await exportDataAsCsv();
  assert.match(csv, /StrengthMeasure/);
  assert.match(csv, /duration/);
});

test('imports workout metrics and their plan together while reusing selected metrics', async () => {
  for (const records of stores.values()) records.clear();
  const { createMetric, exportDataAsCsv, importCsvText, listMetrics } = await import('./db.js');
  const { listWorkoutPlans, saveWorkoutPlanImport } = await import('./workout-data.js');
  const bench = await createMetric({
    name: 'barbell bench press',
    metricKind: 'strength_session',
    strengthMeasure: 'reps',
  });
  const result = await saveWorkoutPlanImport({
    plan: {
      name: 'Imported upper',
      exercises: [
        { metricKey: 'bench', targetSets: 3, strengthMeasure: 'reps', targetReps: 8 },
        { metricKey: 'plank', targetSets: 2, strengthMeasure: 'duration', targetDurationSeconds: 30 },
      ],
      outcomeMetrics: [{ metricKey: 'weight', direction: 'decrease' }],
    },
    metricDecisions: [
      {
        key: 'bench',
        metricId: bench.id,
        definition: { name: 'Barbell bench press', role: 'exercise', metricKind: 'strength_session', strengthMeasure: 'reps' },
      },
      {
        key: 'plank',
        definition: {
          name: 'Plank',
          role: 'exercise',
          metricKind: 'strength_session',
          strengthMeasure: 'duration',
          aliases: ['front plank'],
        },
      },
      {
        key: 'weight',
        definition: {
          name: 'body weight',
          role: 'outcome',
          metricKind: 'quantitative',
          unitType: 'float',
        },
      },
    ],
  });

  assert.equal(result.createdMetrics.length, 2);
  assert.deepEqual(result.createdMetrics[0].aliases, ['front plank']);
  const [savedPlan] = await listWorkoutPlans();
  assert.equal(savedPlan.exercises[0].metricId, bench.id);
  assert.equal(savedPlan.exercises[1].metricId, result.createdMetrics[0].id);
  assert.equal(savedPlan.outcomeMetrics[0].metricId, result.createdMetrics[1].id);
  assert.equal((await listMetrics()).length, 3);

  const csv = await exportDataAsCsv();
  for (const records of stores.values()) records.clear();
  await importCsvText(csv);
  const restoredMetrics = await listMetrics();
  assert.deepEqual(restoredMetrics.find((metric) => metric.name === 'plank').aliases, ['front plank']);
});

test('stores nutrition as managed metrics and includes it in CSV backup round-trips', async () => {
  for (const records of stores.values()) records.clear();
  const { exportDataAsCsv, importCsvText, listEntries, listMetrics, listNutritionDays, saveNutritionDay } = await import('./db.js');
  await saveNutritionDay({
    date: '2026-11-08',
    values: { calories: 2140, protein: 142, carbs: 230, fat: 72, saturated_fat: 19, fiber: 28, vegetables: 400 },
  });
  await saveNutritionDay({
    date: '2026-11-08',
    values: { calories: 2100, protein: 140, carbs: 225, fat: 70, saturated_fat: 18, fiber: 27, vegetables: 380 },
  });
  assert.equal((await listNutritionDays()).length, 1);
  assert.equal((await listNutritionDays())[0].values.calories, 2100);
  assert.equal((await listEntries()).filter((entry) => entry.recordedAt.startsWith('2026-11-08')).length, 7);
  assert.equal((await listMetrics()).filter((metric) => metric.nutritionId).length, 7);

  const csv = await exportDataAsCsv();
  assert.match(csv, /NutritionId/);
  assert.doesNotMatch(csv, /nutrition_day/);
  for (const records of stores.values()) records.clear();
  const imported = await importCsvText(csv);
  assert.equal(imported.metrics, 7);
  assert.equal(imported.entries, 7);
  const [day] = await listNutritionDays();
  assert.equal(day.date, '2026-11-08');
  assert.equal(day.values.protein, 140);
  assert.equal(day.values.vegetables, 380);
});

test('reserves nutrition metric names and protects catalog metrics from editing or deletion', async () => {
  for (const records of stores.values()) records.clear();
  const { createMetric, deleteMetric, listNutritionMetrics, updateMetric } = await import('./db.js');
  await assert.rejects(createMetric({ name: '  Protein_G ' }), /reserved for a nutrition metric/);
  const [protein] = await listNutritionMetrics().then((metrics) => [metrics.find((metric) => metric.nutritionId === 'protein')]);
  await assert.rejects(updateMetric(protein.id, { name: 'protein intake' }), /managed in the Nutrition view/);
  await assert.rejects(deleteMetric(protein.id), /cannot be deleted/);
});

test('migrates existing bundled nutrition days to managed metric entries', async () => {
  for (const records of stores.values()) records.clear();
  const { listNutritionDays, migrateLegacyNutritionDays, STORE_NAMES } = await import('./db.js');
  stores.get(STORE_NAMES.nutritionDays).set('nutrition-2026-11-08', {
    id: 'nutrition-2026-11-08',
    date: '2026-11-08',
    values: { calories: 2000, protein: 120, carbs: 210, fat: 65, saturated_fat: 16, fiber: 25 },
  });
  assert.equal(await migrateLegacyNutritionDays(), 1);
  assert.equal(stores.get(STORE_NAMES.nutritionDays).size, 0);
  const [day] = await listNutritionDays();
  assert.equal(day.values.calories, 2000);
});

test('imports and re-imports a full month of daily nutrition values', async () => {
  for (const records of stores.values()) records.clear();
  const { listEntries, listNutritionDays, saveNutritionDay } = await import('./db.js');
  const days = Array.from({ length: 30 }, (_, index) => {
    const date = new Date(Date.UTC(2026, 9, index + 1)).toISOString().slice(0, 10);
    return {
      date,
      values: {
        calories: 1900 + index,
        protein: 120 + index,
        carbs: 200 + index,
        fat: 60 + index,
        saturated_fat: 15 + index,
        fiber: 25 + index,
      },
    };
  });

  for (const day of days) await saveNutritionDay(day);
  assert.equal((await listNutritionDays()).length, 30);
  assert.equal((await listEntries()).length, 180);

  await saveNutritionDay({
    ...days[14],
    values: { ...days[14].values, calories: 2500 },
  });
  assert.equal((await listNutritionDays()).length, 30);
  assert.equal((await listEntries()).length, 180);
  const updatedDay = (await listNutritionDays()).find((day) => day.date === days[14].date);
  assert.equal(updatedDay.values.calories, 2500);
});

test('stores dated nutrition target revisions and includes them in CSV backup round-trips', async () => {
  for (const records of stores.values()) records.clear();
  const { exportDataAsCsv, importCsvText, listNutritionTargets, saveNutritionTarget } = await import('./db.js');
  await saveNutritionTarget({
    nutrientId: 'protein',
    type: 'minimum',
    value: 120,
    effectiveFrom: '2026-11-01',
    note: 'Training block',
  });
  await saveNutritionTarget({
    nutrientId: 'protein',
    type: 'minimum',
    value: 140,
    effectiveFrom: '2026-11-08',
    note: 'Updated goal',
  });
  await saveNutritionTarget({
    nutrientId: 'calories',
    type: 'range',
    minValue: 2000,
    maxValue: 2300,
    effectiveFrom: '2026-11-08',
  });
  assert.equal((await listNutritionTargets()).length, 3);

  const csv = await exportDataAsCsv();
  assert.match(csv, /nutrition_target/);
  for (const records of stores.values()) records.clear();
  const imported = await importCsvText(csv);
  assert.equal(imported.nutritionTargets, 3);
  const restored = await listNutritionTargets();
  assert.equal(restored.length, 3);
  assert.equal(restored.find((target) => target.id === 'protein-2026-11-08').value, 140);
  assert.equal(restored.find((target) => target.nutrientId === 'calories').maxValue, 2300);
});

test('includes books in CSV backup round-trips', async () => {
  const { exportDataAsCsv, importCsvText, listBooks, saveBook } = await import('./db.js');
  await saveBook({
    title: 'Dune',
    author: 'Frank Herbert',
    status: 'read',
    genres: ['Science Fiction', 'Classic'],
    rating: 5,
    comment: 'A favorite',
    link: 'https://example.com/dune',
  });

  const csv = await exportDataAsCsv();
  assert.match(csv, /RowType/);
  assert.match(csv, /book/);
  stores.get('books').clear();
  const imported = await importCsvText(csv);
  assert.equal(imported.books, 1);
  const restored = await listBooks();
  assert.equal(restored.length, 1);
  assert.equal(restored[0].title, 'Dune');
  assert.deepEqual(restored[0].genres, ['Science Fiction', 'Classic']);
  assert.equal(restored[0].rating, 5);
});

test('includes recipes in CSV backup round-trips', async () => {
  for (const records of stores.values()) records.clear();
  const { exportDataAsCsv, importCsvText, listRecipes, saveRecipe } = await import('./db.js');
  await saveRecipe({
    name: 'Backup test recipe',
    description: 'Recipe roundtrip',
    tags: ['test'],
    yield: { amount: 2, unit: 'servings' },
    sections: [{ name: '', ingredients: [{ item: 'Flour', quantity: 200, unit: 'g' }] }],
    steps: [{ text: 'Mix everything.' }],
  });

  const csv = await exportDataAsCsv();
  assert.match(csv, /recipe/);
  assert.match(csv, /RecipeData/);
  assert.match(csv, /Backup test recipe/);

  const duplicate = await importCsvText(csv);
  assert.equal(duplicate.recipes, 0);

  for (const records of stores.values()) records.clear();
  const imported = await importCsvText(csv);
  assert.equal(imported.recipes, 1);
  const restored = await listRecipes();
  assert.equal(restored.length, 1);
  assert.equal(restored[0].name, 'Backup test recipe');
  assert.equal(restored[0].yield.amount, 2);
  assert.equal(restored[0].sections[0].ingredients[0].item, 'Flour');
  assert.equal(restored[0].sections[0].ingredients[0].quantity, 200);
  assert.equal(restored[0].steps[0].text, 'Mix everything.');
  assert.deepEqual(restored[0].tags, ['test']);
});

test('imports a new recipe even when a differently named recipe exists', async () => {
  for (const records of stores.values()) records.clear();
  const { exportDataAsCsv, importCsvText, listRecipes, saveRecipe } = await import('./db.js');
  await saveRecipe({ name: 'CSV recipe', yield: { amount: 1, unit: 'servings' } });
  const csv = await exportDataAsCsv();

  for (const records of stores.values()) records.clear();
  await saveRecipe({ name: 'Different recipe', yield: { amount: 1, unit: 'servings' } });
  const imported = await importCsvText(csv);
  assert.equal(imported.recipes, 1);
  const names = (await listRecipes()).map((recipe) => recipe.name).sort();
  assert.deepEqual(names, ['CSV recipe', 'Different recipe']);

  const duplicate = await importCsvText(csv);
  assert.equal(duplicate.recipes, 0, 're-import must skip only the matching recipe');
  assert.equal((await listRecipes()).length, 2);
});

test('refuses to delete a recipe without an ID', async () => {
  const { deleteRecipe } = await import('./db.js');
  await assert.rejects(deleteRecipe(), /recipe ID is required/i);
  await assert.rejects(deleteRecipe(''), /recipe ID is required/i);
});

test('lists recipes newest first by updated or created date', async () => {
  stores.get('recipes').clear();
  const { listRecipes } = await import('./db.js');
  stores.get('recipes').set('old', {
    id: 'old', name: 'Old', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-02T00:00:00.000Z',
  });
  stores.get('recipes').set('new', {
    id: 'new', name: 'New', createdAt: '2026-01-03T00:00:00.000Z', updatedAt: '2026-01-04T00:00:00.000Z',
  });
  stores.get('recipes').set('mid', {
    id: 'mid', name: 'Mid', createdAt: '2026-01-05T00:00:00.000Z',
  });
  const names = (await listRecipes()).map((recipe) => recipe.name);
  assert.deepEqual(names, ['Mid', 'New', 'Old']);
});
