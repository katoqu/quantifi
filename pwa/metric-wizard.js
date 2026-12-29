import { headlineOptions as strengthHeadlineOptions } from './strength-metric.js';

/**
 * Pure logic for the new-metric wizard. No DOM access — fully unit-testable.
 *
 * Paths:
 * - strength: kind → measure → load → headline → details → review
 * - basic (score / measurable / count): kind → details → review
 *
 * State shape:
 * {
 *   stepId: string,
 *   answers: { [stepId]: optionId },  // option-card steps only
 *   details: { name, unit, description },
 *   categoryId: string,
 * }
 *
 * Semantics:
 * - answerStep records an option and advances via the option's `next`.
 *   Answers that no longer belong to the path (or come after the answered
 *   step) are cleared, so changing an earlier choice cannot leave stale
 *   dependent answers behind.
 * - goBack moves to the previous step of the current path. The departure
 *   step's option answer is cleared; the arrival step keeps its answer so
 *   the view can show it pre-selected. Details and category are preserved.
 */

export const WIZARD_STEPS = [
  {
    id: 'kind',
    question: 'What do you want to track?',
    options: [
      {
        id: 'strength',
        title: 'A strength exercise',
        description: 'Bench press, squats, planks, pull-ups — anything you do for sets.',
        next: 'measure',
        fields: { metricKind: 'strength_session' },
      },
      {
        id: 'score',
        title: 'A score or rating',
        description: 'Rate something on a scale, like your mood, energy, or pain level.',
        next: 'details',
        fields: { metricKind: 'score', unitType: 'integer_range' },
      },
      {
        id: 'measurable',
        title: 'Something you measure',
        description: 'A number that can have decimals, like body weight or temperature.',
        next: 'details',
        fields: { metricKind: 'quantitative', unitType: 'float' },
      },
      {
        id: 'count',
        title: 'A count of things',
        description: 'Whole numbers you tally up, like steps or glasses of water.',
        next: 'details',
        fields: { metricKind: 'count', unitType: 'integer' },
      },
    ],
  },
  {
    id: 'measure',
    question: 'How do you measure this exercise?',
    options: [
      {
        id: 'reps',
        title: 'Repetitions',
        description: 'You count how many times you perform the movement, e.g. 8 bench presses.',
        next: 'load',
        fields: { strengthMeasure: 'reps' },
      },
      {
        id: 'duration',
        title: 'Duration',
        description: 'You hold a position for time, e.g. a 60-second plank.',
        next: 'load',
        fields: { strengthMeasure: 'duration' },
      },
    ],
  },
  {
    id: 'load',
    question: 'Does the exercise use external weight?',
    options: [
      {
        id: 'none',
        title: 'No — just bodyweight',
        description: 'Pull-ups, push-ups, bodyweight squats.',
        next: 'headline',
        fields: { loadRole: 'none' },
      },
      {
        id: 'required',
        title: 'Yes, always',
        description: 'Bench press, barbell rows — the weight is part of the exercise.',
        next: 'headline',
        fields: { loadRole: 'required' },
      },
      {
        id: 'optional',
        title: 'Sometimes',
        description: 'Plank or pull-ups with an added plate, but also without.',
        next: 'headline',
        fields: { loadRole: 'optional' },
      },
    ],
  },
  {
    id: 'headline',
    question: 'What should the home card show as the main number?',
    dynamic: true,
  },
  { id: 'details', input: true },
  { id: 'review', review: true },
];

const HEADLINE_LABELS = {
  reps: { title: 'Repetitions', description: 'The most reps you did in a single set.' },
  load: { title: 'Weight', description: 'The heaviest weight you lifted.' },
  duration: { title: 'Duration', description: 'The longest you held the position.' },
};

const OPTION_STEP_IDS = ['kind', 'measure', 'load', 'headline'];

export function createWizardState() {
  return {
    stepId: 'kind',
    answers: {},
    details: { name: '', unit: '', description: '' },
    categoryId: '',
  };
}

export function getStep(stepId) {
  return WIZARD_STEPS.find((step) => step.id === stepId) || null;
}

export function currentStep(state) {
  return getStep(state.stepId);
}

/** The sequence of steps for the path the current answers imply. */
export function wizardPath(state) {
  const kind = state.answers.kind;
  if (!kind) return ['kind'];
  if (kind === 'strength') return ['kind', 'measure', 'load', 'headline', 'details', 'review'];
  return ['kind', 'details', 'review'];
}

/**
 * Options for a step. The headline step builds its options dynamically from
 * the earlier answers, reusing the same rules as the rest of the app.
 */
export function stepOptions(state, stepId = state.stepId) {
  const step = getStep(stepId);
  if (!step) return [];
  if (!step.dynamic) return step.options || [];
  if (stepId !== 'headline') return [];

  const fields = answersToFields(state);
  const kinds = strengthHeadlineOptions({
    strengthMeasure: fields.strengthMeasure,
    loadRole: fields.loadRole,
  });
  return kinds.map((kind) => ({
    id: kind,
    title: HEADLINE_LABELS[kind].title,
    description: HEADLINE_LABELS[kind].description,
    next: 'details',
  }));
}

function clearStaleAnswers(answers, keepStepId) {
  const path = wizardPath({ answers });
  const keepIndex = path.indexOf(keepStepId);
  const result = { ...answers };
  for (const id of OPTION_STEP_IDS) {
    if (id === keepStepId) continue;
    const index = path.indexOf(id);
    if (index === -1 || index > keepIndex) delete result[id];
  }
  return result;
}

/** Records an option answer and advances. No-op on input/review steps. */
export function answerStep(state, optionId) {
  const step = currentStep(state);
  if (!step || step.input || step.review) return state;
  const option = stepOptions(state).find((item) => item.id === optionId);
  if (!option) return state;
  const answers = clearStaleAnswers({ ...state.answers, [step.id]: optionId }, step.id);
  return { ...state, answers, stepId: option.next || state.stepId };
}

export function goBack(state) {
  const path = wizardPath(state);
  const index = path.indexOf(state.stepId);
  if (index <= 0) return state;
  const answers = { ...state.answers };
  if (OPTION_STEP_IDS.includes(state.stepId)) delete answers[state.stepId];
  return { ...state, answers, stepId: path[index - 1] };
}

/** Merges live text input into the details without advancing. */
export function updateDetails(state, partial) {
  return { ...state, details: { ...state.details, ...partial } };
}

/** Validates and stores the details, then advances to the review step. */
export function submitDetails(state, details) {
  if (state.stepId !== 'details') return state;
  const name = String(details.name || '').trim();
  if (!name) return state;
  return {
    ...state,
    details: {
      name,
      unit: String(details.unit || '').trim(),
      description: String(details.description || '').trim(),
    },
    stepId: 'review',
  };
}

export function setCategory(state, categoryId) {
  return { ...state, categoryId: categoryId || '' };
}

/** True once the wizard reached the review step (ready to save). */
export function isComplete(state) {
  return state.stepId === 'review';
}

/**
 * Maps the collected answers and details to metric field values for
 * createMetric. Dynamic steps (headline) store the field value directly as
 * the option id, so they never resolve options (which would recurse).
 */
export function answersToFields(state) {
  const fields = {};
  for (const step of WIZARD_STEPS) {
    if (step.input || step.review) continue;
    const answerId = state.answers[step.id];
    if (!answerId) continue;
    if (step.dynamic) {
      if (step.id === 'headline') fields.strengthPrimary = answerId;
      continue;
    }
    const option = (step.options || []).find((item) => item.id === answerId);
    if (option?.fields) Object.assign(fields, option.fields);
  }
  const details = state.details || {};
  if (details.name) fields.name = details.name;
  if (details.description) fields.description = details.description;
  const kind = state.answers.kind;
  if (kind === 'strength') fields.unitName = details.unit || 'kg';
  else if (kind === 'measurable' || kind === 'count') fields.unitName = details.unit || null;
  if (state.categoryId) fields.categoryId = state.categoryId;
  return fields;
}

/** Copy and input configuration for the details step, tailored per path. */
export function detailsInfo(state) {
  const kind = state.answers.kind;
  if (kind === 'strength') {
    return {
      question: 'Name your exercise',
      namePlaceholder: 'e.g. Bench press',
      unitMode: 'select',
      unitLabel: 'Weight unit',
      unitOptions: ['kg', 'lb'],
      descriptionPlaceholder: 'Optional — e.g. classic upper body push exercise',
    };
  }
  if (kind === 'score') {
    return {
      question: 'Name your score',
      namePlaceholder: 'e.g. Mood',
      unitMode: 'none',
      descriptionPlaceholder: 'Optional — e.g. rate your mood from 1 to 5',
    };
  }
  if (kind === 'measurable') {
    return {
      question: 'Name what you measure',
      namePlaceholder: 'e.g. Body weight',
      unitMode: 'text',
      unitLabel: 'Unit (optional)',
      unitPlaceholder: 'e.g. kg, °C',
      descriptionPlaceholder: 'Optional',
    };
  }
  if (kind === 'count') {
    return {
      question: 'Name what you count',
      namePlaceholder: 'e.g. Steps',
      unitMode: 'text',
      unitLabel: 'Unit (optional)',
      unitPlaceholder: 'e.g. steps, glasses',
      descriptionPlaceholder: 'Optional',
    };
  }
  return { question: 'Give it a name', namePlaceholder: '', unitMode: 'none', descriptionPlaceholder: 'Optional' };
}

/** Label/value rows for the review step, in display order. */
export function summarize(state) {
  const rows = [];
  const details = state.details || {};
  if (details.name) rows.push({ label: 'Name', value: details.name });
  const kindOption = (getStep('kind').options || []).find((option) => option.id === state.answers.kind);
  if (kindOption) rows.push({ label: 'Type', value: kindOption.title });
  if (state.answers.kind === 'strength') {
    const measureOption = (getStep('measure').options || []).find((option) => option.id === state.answers.measure);
    if (measureOption) rows.push({ label: 'Measure', value: measureOption.title });
    const loadOption = (getStep('load').options || []).find((option) => option.id === state.answers.load);
    if (loadOption) rows.push({ label: 'Weight', value: loadOption.title });
    if (state.answers.headline && HEADLINE_LABELS[state.answers.headline]) {
      rows.push({ label: 'Home card shows', value: HEADLINE_LABELS[state.answers.headline].title });
    }
  }
  if (details.unit) rows.push({ label: 'Unit', value: details.unit });
  if (details.description) rows.push({ label: 'Description', value: details.description });
  return rows;
}
