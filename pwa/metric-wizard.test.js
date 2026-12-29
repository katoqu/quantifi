import assert from 'node:assert/strict';
import test from 'node:test';

import {
  WIZARD_STEPS,
  answersToFields,
  answerStep,
  createWizardState,
  currentStep,
  detailsInfo,
  goBack,
  isComplete,
  setCategory,
  stepOptions,
  submitDetails,
  summarize,
  updateDetails,
  wizardPath,
} from './metric-wizard.js';

function answerPath(state, ...optionIds) {
  return optionIds.reduce((current, optionId) => answerStep(current, optionId), state);
}

/** Answers kind/measure/load/headline; returns state at the details step. */
function strengthDetails(state) {
  return answerPath(state, 'strength', 'reps', 'required', 'load');
}

test('wizard starts at the kind step with empty details', () => {
  const state = createWizardState();
  assert.equal(state.stepId, 'kind');
  assert.deepEqual(state.answers, {});
  assert.deepEqual(state.details, { name: '', unit: '', description: '' });
  assert.equal(state.categoryId, '');
  assert.equal(isComplete(state), false);
});

test('kind step offers strength and three basic paths', () => {
  const options = stepOptions(createWizardState());
  assert.deepEqual(options.map((option) => option.id), ['strength', 'score', 'measurable', 'count']);
});

test('strength path walks measure, load, headline, then details', () => {
  let state = answerStep(createWizardState(), 'strength');
  assert.equal(state.stepId, 'measure');
  state = answerStep(state, 'reps');
  assert.equal(state.stepId, 'load');
  state = answerStep(state, 'required');
  assert.equal(state.stepId, 'headline');
  assert.equal(isComplete(state), false);
  state = answerStep(state, 'load');
  assert.equal(state.stepId, 'details');
  assert.equal(isComplete(state), false);
});

test('basic paths go straight from kind to details', () => {
  for (const kind of ['score', 'measurable', 'count']) {
    const state = answerStep(createWizardState(), kind);
    assert.equal(state.stepId, 'details', `kind ${kind} leads to details`);
  }
});

test('wizardPath reflects the chosen path', () => {
  assert.deepEqual(wizardPath(createWizardState()), ['kind']);
  assert.deepEqual(
    wizardPath(answerStep(createWizardState(), 'strength')),
    ['kind', 'measure', 'load', 'headline', 'details', 'review']
  );
  assert.deepEqual(wizardPath(answerStep(createWizardState(), 'score')), ['kind', 'details', 'review']);
});

test('submitDetails requires a name and advances to review', () => {
  const state = answerStep(createWizardState(), 'score');
  assert.deepEqual(submitDetails(state, { name: '   ' }), state);
  assert.deepEqual(submitDetails(state, {}), state);

  const next = submitDetails(state, { name: '  Mood  ', unit: '', description: ' Daily mood ' });
  assert.equal(next.stepId, 'review');
  assert.equal(isComplete(next), true);
  assert.deepEqual(next.details, { name: 'Mood', unit: '', description: 'Daily mood' });
});

test('updateDetails merges live input without advancing', () => {
  let state = answerStep(createWizardState(), 'measurable');
  state = updateDetails(state, { name: 'Body' });
  state = updateDetails(state, { unit: 'kg' });
  assert.equal(state.stepId, 'details');
  assert.deepEqual(state.details, { name: 'Body', unit: 'kg', description: '' });
});

test('answerStep is a no-op on input and review steps', () => {
  let state = answerStep(createWizardState(), 'score');
  assert.deepEqual(answerStep(state, 'reps'), state);
  state = submitDetails(state, { name: 'Mood' });
  assert.deepEqual(answerStep(state, 'reps'), state);
});

test('strength answers map to full metric fields including name, unit, category', () => {
  let state = strengthDetails(createWizardState());
  state = submitDetails(state, { name: 'Bench press', unit: 'kg', description: 'Chest exercise' });
  state = setCategory(state, 'cat-1');
  assert.deepEqual(answersToFields(state), {
    metricKind: 'strength_session',
    strengthMeasure: 'reps',
    loadRole: 'required',
    strengthPrimary: 'load',
    name: 'Bench press',
    description: 'Chest exercise',
    unitName: 'kg',
    categoryId: 'cat-1',
  });
});

test('strength unit defaults to kg when none chosen', () => {
  let state = strengthDetails(createWizardState());
  state = submitDetails(state, { name: 'Bench press', unit: '' });
  assert.equal(answersToFields(state).unitName, 'kg');
});

test('score path maps to score kind with integer_range and no unit', () => {
  const state = submitDetails(answerStep(createWizardState(), 'score'), { name: 'Mood' });
  assert.deepEqual(answersToFields(state), {
    metricKind: 'score',
    unitType: 'integer_range',
    name: 'Mood',
  });
});

test('measurable path maps to quantitative float with unit', () => {
  const state = submitDetails(answerStep(createWizardState(), 'measurable'), { name: 'Body weight', unit: 'kg' });
  assert.deepEqual(answersToFields(state), {
    metricKind: 'quantitative',
    unitType: 'float',
    name: 'Body weight',
    unitName: 'kg',
  });
});

test('count path maps to count integer with null unit when empty', () => {
  const state = submitDetails(answerStep(createWizardState(), 'count'), { name: 'Steps', unit: '' });
  assert.deepEqual(answersToFields(state), {
    metricKind: 'count',
    unitType: 'integer',
    name: 'Steps',
    unitName: null,
  });
});

test('headline options adapt to measure and load role', () => {
  const repsNoLoad = answerPath(createWizardState(), 'strength', 'reps', 'none');
  assert.deepEqual(stepOptions(repsNoLoad).map((option) => option.id), ['reps']);

  const repsWithLoad = answerPath(createWizardState(), 'strength', 'reps', 'required');
  assert.deepEqual(stepOptions(repsWithLoad).map((option) => option.id), ['reps', 'load']);

  const durationNoLoad = answerPath(createWizardState(), 'strength', 'duration', 'none');
  assert.deepEqual(stepOptions(durationNoLoad).map((option) => option.id), ['duration']);

  const durationWithLoad = answerPath(createWizardState(), 'strength', 'duration', 'optional');
  assert.deepEqual(stepOptions(durationWithLoad).map((option) => option.id), ['duration', 'load']);
});

test('goBack on a basic path returns through details to kind', () => {
  let state = answerStep(createWizardState(), 'score');
  state = submitDetails(state, { name: 'Mood' });
  assert.equal(state.stepId, 'review');

  state = goBack(state);
  assert.equal(state.stepId, 'details');
  assert.equal(state.details.name, 'Mood', 'details are preserved');

  state = goBack(state);
  assert.equal(state.stepId, 'kind');
  assert.deepEqual(state.answers, { kind: 'score' }, 'arrival answer is kept');

  assert.deepEqual(goBack(state), state, 'going back from the first step is a no-op');
});

test('goBack on the strength path returns through headline and load', () => {
  let state = strengthDetails(createWizardState());
  state = submitDetails(state, { name: 'Bench', unit: 'kg' });

  state = goBack(state);
  assert.equal(state.stepId, 'details');
  state = goBack(state);
  assert.equal(state.stepId, 'headline');
  assert.equal(state.answers.headline, 'load', 'arrival answer is kept');

  state = goBack(state);
  assert.equal(state.stepId, 'load');
  assert.equal(state.answers.headline, undefined, 'departure answer is cleared');
  assert.equal(state.answers.load, 'required', 'arrival answer is kept');
});

test('changing measure after going back clears later answers', () => {
  let state = strengthDetails(createWizardState());
  state = goBack(state);
  state = goBack(state);
  state = goBack(state);
  assert.equal(state.stepId, 'measure');
  assert.deepEqual(state.answers, { kind: 'strength', measure: 'reps' });

  state = answerStep(state, 'duration');
  assert.equal(state.stepId, 'load');
  assert.deepEqual(state.answers, { kind: 'strength', measure: 'duration' });
});

test('changing kind clears stale strength answers', () => {
  let state = strengthDetails(createWizardState());
  state = goBack(state);
  state = goBack(state);
  state = goBack(state);
  state = goBack(state);
  assert.equal(state.stepId, 'kind');

  state = answerStep(state, 'score');
  assert.equal(state.stepId, 'details');
  assert.deepEqual(state.answers, { kind: 'score' });
  assert.deepEqual(wizardPath(state), ['kind', 'details', 'review']);
});

test('summarize returns review rows in display order', () => {
  let state = strengthDetails(createWizardState());
  state = submitDetails(state, { name: 'Bench press', unit: 'kg', description: 'Chest' });
  assert.deepEqual(summarize(state), [
    { label: 'Name', value: 'Bench press' },
    { label: 'Type', value: 'A strength exercise' },
    { label: 'Measure', value: 'Repetitions' },
    { label: 'Weight', value: 'Yes, always' },
    { label: 'Home card shows', value: 'Weight' },
    { label: 'Unit', value: 'kg' },
    { label: 'Description', value: 'Chest' },
  ]);
});

test('summarize for a basic path omits strength rows', () => {
  const state = submitDetails(answerStep(createWizardState(), 'measurable'), { name: 'Body weight', unit: 'kg' });
  assert.deepEqual(summarize(state), [
    { label: 'Name', value: 'Body weight' },
    { label: 'Type', value: 'Something you measure' },
    { label: 'Unit', value: 'kg' },
  ]);
});

test('detailsInfo adapts to the path', () => {
  assert.equal(detailsInfo(answerStep(createWizardState(), 'strength')).unitMode, 'select');
  assert.equal(detailsInfo(answerStep(createWizardState(), 'score')).unitMode, 'none');
  assert.equal(detailsInfo(answerStep(createWizardState(), 'measurable')).unitMode, 'text');
  assert.equal(detailsInfo(answerStep(createWizardState(), 'count')).unitMode, 'text');
});

test('unknown option ids are ignored', () => {
  const state = createWizardState();
  assert.deepEqual(answerStep(state, 'nonexistent'), state);
});

test('every option step has a question and at least one option', () => {
  for (const step of WIZARD_STEPS) {
    if (step.input || step.review) continue;
    assert.ok(step.question, `step ${step.id} has a question`);
    if (!step.dynamic) {
      assert.ok(step.options.length > 0, `step ${step.id} has options`);
    }
  }
});

test('currentStep returns the active step definition', () => {
  const state = createWizardState();
  assert.equal(currentStep(state).id, 'kind');
  const next = answerStep(state, 'strength');
  assert.equal(currentStep(next).id, 'measure');
});

test('answersToFields is empty before any answer', () => {
  assert.deepEqual(answersToFields(createWizardState()), {});
});

test('answersToFields returns partial fields mid-wizard for skip pre-fill', () => {
  // Only kind answered
  let state = answerStep(createWizardState(), 'strength');
  assert.deepEqual(answersToFields(state), { metricKind: 'strength_session', unitName: 'kg' });

  // Kind + measure + load answered, headline still open
  state = answerPath(createWizardState(), 'strength', 'reps', 'required');
  assert.deepEqual(answersToFields(state), {
    metricKind: 'strength_session',
    unitName: 'kg',
    strengthMeasure: 'reps',
    loadRole: 'required',
  });

  // Basic path with live (not yet submitted) details input
  state = answerStep(createWizardState(), 'count');
  state = updateDetails(state, { name: 'Steps', unit: 'steps' });
  assert.deepEqual(answersToFields(state), {
    metricKind: 'count',
    unitType: 'integer',
    name: 'Steps',
    unitName: 'steps',
  });
});
