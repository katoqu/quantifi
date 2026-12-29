import { renderMetricPicker, setMetricPickerOpen } from './metric-picker.js';
import { mountStrengthSetEditor, resolveStrengthSetPrefill } from './strength-set-editor.js';
import { summarizeWorkoutBlock, validateWorkoutPlan } from './workout-model.js';
import { findWorkoutMetricMatches, parseWorkoutImportJson } from './workout-import.js';
import { renderBackButton, renderButton, renderIconButton } from './ui-buttons.js';
import { icon } from './icons.js';
import { renderActionCard } from './action-card.js';
import { resolveLoadRole } from './strength-metric.js';
import {
  acquireHoldWakeLock,
  getHoldTimerDisplay,
  hasHoldTimerCompleted,
  loadHoldTimerSettings,
  parseHoldTargetMs,
  playHoldCompletionBeep,
  primeHoldTimerAudio,
  releaseHoldWakeLock,
  vibrateHoldCompletion,
} from './hold-timer.js';

const CREATE_IMPORTED_METRIC = '__create_new__';

function buildWorkoutChatbotPrompt(categories, metrics) {
  const categoryNames = categories
    .map((category) => String(category.name || '').trim())
    .filter(Boolean);
  const categoryList = categoryNames.length
    ? categoryNames.join(', ')
    : '(none yet — feel free to suggest new ones)';

  const existingMetrics = metrics
    .filter((metric) => !metric.isArchived && !metric.nutritionId)
    .map((metric) => {
      const kind = metric.metricKind || 'quantitative';
      const detail = kind === 'strength_session'
        ? `${kind}, ${metric.strengthMeasure || 'reps'}${metric.unitName ? `, ${metric.unitName}` : ''}`
        : `${kind}${metric.unitName ? `, ${metric.unitName}` : ''}`;
      return `- ${metric.name} (${detail})`;
    });
  const metricList = existingMetrics.length
    ? existingMetrics.join('\n')
    : '(none yet)';

  return `Help me create a workout for Quantifi. First ask me about my goals, experience, available equipment, schedule, and any relevant limitations. Once you have enough information, create a practical workout and return only valid JSON using this exact structure:
{
  "format": "quantifi-workout",
  "version": 1,
  "plan": {
    "name": "Workout name",
    "exercises": [
      {
        "key": "exercise-1",
        "metric": {
          "name": "Exercise name",
          "description": "Brief description of the exercise and its purpose",
          "category": "Existing category name",
          "metricKind": "strength_session",
          "strengthMeasure": "reps",
          "unitName": "kg",
          "loadRole": "optional",
          "strengthPrimary": "load",
          "aliases": []
        },
        "targetSets": 3,
        "targetReps": 8
      }
    ],
    "outcomeMetrics": []
  }
}

My existing metric categories are: ${categoryList}

My existing metrics are:
${metricList}

For each exercise, use a unique stable key and a clear metric name. If one of my existing metrics above fits an exercise, reuse its exact name so it maps to the existing metric instead of creating a duplicate; otherwise use a new name. Always set metricKind to "strength_session" for exercise metrics. Include an optional description explaining the exercise. Suggest the best matching category for each metric from my existing categories listed above and confirm the suggestion with me before finalizing; only propose a new category name when none of my existing categories fit. Use strengthMeasure "reps" with a whole-number targetReps, or "duration" with a positive targetDurationSeconds instead; include exactly one of those target fields. Include targetSets as a positive whole number. Include optional targetTempo as four dash-separated whole numbers (for example "3-1-1-0"). Include unitName only when relevant — match the unit of an existing metric when reusing one. Optionally include loadRole as "none", "optional", or "required" to indicate whether load tracking is needed, and strengthPrimary as "reps", "load", or "duration" to set the primary headline metric. Do not include workout logs, personal data, IDs, or target loads.

If I request outcome metrics, include no more than two in outcomeMetrics, each shaped like {"key":"outcome-1","metric":{"name":"Metric name","description":"Optional description","category":"Existing category name","unitName":"unit","unitType":"float","aliases":[]},"direction":"increase"}. Use "increase" or "decrease" for direction. Otherwise leave outcomeMetrics empty.

Do not repeat the same exercise metric in a workout. Return JSON only, without Markdown fences or commentary.`;
}

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}[character]));

const dateInputValue = (date) => {
  const localDate = new Date(date);
  const offset = localDate.getTimezoneOffset() * 60_000;
  return new Date(localDate.getTime() - offset).toISOString().slice(0, 10);
};

const formatWorkoutDuration = (durationSeconds) => {
  const seconds = Math.max(0, Math.round(durationSeconds));
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const remainingSeconds = seconds % 60;
  const secondsLabel = remainingSeconds ? ` ${remainingSeconds} sec` : '';
  return hours
    ? `${hours} hr ${minutes % 60} min${secondsLabel}`
    : minutes
      ? `${minutes} min${secondsLabel}`
      : `${seconds} sec`;
};

export function mountWorkoutsView(root, {
  listMetrics,
  listCategories,
  listEntries,
  listWorkoutPlans,
  listWorkoutSessions,
  saveWorkoutPlan,
  saveWorkoutPlanImport,
  archiveWorkoutPlan,
  saveWorkoutSession,
  onDataChanged,
}) {
  let mode = 'plans';
  let metrics = [];
  let categories = [];
  let entries = [];
  let plans = [];
  let sessions = [];
  let showWorkoutImport = false;
  let pendingWorkoutImport = null;
  let workoutImportSelections = {};
  let workoutImportFileName = '';
  let workoutImportError = '';
  let workoutImportJson = '';
  let currentPromptText = '';
  let planSection = 'select';
  let editingPlanId = null;
  let isEditingPlan = false;
  let planName = '';
  let exerciseRows = [];
  let outcomeRows = [];
  let sessionPlan = null;
  let sessionSets = [];
  let completedExercises = [];
  let sessionRecordedAt = null;
  let activeExerciseIndex = 0;
  let editingExerciseIndex = null;
  let holdTimerStartedAt = null;
  let holdTimerElapsedMs = 0;
  let holdTimerInterval = null;
  let holdTimerExerciseIndex = null;
  let holdTimerTargetMs = 0;
  let holdTimerSignaled = false;
  let holdTimerOverlay = null;
  let holdTimerOverlayOpen = false;
  let reviewResult = null;
  let reviewRange = null;
  let reviewPlanId = null;
  let historyPlanId = null;

  const strengthMetrics = () => metrics.filter((metric) => metric.metricKind === 'strength_session');
  const outcomeMetrics = () => metrics.filter((metric) => metric.metricKind !== 'strength_session');
  const metricFor = (id) => metrics.find((metric) => metric.id === id);
  const getPickerParts = (container) => ({
    selectedContainer: container.querySelector('.selected-metric-indicator'),
    suggestionsContainer: container.querySelector('.search-dropdown-suggestions'),
    searchInput: container.querySelector('.search-field'),
    clearButton: container.querySelector('.search-dropdown-clear'),
    expandButton: container.querySelector('.search-dropdown-expand'),
  });

  function renderPicker(container, row, candidates, label) {
    if (!container) return;
    const parts = getPickerParts(container);
    const selectedMetric = candidates.find((metric) => metric.id === row.metricId);
    parts.searchInput.value = row.searchTerm || '';
    renderMetricPicker({
      ...parts,
      metrics: candidates,
      categories,
      selectedMetric,
      isOpen: Boolean(row.isOpen),
    });
    const labelElement = container.querySelector('.search-label > label');
    if (labelElement) labelElement.textContent = label;
  }

  function pickerMarkup(type, index, row, label) {
    const pickerId = `workout-${type}-metric-${index}`;
    return `
      <div class="metric-picker workout-metric-picker" data-picker-type="${type}" data-picker-index="${index}">
        <div class="search-label">
          <label for="${pickerId}-search">${escapeHtml(label)}</label>
          <div class="search-dropdown-control">
            <input type="search" id="${pickerId}-search" class="search-field" placeholder="Type a metric name..." autocomplete="off" aria-controls="${pickerId}-suggestions" aria-expanded="false" />
            <button class="search-dropdown-clear hidden" type="button" aria-label="Clear metric search">${icon('x', 16)}</button>
            <button class="search-dropdown-expand" type="button" aria-label="Show matching metrics" aria-expanded="false">
              <span aria-hidden="true">⌄</span>
            </button>
            <div id="${pickerId}-suggestions" class="search-dropdown-suggestions hidden" role="listbox" aria-label="${escapeHtml(label)}"></div>
          </div>
        </div>
        <div class="selected-metric-indicator" aria-live="polite"></div>
      </div>
    `;
  }

  function renderModes() {
    if (mode === 'session') {
      return renderBackButton('data-cancel-session');
    }
    if (mode !== 'plans') {
      return renderBackButton('data-back-to-workouts');
    }
    return '';
  }

  function getWorkoutImportReview() {
    if (!pendingWorkoutImport) {
      return {
        summary: '',
        warning: workoutImportError,
        invalid: Boolean(workoutImportError),
      };
    }

    const definitions = pendingWorkoutImport.metrics;
    const duplicateAssignments = [];
    for (const role of ['exercise', 'outcome']) {
      const selectedIds = new Set();
      for (const definition of definitions.filter((item) => item.role === role)) {
        const selectedId = workoutImportSelections[definition.key];
        if (selectedId === CREATE_IMPORTED_METRIC) continue;
        if (selectedIds.has(selectedId)) duplicateAssignments.push(definition.name);
        selectedIds.add(selectedId);
      }
    }
    const duplicateNewNames = new Set();
    const newNames = new Set();
    for (const definition of definitions) {
      if (workoutImportSelections[definition.key] !== CREATE_IMPORTED_METRIC) continue;
      const name = definition.name.toLowerCase();
      if (newNames.has(name)) duplicateNewNames.add(name);
      newNames.add(name);
    }
    const invalid = duplicateAssignments.length > 0 || duplicateNewNames.size > 0;
    let warning = '';
    if (duplicateAssignments.length) {
      warning = 'The same existing metric cannot be used for multiple exercises or outcomes of the same type.';
    } else if (duplicateNewNames.size) {
      warning = 'Choose an existing metric for one of the repeated names, or use distinct names for the new metrics.';
    } else if (plans.some((item) => item.name.trim().toLowerCase() === pendingWorkoutImport.plan.name.toLowerCase())) {
      warning = `A workout named "${pendingWorkoutImport.plan.name}" already exists. Import will create a separate workout and leave the existing one unchanged.`;
    }
    const createdCount = definitions.filter(
      (definition) => workoutImportSelections[definition.key] === CREATE_IMPORTED_METRIC
    ).length;
    return {
      summary: `${pendingWorkoutImport.plan.exercises.length} exercise${pendingWorkoutImport.plan.exercises.length === 1 ? '' : 's'} ready; ${createdCount} metric${createdCount === 1 ? '' : 's'} to create and ${definitions.length - createdCount} to reuse.`,
      warning,
      invalid,
    };
  }

  function renderWorkoutImportMetric(definition) {
    const selectedId = workoutImportSelections[definition.key] || CREATE_IMPORTED_METRIC;
    const matches = findWorkoutMetricMatches(definition, metrics);
    const options = matches.map((match) => {
      const details = [];
      details.push(match.exact ? 'name or alias match' : 'similar name');
      if (match.measureMismatch) details.push(`measure is ${match.metric.strengthMeasure || 'reps'}`);
      if (match.metricKindMismatch) details.push(`type is ${match.metric.metricKind || 'other'}`);
      if (match.unitMismatch) details.push(`unit is ${match.metric.unitName}, file uses ${definition.unitName}`);
      return `
        <option value="${escapeHtml(match.metric.id)}" ${selectedId === match.metric.id ? 'selected' : ''} ${match.compatible ? '' : 'disabled'}>
          Use existing: ${escapeHtml(match.metric.name)} (${escapeHtml(details.join('; '))})
        </option>
      `;
    }).join('');
    const measure = definition.role === 'exercise'
      ? ` · ${definition.strengthMeasure === 'duration' ? 'duration' : 'reps'}`
      : '';
    return `
      <label class="workout-import-metric">
        ${escapeHtml(definition.role === 'exercise' ? 'Exercise' : 'Outcome')}: ${escapeHtml(definition.name)}${escapeHtml(measure)}
        <select data-import-metric-key="${escapeHtml(definition.key)}">
          <option value="${CREATE_IMPORTED_METRIC}" ${selectedId === CREATE_IMPORTED_METRIC ? 'selected' : ''}>Create new metric: ${escapeHtml(definition.name)}</option>
          ${options}
        </select>
      </label>
    `;
  }

  function updatePromptText() {
    currentPromptText = buildWorkoutChatbotPrompt(categories, metrics);
    const textarea = root.querySelector('[data-workout-prompt]');
    if (textarea) textarea.value = currentPromptText;
  }

  function renderWorkoutImport() {
    const review = getWorkoutImportReview();
    const preview = pendingWorkoutImport ? `
      <div class="workout-import-preview" data-workout-import-preview>
        <h3>${escapeHtml(pendingWorkoutImport.plan.name)}</h3>
        <ol>
          ${pendingWorkoutImport.plan.exercises.map((exercise) => {
            const definition = pendingWorkoutImport.metrics.find((item) => item.key === exercise.metricKey);
            const target = exercise.strengthMeasure === 'duration'
              ? `${exercise.targetDurationSeconds} sec hold`
              : `${exercise.targetReps} reps`;
            return `<li>${escapeHtml(definition.name)} — ${exercise.targetSets} × ${target}</li>`;
          }).join('')}
        </ol>
        ${pendingWorkoutImport.plan.outcomeMetrics.length
          ? `<p>Outcome metrics: ${pendingWorkoutImport.plan.outcomeMetrics.map((outcome) => {
            const definition = pendingWorkoutImport.metrics.find((item) => item.key === outcome.metricKey);
            return `${escapeHtml(definition.name)} (${escapeHtml(outcome.direction)})`;
          }).join(', ')}</p>`
          : ''}
        <h3>Match or create metrics</h3>
        <p class="muted-text">Exact and similar names are suggestions. Review each choice; incompatible metric types or exercise measures cannot be reused.</p>
        <div class="stacked-form">${pendingWorkoutImport.metrics.map(renderWorkoutImportMetric).join('')}</div>
        <p data-workout-import-summary>${escapeHtml(review.summary)}</p>
        <p class="${review.invalid ? '' : 'muted-text'}" data-workout-import-warning role="${review.invalid ? 'alert' : 'status'}">${escapeHtml(review.warning)}</p>
        <div class="workout-exercise-actions">
          ${renderButton({ label: 'Import workout', variant: 'primary', attributes: { 'data-workout-import-confirm': true }, disabled: review.invalid })}
          ${renderButton({ label: 'Cancel', attributes: { 'data-workout-import-cancel': true } })}
        </div>
      </div>
    ` : '';
    return `
      <section id="workoutImportPanel" class="panel${showWorkoutImport ? '' : ' hidden'}" aria-label="Import workout">
        <h2 class="workflow-card-heading">Import Workout</h2>
        <p class="muted-text">Paste version 1 Quantifi workout JSON below or choose a JSON file. No metrics or workout are saved until you confirm the review.</p>
        <input type="file" data-workout-import-file accept=".json,application/json" hidden />
        <div class="workout-import-json-header">
          <label for="workoutImportJson">Workout JSON</label>
          ${renderButton({ label: 'AI prompt', attributes: { 'data-workout-prompt-open': true } })}
        </div>
        <textarea id="workoutImportJson" data-workout-import-json rows="10" placeholder="Paste workout JSON here..." aria-describedby="workoutImportJsonHelp">${escapeHtml(workoutImportJson)}</textarea>
        <p id="workoutImportJsonHelp" class="muted-text">Use the AI prompt for a template, then paste the chatbot's JSON response here.</p>
        ${workoutImportFileName ? `<p class="muted-text">File: ${escapeHtml(workoutImportFileName)}</p>` : ''}
        <p class="${workoutImportError ? '' : 'hidden'}" data-workout-import-error role="alert">${escapeHtml(workoutImportError)}</p>
        <div class="workout-exercise-actions">
          ${renderButton({ label: 'Review JSON', variant: 'primary', attributes: { 'data-workout-import-review': true } })}
          ${renderButton({ label: 'Choose JSON file', attributes: { 'data-workout-import-choose': true } })}
        </div>
        ${preview}
        <dialog class="workout-prompt-dialog" data-workout-prompt-dialog aria-labelledby="workoutPromptHeading">
          <div class="workout-prompt-dialog-content">
            <h2 id="workoutPromptHeading" class="workflow-card-heading">Prompt for your chatbot</h2>
            <p class="muted-text">Copy this prompt into a chatbot. It will ask about your needs, then produce version 1 Quantifi JSON for this importer.</p>
            <textarea data-workout-prompt readonly rows="18" aria-label="Chatbot prompt"></textarea>
            <div class="workout-exercise-actions">
              ${renderButton({ label: 'Copy prompt', variant: 'primary', attributes: { 'data-workout-prompt-copy': true } })}
              ${renderButton({ label: 'Close', attributes: { 'data-workout-prompt-close': true } })}
            </div>
            <p data-workout-prompt-status aria-live="polite"></p>
          </div>
        </dialog>
      </section>
    `;
  }

  function renderPlans() {
    if (showWorkoutImport) {
      return `
        ${renderBackButton('data-back-to-workouts')}
        ${renderWorkoutImport()}
      `;
    }

    const activePlans = plans.filter((plan) => !plan.isArchived);
    const planCards = activePlans.map((plan) => {
      const planIndex = activePlans.findIndex((item) => item.id === plan.id);
      const canStart = plan.exercises.every((exercise) => metricFor(exercise.metricId));
      const exerciseLabels = plan.exercises.map((exercise) => {
        const metric = metricFor(exercise.metricId);
        const strengthMeasure = exercise.strengthMeasure || metric?.strengthMeasure || 'reps';
        const target = strengthMeasure === 'duration'
          ? `${exercise.targetDurationSeconds ?? exercise.targetReps} sec hold`
          : `${exercise.targetReps} reps`;
        return `<li>${escapeHtml(metric?.name || 'Archived exercise')} — ${exercise.targetSets} × ${target}</li>`;
      }).join('');
      const outcomeLabels = (plan.outcomeMetrics || []).map((outcome) => {
        const metric = metricFor(outcome.metricId);
        const direction = outcome.direction === 'increase' ? 'increase' : 'decrease';
        return `<li>${escapeHtml(metric?.name || 'Archived metric')}: aim to ${direction}</li>`;
      }).join('');
      const actions = [
        `<button type="button" class="secondary compact-icon-button" data-plan-action="edit" data-plan-id="${escapeHtml(plan.id)}" aria-label="Edit ${escapeHtml(plan.name)}" title="Edit workout">${icon('pencil', 16)}</button>`,
        `<button type="button" class="secondary compact-icon-button" data-plan-action="archive" data-plan-id="${escapeHtml(plan.id)}" aria-label="Archive ${escapeHtml(plan.name)}" title="Archive workout">${icon('archive', 16)}</button>`,
        `<div class="workout-card-menu">
          <button type="button" class="card-pill" data-workout-menu-toggle data-plan-id="${escapeHtml(plan.id)}" aria-expanded="false" aria-label="Actions for ${escapeHtml(plan.name)}">${icon('dots', 16)}</button>
          <div class="workout-card-menu-list hidden" data-workout-menu data-plan-id="${escapeHtml(plan.id)}">
            <button type="button" data-workout-menu-action="copy-json">Copy JSON</button>
            <button type="button" data-workout-menu-action="review">Review</button>
            <button type="button" data-workout-menu-action="history">History</button>
            <button type="button" data-workout-menu-action="move-up" ${planIndex === 0 ? 'disabled' : ''}>Move up</button>
            <button type="button" data-workout-menu-action="move-down" ${planIndex === activePlans.length - 1 ? 'disabled' : ''}>Move down</button>
          </div>
        </div>`,
      ].join('');

      const content = [
        `<ol>${exerciseLabels}</ol>`,
        outcomeLabels ? `<p><strong>Outcomes to follow</strong></p><ul>${outcomeLabels}</ul>` : '',
      ].filter(Boolean).join('');

      return renderActionCard({
        titleIcon: 'play',
        title: plan.name,
        titleAction: {
          attributes: { 'data-plan-action': 'start', 'data-plan-id': plan.id },
          disabled: !canStart,
        },
        subtitle: `${plan.exercises.length} exercise${plan.exercises.length === 1 ? '' : 's'}`,
        actions,
        actionsPosition: 'inline',
        content,
        modifiers: ['workout-card'],
      });
    }).join('');
    if (planSection === 'create') {
      return `
        ${renderBackButton('data-back-to-workouts')}
        ${renderPlanEditor()}
      `;
    }
    return `
      <div class="panel home-create-panel workout-create-panel">
        <div class="home-create-toolbar">
          <div class="home-create-actions">
            <button type="button" class="selected-metric-chip home-create-chip" data-plan-section="create">Create Workout</button>
            <button type="button" class="selected-metric-chip home-create-chip" data-workout-import-toggle>Import Workout</button>
          </div>
        </div>
      </div>
      <div class="panel">
        <div id="workoutPlanList" class="list">
          ${planCards || '<p class="muted-text">No workouts yet. Create or import one to get started.</p>'}
        </div>
      </div>
    `;
  }

  function renderExerciseRows() {
    return exerciseRows.map((row, index) => {
      const strengthMeasure = row.strengthMeasure || metricFor(row.metricId)?.strengthMeasure || 'reps';
      const duration = strengthMeasure === 'duration';
      const target = duration ? row.targetDurationSeconds ?? 30 : row.targetReps;
      return `
        <article class="panel workout-exercise-card" data-exercise-row="${index}">
          <h3>Exercise ${index + 1}</h3>
          ${pickerMarkup('exercise', index, row, 'Strength metric')}
          <div class="strength-grid">
            <label>Target sets<input type="number" min="1" step="1" data-target-sets="${index}" value="${escapeHtml(row.targetSets)}" required /></label>
            <label>Target ${duration ? 'hold (seconds)' : 'reps'}<input type="number" min="${duration ? '0.01' : '1'}" step="${duration ? 'any' : '1'}" data-target-value="${index}" value="${escapeHtml(target)}" required /></label>
          </div>
          <label>Tempo (eccentric-pause-concentric-pause)<input type="text" data-target-tempo="${index}" value="${escapeHtml(row.targetTempo || '')}" placeholder="3-1-1-0" /></label>
          <div class="workout-exercise-actions">
            <button type="button" class="secondary" data-exercise-move="up" data-row-index="${index}" ${index === 0 ? 'disabled' : ''}>Move up</button>
            <button type="button" class="secondary" data-exercise-move="down" data-row-index="${index}" ${index === exerciseRows.length - 1 ? 'disabled' : ''}>Move down</button>
            <button type="button" class="secondary" data-remove-exercise="${index}">Remove</button>
          </div>
        </article>
      `;
    }).join('');
  }

  function renderOutcomeRows() {
    return outcomeRows.map((row, index) => `
      <article class="panel workout-exercise-card" data-outcome-row="${index}">
        ${pickerMarkup('outcome', index, row, 'Outcome metric')}
        <label>
          Desired direction
          <select data-outcome-direction="${index}">
            <option value="increase" ${row.direction === 'increase' ? 'selected' : ''}>Increase</option>
            <option value="decrease" ${row.direction === 'decrease' ? 'selected' : ''}>Decrease</option>
          </select>
        </label>
        <button type="button" class="secondary" data-remove-outcome="${index}">Remove metric</button>
      </article>
    `).join('');
  }

  function renderPlanEditor() {
    return `
      <div class="panel">
        <h2 class="workflow-card-heading">${editingPlanId ? 'Edit workout' : 'Create workout'}</h2>
        <form id="workoutPlanForm" class="stacked-form">
          <label>
            Workout name
            <input type="text" name="planName" value="${escapeHtml(planName)}" required />
          </label>
          <h3>Exercises in order</h3>
          <div id="workoutExerciseRows">${renderExerciseRows()}</div>
          <button type="button" class="secondary" data-add-exercise>Add exercise</button>
          <h3>Outcome metrics to review (optional)</h3>
          <div id="workoutOutcomeRows">${renderOutcomeRows()}</div>
          ${outcomeRows.length < 2 ? '<button type="button" class="secondary" data-add-outcome>Add outcome metric</button>' : ''}
          <div class="workout-exercise-actions">
            <button type="submit" class="primary">Save workout</button>
            <button type="button" class="secondary" data-cancel-plan>Cancel</button>
          </div>
        </form>
      </div>
    `;
  }

  function getSessionProgress() {
    const totalExercises = sessionPlan.exercises.length;
    const totalPlannedSets = sessionPlan.exercises.reduce(
      (total, exercise) => total + Number(exercise.targetSets),
      0
    );
    let recordedSets = 0;
    let skippedSets = 0;
    let accountedSets = 0;

    sessionPlan.exercises.forEach((exercise, index) => {
      const targetSets = Number(exercise.targetSets);
      const setCount = sessionSets[index]?.length || 0;
      const isCompleted = completedExercises[index];
      const isBeingEdited = editingExerciseIndex === index;
      recordedSets += setCount;
      if (isCompleted && !isBeingEdited) {
        skippedSets += Math.max(0, targetSets - setCount);
        accountedSets += targetSets;
      } else {
        accountedSets += Math.min(targetSets, setCount);
      }
    });

    return {
      totalExercises,
      completedExerciseCount: completedExercises.filter(Boolean).length,
      totalPlannedSets,
      recordedSets,
      skippedSets,
      accountedSets,
    };
  }

  function getHoldTimerElapsedMs() {
    return holdTimerElapsedMs
      + (holdTimerStartedAt === null ? 0 : Date.now() - holdTimerStartedAt);
  }

  function resolveHoldTimerTargetMs(exerciseIndex) {
    if (holdTimerExerciseIndex === exerciseIndex && holdTimerTargetMs > 0) return holdTimerTargetMs;
    const durationInput = root.querySelector(
      `[data-session-exercise="${exerciseIndex}"] .workout-reps`
    );
    const exercise = sessionPlan?.exercises[exerciseIndex];
    return parseHoldTargetMs(durationInput?.value, exercise?.targetDurationSeconds ?? 30);
  }

  function ensureHoldTimerOverlay() {
    if (holdTimerOverlay) return holdTimerOverlay;
    holdTimerOverlay = document.createElement('div');
    holdTimerOverlay.className = 'hold-timer-overlay hidden';
    holdTimerOverlay.setAttribute('role', 'dialog');
    holdTimerOverlay.setAttribute('aria-modal', 'true');
    holdTimerOverlay.setAttribute('aria-label', 'Hold timer');
    holdTimerOverlay.innerHTML = `
      <div class="hold-timer-overlay-content">
        <p class="hold-timer-overlay-exercise" data-hold-timer-overlay-exercise></p>
        <output class="hold-timer-overlay-readout" data-hold-timer-overlay-readout aria-live="off">00:00.0</output>
        <p class="hold-timer-overlay-phase" data-hold-timer-overlay-phase aria-live="polite"></p>
        <p class="hold-timer-overlay-sets" data-hold-timer-overlay-sets></p>
        <div class="hold-timer-overlay-actions">
          <button type="button" class="primary" data-hold-timer-overlay-toggle>Start</button>
          <button type="button" class="primary" data-hold-timer-overlay-add>Add set</button>
          <button type="button" class="secondary" data-hold-timer-overlay-reset>Reset</button>
          <button type="button" class="secondary" data-hold-timer-overlay-close>Close</button>
        </div>
      </div>
    `;
    holdTimerOverlay.addEventListener('click', (event) => {
      if (event.target.closest('[data-hold-timer-overlay-toggle]')) {
        toggleHoldTimer(holdTimerExerciseIndex);
        return;
      }
      if (event.target.closest('[data-hold-timer-overlay-add]')) {
        addSetFromHoldTimerOverlay();
        return;
      }
      if (event.target.closest('[data-hold-timer-overlay-reset]')) {
        resetHoldTimer();
        return;
      }
      if (event.target.closest('[data-hold-timer-overlay-close]')) {
        closeHoldTimerOverlay();
      }
    });
    holdTimerOverlay.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') closeHoldTimerOverlay();
    });
    document.body.append(holdTimerOverlay);
    return holdTimerOverlay;
  }

  function openHoldTimerOverlay(exerciseIndex) {
    if (!loadHoldTimerSettings().fullscreen) return;
    if (holdTimerExerciseIndex !== exerciseIndex) {
      resetHoldTimer();
      holdTimerExerciseIndex = exerciseIndex;
    }
    holdTimerOverlayOpen = true;
    const overlay = ensureHoldTimerOverlay();
    const exercise = sessionPlan?.exercises[exerciseIndex];
    overlay.querySelector('[data-hold-timer-overlay-exercise]').textContent =
      metricFor(exercise?.metricId)?.name || 'Hold timer';
    overlay.classList.remove('hidden');
    updateHoldTimer();
    overlay.querySelector('[data-hold-timer-overlay-toggle]')?.focus();
  }

  function closeHoldTimerOverlay() {
    holdTimerOverlayOpen = false;
    holdTimerOverlay?.classList.add('hidden');
  }

  function updateHoldTimerOverlay(display, elapsedMs) {
    if (!holdTimerOverlayOpen || !holdTimerOverlay) return;
    const readout = holdTimerOverlay.querySelector('[data-hold-timer-overlay-readout]');
    if (readout) {
      readout.textContent = display.text;
      readout.classList.toggle('is-overtime', display.phase === 'overtime');
    }
    const phase = holdTimerOverlay.querySelector('[data-hold-timer-overlay-phase]');
    if (phase) {
      phase.textContent = display.phase === 'overtime' ? 'Target reached · overtime' : 'Remaining';
    }
    const toggle = holdTimerOverlay.querySelector('[data-hold-timer-overlay-toggle]');
    if (toggle) toggle.textContent = holdTimerStartedAt === null ? 'Start' : 'Pause';
    const reset = holdTimerOverlay.querySelector('[data-hold-timer-overlay-reset]');
    if (reset) reset.disabled = elapsedMs === 0;
    const setsLine = holdTimerOverlay.querySelector('[data-hold-timer-overlay-sets]');
    if (setsLine) {
      const recordedCount = holdTimerExerciseIndex === null
        ? 0
        : (sessionSets[holdTimerExerciseIndex]?.length || 0);
      setsLine.textContent = recordedCount > 0 ? `Sets recorded: ${recordedCount}` : '';
    }
  }

  function addSetFromHoldTimerOverlay() {
    const exerciseIndex = holdTimerExerciseIndex;
    if (exerciseIndex === null) return;
    const card = root.querySelector(`[data-session-exercise="${exerciseIndex}"]`);
    const addButton = card?.querySelector('.workout-add-set');
    if (!addButton) return;

    // Freeze the elapsed time so the recorded set matches the display.
    pauseHoldTimer();

    const elapsedMs = getHoldTimerElapsedMs();
    const durationInput = card.querySelector('.workout-reps');
    if (durationInput && elapsedMs > 0) {
      durationInput.value = (elapsedMs / 1000).toFixed(1);
    }
    const nextTargetMs = holdTimerTargetMs > 0
      ? holdTimerTargetMs
      : resolveHoldTimerTargetMs(exerciseIndex);

    // Delegate to the card's Add set handler so validation and prefills stay identical.
    const setsBefore = sessionSets[exerciseIndex]?.length || 0;
    addButton.click();
    if ((sessionSets[exerciseIndex]?.length || 0) <= setsBefore) return;

    // Reset for the next set, keeping the chosen target in the Hold field.
    resetHoldTimer();
    if (durationInput) durationInput.value = String(nextTargetMs / 1000);
    updateHoldTimer();
  }

  function updateHoldTimer() {
    if (holdTimerExerciseIndex === null) return;
    const elapsedMs = getHoldTimerElapsedMs();
    const targetMs = resolveHoldTimerTargetMs(holdTimerExerciseIndex);
    const display = getHoldTimerDisplay(elapsedMs, targetMs);

    if (holdTimerStartedAt !== null && !holdTimerSignaled && hasHoldTimerCompleted(elapsedMs, targetMs)) {
      holdTimerSignaled = true;
      const settings = loadHoldTimerSettings();
      if (settings.sound) playHoldCompletionBeep();
      if (settings.vibration) vibrateHoldCompletion();
    }

    const timer = root.querySelector(`[data-hold-timer="${holdTimerExerciseIndex}"]`);
    const readout = timer?.querySelector('.workout-hold-timer-readout');
    if (readout) {
      readout.textContent = display.text;
      readout.classList.toggle('is-overtime', display.phase === 'overtime');
    }
    const toggle = timer?.querySelector('[data-hold-timer-toggle]');
    if (toggle) {
      toggle.textContent = holdTimerStartedAt === null ? 'Start' : 'Pause';
      toggle.setAttribute('aria-label', holdTimerStartedAt === null ? 'Start hold timer' : 'Pause hold timer');
    }
    const reset = timer?.querySelector('[data-hold-timer-reset]');
    if (reset) reset.disabled = elapsedMs === 0;
    const durationInput = root.querySelector(
      `[data-session-exercise="${holdTimerExerciseIndex}"] .workout-reps`
    );
    if (durationInput && elapsedMs > 0) durationInput.value = (elapsedMs / 1000).toFixed(1);
    updateHoldTimerOverlay(display, elapsedMs);
  }

  function toggleHoldTimer(exerciseIndex) {
    if (exerciseIndex === null || exerciseIndex === undefined) return;
    if (holdTimerExerciseIndex !== exerciseIndex) {
      resetHoldTimer();
      holdTimerExerciseIndex = exerciseIndex;
    }
    if (holdTimerStartedAt === null) {
      if (holdTimerTargetMs <= 0) {
        holdTimerTargetMs = resolveHoldTimerTargetMs(exerciseIndex);
        holdTimerSignaled = false;
      }
      primeHoldTimerAudio();
      if (loadHoldTimerSettings().wakeLock) acquireHoldWakeLock();
      holdTimerStartedAt = Date.now();
      holdTimerInterval = setInterval(updateHoldTimer, 100);
    } else {
      pauseHoldTimer();
    }
    updateHoldTimer();
  }

  function pauseHoldTimer() {
    if (holdTimerStartedAt === null) return;
    holdTimerElapsedMs = getHoldTimerElapsedMs();
    holdTimerStartedAt = null;
    clearInterval(holdTimerInterval);
    holdTimerInterval = null;
    releaseHoldWakeLock();
    updateHoldTimer();
  }

  function resetHoldTimer() {
    pauseHoldTimer();
    if (holdTimerExerciseIndex !== null) {
      const durationInput = root.querySelector(
        `[data-session-exercise="${holdTimerExerciseIndex}"] .workout-reps`
      );
      if (durationInput) durationInput.value = '';
    }
    holdTimerElapsedMs = 0;
    holdTimerTargetMs = 0;
    holdTimerSignaled = false;
    updateHoldTimer();
  }

  function clearHoldTimer() {
    clearInterval(holdTimerInterval);
    holdTimerInterval = null;
    holdTimerStartedAt = null;
    holdTimerElapsedMs = 0;
    holdTimerExerciseIndex = null;
    holdTimerTargetMs = 0;
    holdTimerSignaled = false;
    releaseHoldWakeLock();
    closeHoldTimerOverlay();
  }

  function updateSessionProgress() {
    if (!sessionPlan) return;
    const progress = getSessionProgress();
    const progressElement = root.querySelector('#workoutSetProgress');
    if (progressElement) progressElement.value = progress.accountedSets;

    const activeIndex = editingExerciseIndex ?? activeExerciseIndex;
    const finishButton = root.querySelector('[data-finish-exercise], [data-finish-edit]');
    if (finishButton) finishButton.disabled = !sessionSets[activeIndex]?.length;

    const progressLabel = root.querySelector('[data-session-progress-label]');
    if (progressLabel) {
      progressLabel.textContent = `Sets ${progress.accountedSets}/${progress.totalPlannedSets} · `
        + `exercises ${progress.completedExerciseCount}/${progress.totalExercises}`;
    }
    if (progressElement) {
      progressElement.setAttribute(
        'aria-valuetext',
        `${progress.accountedSets} of ${progress.totalPlannedSets} planned sets accounted for; `
          + `${progress.completedExerciseCount} of ${progress.totalExercises} exercises finished.`
      );
    }
  }

  function focusSessionStep() {
    root.querySelector('[data-session-exercise] .workout-reps, #workoutSessionForm [type="submit"]')?.focus();
  }

  function updateSessionProgressPosition() {
    const placeholder = root.querySelector('.workout-session-progress-placeholder');
    const progress = placeholder?.querySelector('.workout-session-progress');
    if (!placeholder || !progress) return;

    const shouldPin = placeholder.getBoundingClientRect().bottom < 0;
    progress.classList.toggle('workout-session-progress--pinned', shouldPin);
    if (shouldPin) {
      const { left, width } = placeholder.getBoundingClientRect();
      progress.style.left = `${left}px`;
      progress.style.width = `${width}px`;
    } else {
      progress.style.left = '';
      progress.style.width = '';
    }
  }

  function renderSession() {
    const selectedPlan = sessionPlan;
    if (!selectedPlan) return '';
    const progress = getSessionProgress();
    const focusedIndex = editingExerciseIndex ?? activeExerciseIndex;
    const exerciseCards = selectedPlan.exercises.map((exercise, index) => {
      const metric = metricFor(exercise.metricId);
      const exerciseName = metric?.name || 'Archived exercise';
      const recordedSetCount = sessionSets[index]?.length || 0;
      const isEditing = editingExerciseIndex === index;

      if (completedExercises[index] && !isEditing) {
        const skipped = Math.max(0, Number(exercise.targetSets) - recordedSetCount);
        return `
          <article class="panel workout-exercise-card workout-exercise-card--completed">
            <div class="workout-exercise-completed-heading">
              <h3>${escapeHtml(exerciseName)}</h3>
              <span>Complete</span>
            </div>
            <p class="muted-text">${recordedSetCount} sets${skipped ? ` · ${skipped} skipped` : ''}</p>
            <button type="button" class="secondary" data-edit-session-exercise="${index}" ${editingExerciseIndex !== null ? 'disabled' : ''}>Edit exercise</button>
          </article>
        `;
      }

      if (index !== focusedIndex) return '';

      const loadUnit = metric?.unitName || 'kg';
      const strengthMeasure = exercise.strengthMeasure || metric?.strengthMeasure || 'reps';
      const duration = strengthMeasure === 'duration';
      const previous = entries
        .filter((entry) => entry.metricId === exercise.metricId)
        .sort((a, b) => new Date(b.recordedAt) - new Date(a.recordedAt))[0];
      const previousSets = previous?.sets || [];
      const previousHtml = previousSets.length
        ? `<p class="muted-text">Last: ${previousSets.map((set) => duration
          ? `${escapeHtml(set.durationSeconds)} sec hold${set.loadValue === undefined ? '' : ` · ${escapeHtml(set.loadValue)} ${escapeHtml(loadUnit)}`}`
          : `${Number(set.loadValue ?? set.loadKg ?? set.load_kg ?? 0)} ${escapeHtml(loadUnit)} × ${escapeHtml(set.reps)} reps`).join(' · ')}</p>`
        : '';
      const targetValue = duration
        ? exercise.targetDurationSeconds ?? 30
        : exercise.targetReps;
      const previousLoad = previous?.loadValue ?? previous?.loadKg
        ?? (duration ? '' : previous?.value ?? '');
      const actionButton = isEditing
        ? '<button type="button" class="primary" data-finish-edit>Done editing</button>'
        : '<button type="button" class="primary" data-finish-exercise>Finish exercise</button><p class="muted-text">Remaining sets are skipped.</p>';
      const loadRole = metric?.loadRole ? resolveLoadRole(metric) : null;
      const loadLabelText = loadRole === 'optional'
        ? `Added weight (${escapeHtml(loadUnit)}, optional)`
        : `Load (${escapeHtml(loadUnit)})${duration && !loadRole ? ' (optional)' : ''}`;
      const loadRequired = loadRole ? loadRole === 'required' : !duration;
      const loadLabel = `<label${loadRole === 'none' ? ' class="hidden"' : ''}>${loadLabelText}<input type="number" class="workout-load" min="0" step="0.5" value="${loadRole === 'none' ? '' : escapeHtml(previousLoad)}"${loadRequired ? ' required' : ''}${loadRole === 'none' ? ' disabled' : ''} /></label>`;
      const measureLabel = `<label>${duration ? 'Hold (seconds)' : 'Reps'}<input type="number" class="workout-reps" min="${duration ? '0.01' : '1'}" step="${duration ? 'any' : '1'}" value="${targetValue}" required /></label>`;
      const tempoLabel = '<label>Tempo (eccentric-pause-concentric-pause)<input type="text" class="workout-tempo" inputmode="text" placeholder="3-1-1-0" /></label>';
      const holdTimerElapsed = holdTimerExerciseIndex === index ? getHoldTimerElapsedMs() : 0;
      const holdTimerTarget = holdTimerExerciseIndex === index && holdTimerTargetMs > 0
        ? holdTimerTargetMs
        : parseHoldTargetMs(targetValue, 30);
      const holdTimerDisplay = getHoldTimerDisplay(holdTimerElapsed, holdTimerTarget);
      const holdTimerRunning = holdTimerExerciseIndex === index && holdTimerStartedAt !== null;
      const holdTimer = duration ? `
        <div class="workout-hold-timer" data-hold-timer="${index}">
          <output class="workout-hold-timer-readout${holdTimerDisplay.phase === 'overtime' ? ' is-overtime' : ''}" aria-live="off">${escapeHtml(holdTimerDisplay.text)}</output>
          <button type="button" class="secondary" data-hold-timer-toggle aria-label="${holdTimerRunning ? 'Pause' : 'Start'} hold timer">${holdTimerRunning ? 'Pause' : 'Start'}</button>
          <button type="button" class="secondary" data-hold-timer-reset ${holdTimerElapsed === 0 ? 'disabled' : ''}>Reset</button>
          ${loadHoldTimerSettings().fullscreen ? `<button type="button" class="secondary compact-icon-button" data-hold-timer-expand aria-label="Open fullscreen hold timer" title="Fullscreen timer">${icon('maximize', 16)}</button>` : ''}
        </div>
      ` : '';
      return `
        <article class="panel workout-exercise-card workout-exercise-card--active" data-session-exercise="${index}">
          <h3>Exercise ${index + 1} of ${progress.totalExercises}: ${escapeHtml(exerciseName)}</h3>
          <p class="muted-text">Goal: ${exercise.targetSets} × ${targetValue} ${duration ? 'sec hold' : 'reps'}</p>
          ${previousHtml}
          <div class="strength-grid workout-strength-grid">
            ${duration ? `${measureLabel}${loadLabel}` : `${loadLabel}${measureLabel}`}
          </div>
          ${tempoLabel}
          ${holdTimer}
          <button type="button" class="secondary workout-add-set">Add set</button>
          <div class="list workout-set-list"></div>
          ${actionButton}
        </article>
      `;
    }).join('');
    const nextExercise = editingExerciseIndex === null
      ? selectedPlan.exercises.find((exercise, index) => (
        index > activeExerciseIndex && !completedExercises[index]
      ))
      : null;
    const nextMetric = nextExercise ? metricFor(nextExercise.metricId) : null;
    const nextPrevious = nextExercise
      ? entries
        .filter((entry) => entry.metricId === nextExercise.metricId)
        .sort((a, b) => new Date(b.recordedAt) - new Date(a.recordedAt))[0]
      : null;
    const nextPreviousSets = nextPrevious?.sets || [];
    const lastNextSet = nextPreviousSets[nextPreviousSets.length - 1];
    const nextLoadValue = lastNextSet?.loadValue
      ?? lastNextSet?.loadKg
      ?? lastNextSet?.load_kg
      ?? nextPrevious?.loadValue
      ?? nextPrevious?.loadKg
      ?? nextPrevious?.value;
    const hasNextLoad = nextLoadValue !== null
      && nextLoadValue !== undefined
      && String(nextLoadValue).trim() !== ''
      && Number.isFinite(Number(nextLoadValue));
    const nextExercisePreview = nextExercise
      ? `<p class="workout-next-exercise-preview">${escapeHtml(metricFor(nextExercise.metricId)?.name || 'Archived exercise')}${hasNextLoad ? `: ${escapeHtml(Number(nextLoadValue))} ${escapeHtml(metricFor(nextExercise.metricId)?.unitName || 'kg')}` : ''}</p>`
      : '';
    const allExercisesComplete = completedExercises.every(Boolean) && editingExerciseIndex === null;
    return `
      <div class="panel workout-session-panel">
        <h2 class="workflow-card-heading">${escapeHtml(selectedPlan.name)}</h2>
        <div class="workout-session-progress-placeholder">
          <div class="workout-session-progress">
            <div class="workout-session-progress-track">
              <progress id="workoutSetProgress" max="${progress.totalPlannedSets}" value="${progress.accountedSets}" aria-label="Workout progress" aria-valuetext="${progress.accountedSets} of ${progress.totalPlannedSets} planned sets accounted for; ${progress.completedExerciseCount} of ${progress.totalExercises} exercises finished."></progress>
              <span data-session-progress-label aria-hidden="true">Sets ${progress.accountedSets}/${progress.totalPlannedSets} · exercises ${progress.completedExerciseCount}/${progress.totalExercises}</span>
            </div>
          </div>
        </div>
        <form id="workoutSessionForm" class="stacked-form workout-session-form">
          ${exerciseCards}
          ${nextExercisePreview}
          ${allExercisesComplete ? `
            <button type="submit" class="primary">Save workout</button>
          ` : ''}
          <button type="button" class="secondary" data-cancel-session>Cancel workout</button>
        </form>
      </div>
    `;
  }

  function renderHistory() {
    const entryMap = new Map(entries.map((entry) => [entry.id, entry]));
    const workout = plans.find((plan) => plan.id === historyPlanId);
    const workoutSessions = sessions.filter((session) => session.planId === historyPlanId);
    const cards = [...workoutSessions]
      .sort((a, b) => new Date(b.recordedAt) - new Date(a.recordedAt))
      .map((session) => `
        <article class="panel">
          <h3>${escapeHtml(session.planName)}</h3>
          <p class="muted-text">${escapeHtml(new Date(session.recordedAt).toLocaleString())}</p>
          ${Number.isFinite(session.durationSeconds)
            ? `<p class="muted-text">Duration: ${escapeHtml(formatWorkoutDuration(session.durationSeconds))}</p>`
            : ''}
          <ul>
            ${session.exercises.map((exercise) => {
              const entry = entryMap.get(exercise.entryId);
              const sets = entry?.sets || [];
              const strengthMeasure = exercise.strengthMeasure || metricFor(exercise.metricId)?.strengthMeasure || 'reps';
              const skippedSets = Number(exercise.skippedSets) || 0;
              const detail = sets.length
                ? sets.map((set) => strengthMeasure === 'duration'
                  ? `${set.durationSeconds} sec hold${set.loadValue === undefined ? '' : ` · ${set.loadValue} ${metricFor(exercise.metricId)?.unitName || 'kg'}`}`
                  : `${Number(set.loadValue ?? set.loadKg ?? set.load_kg ?? 0)} ${metricFor(exercise.metricId)?.unitName || 'kg'} × ${set.reps}`).join(' · ')
                : 'Entry no longer available';
              return `<li><strong>${escapeHtml(exercise.metricName)}</strong>: ${escapeHtml(detail)}${skippedSets ? ` · ${skippedSets} skipped` : ''}</li>`;
            }).join('')}
          </ul>
        </article>
      `).join('');
    return `
      <div class="panel">
        <h2 class="workflow-card-heading">${escapeHtml(workout?.name || 'Workout')} history</h2>
        <p class="muted-text">Each session keeps its original exercise sequence.</p>
      </div>
      <div class="list">${cards || '<p class="panel">No sessions recorded for this workout yet.</p>'}</div>
    `;
  }

  function renderReview() {
    const workout = plans.find((plan) => plan.id === reviewPlanId);
    const defaultRange = getPlanSessionDateRange(reviewPlanId);
    const defaultStart = defaultRange ? dateInputValue(defaultRange.startAt) : '';
    const defaultEnd = defaultRange ? dateInputValue(defaultRange.endAt) : '';
    const result = reviewResult ? `
      <div class="panel workout-review-result">
        <h3>${reviewResult.sessionsCompleted} workout${reviewResult.sessionsCompleted === 1 ? '' : 's'} completed</h3>
        <h4>Strength progress</h4>
        ${reviewResult.exerciseProgress.map((progress) => {
          const metric = metricFor(progress.metricId);
          const loadUnit = metric?.unitName || 'kg';
          let detail = 'Not enough sessions to compare.';
          if (progress.change !== null) {
            const sign = progress.change > 0 ? '+' : '';
            if (progress.strengthMeasure === 'duration') {
              detail = `Best hold: ${progress.firstValue} sec → ${progress.latestValue} sec (${sign}${progress.change} sec across ${progress.sessions} sessions).`;
            } else {
              detail = `Estimated 1RM: ${progress.firstValue.toFixed(1)} ${loadUnit} → ${progress.latestValue.toFixed(1)} ${loadUnit} (${sign}${progress.change.toFixed(1)} ${loadUnit} across ${progress.sessions} sessions).`;
            }
          }
          const sessionSummary = progress.sessionsDetail?.length
            ? ` ${progress.sessionsDetail.map((session) => {
              const date = dateInputValue(session.recordedAt);
              return progress.strengthMeasure === 'duration'
                ? `${date}: ${session.bestDurationSeconds ?? '—'} sec best, ${session.completedSets} sets, ${session.skippedSets} skipped`
                : `${date}: ${session.totalReps} reps, ${session.totalVolume} ${loadUnit} volume, ${session.estimatedOneRepMax?.toFixed?.(1) ?? '—'} ${loadUnit} est. 1RM`;
            }).join('; ')}`
            : '';
          return `<p><strong>${escapeHtml(progress.metricName || metric?.name || 'Archived exercise')}:</strong> ${escapeHtml(detail)}${escapeHtml(sessionSummary)}</p>`;
        }).join('')}
        ${reviewResult.outcomeProgress.length ? '<h4>Outcome metrics</h4>' : ''}
        ${reviewResult.outcomeProgress.map((progress) => {
          const metric = metricFor(progress.metricId);
          const unit = metric?.unitName ? ` ${metric.unitName}` : '';
          const label = {
            'toward-goal': 'Moved toward the chosen direction',
            'away-from-goal': 'Moved away from the chosen direction',
            unchanged: 'No change between first and last readings',
            'not-enough-data': 'Not enough readings in this block',
          }[progress.progress];
          const values = progress.firstValue === null || progress.latestValue === null
            ? ''
            : ` (${progress.firstValue}${unit} → ${progress.latestValue}${unit})`;
          return `<p><strong>${escapeHtml(progress.metricName)}:</strong> ${escapeHtml(label)}${escapeHtml(values)}</p>`;
        }).join('')}
        <div class="workout-review-export">
          ${renderButton({ label: 'Copy review JSON', attributes: { 'data-copy-review-json': true } })}
          ${renderButton({ label: 'Download review JSON', attributes: { 'data-download-review-json': true } })}
        </div>
        <p data-review-export-status class="muted-text" aria-live="polite"></p>
        <p class="muted-text">These trends overlap in time; they do not show that the workout caused the changes.</p>
      </div>
    ` : '';
    return `
      <div class="panel">
        <h2 class="workflow-card-heading">Review ${escapeHtml(workout?.name || 'workout')} progress</h2>
        <p class="muted-text">Compare strength progress and linked metric trends for dates you choose.</p>
        <form id="workoutReviewForm" class="stacked-form">
          <div class="strength-grid">
            <label>Start date<input type="date" name="reviewStart" value="${defaultStart}" required /></label>
            <label>End date<input type="date" name="reviewEnd" value="${defaultEnd}" required /></label>
          </div>
          <button type="submit" class="primary">Review progress</button>
        </form>
      </div>
      ${result}
    `;
  }

  function getPlanSessionDateRange(planId) {
    const planSessions = sessions
      .filter((session) => session.planId === planId)
      .map((session) => new Date(session.recordedAt))
      .filter((date) => !Number.isNaN(date.getTime()))
      .sort((a, b) => a - b);
    if (!planSessions.length) return null;
    return { startAt: planSessions[0].toISOString(), endAt: planSessions.at(-1).toISOString() };
  }

  function buildReviewExport() {
    const workout = plans.find((plan) => plan.id === reviewPlanId);
    const range = reviewRange || getPlanSessionDateRange(reviewPlanId);
    return {
      format: 'quantifi-workout-review',
      version: 1,
      generatedAt: new Date().toISOString(),
      workout: workout ? { id: workout.id, name: workout.name } : null,
      range: range ? { startAt: range.startAt, endAt: range.endAt } : null,
      summary: reviewResult,
      interpretationCaution: 'These trends overlap in time; they do not establish that the workout caused outcome changes.',
    };
  }

  function capturePlanFormValues() {
    const form = root.querySelector('#workoutPlanForm');
    if (!form) return;
    planName = form.elements.planName.value;
    exerciseRows.forEach((row, index) => {
      row.targetSets = form.querySelector(`[data-target-sets="${index}"]`)?.value ?? row.targetSets;
      const value = form.querySelector(`[data-target-value="${index}"]`)?.value;
      if (value !== undefined) {
        if ((row.strengthMeasure || metricFor(row.metricId)?.strengthMeasure || 'reps') === 'duration') {
          row.targetDurationSeconds = value;
        } else {
          row.targetReps = value;
        }
      }
      row.targetTempo = form.querySelector(`[data-target-tempo="${index}"]`)?.value ?? row.targetTempo;
    });
    outcomeRows.forEach((row, index) => {
      row.direction = form.querySelector(`[data-outcome-direction="${index}"]`)?.value ?? row.direction;
    });
  }

  function refreshPicker(container, row, candidates, label) {
    const parts = getPickerParts(container);
    const selectedMetric = candidates.find((metric) => metric.id === row.metricId);
    renderMetricPicker({
      ...parts,
      metrics: candidates,
      categories,
      selectedMetric,
      isOpen: Boolean(row.isOpen),
    });
    const labelElement = container.querySelector('.search-label > label');
    if (labelElement) labelElement.textContent = label;
  }

  function renderPlanPickers() {
    root.querySelectorAll('.workout-metric-picker').forEach((container) => {
      const type = container.dataset.pickerType;
      const index = Number(container.dataset.pickerIndex);
      const row = type === 'exercise' ? exerciseRows[index] : outcomeRows[index];
      if (row) renderPicker(container, row, type === 'exercise' ? strengthMetrics() : outcomeMetrics(),
        type === 'exercise' ? 'Strength metric' : 'Outcome metric');
    });
  }

  function beginNewPlan() {
    planSection = 'create';
    editingPlanId = null;
    isEditingPlan = true;
    planName = '';
    exerciseRows = [{ metricId: '', targetSets: 3, targetReps: 8, strengthMeasure: 'reps', searchTerm: '', isOpen: false }];
    outcomeRows = [];
    render();
    root.querySelector('[name="planName"]')?.focus();
  }

  function beginEditPlan(plan) {
    planSection = 'create';
    editingPlanId = plan.id;
    isEditingPlan = true;
    planName = plan.name;
    exerciseRows = plan.exercises.map((exercise) => ({
      ...exercise,
      searchTerm: '',
      isOpen: false,
    }));
    outcomeRows = (plan.outcomeMetrics || []).map((outcome) => ({
      ...outcome,
      searchTerm: '',
      isOpen: false,
    }));
    mode = 'plans';
    render();
    root.querySelector('[name="planName"]')?.focus();
  }

  async function startPlan(plan) {
    sessionPlan = plan;
    sessionSets = plan.exercises.map(() => []);
    completedExercises = plan.exercises.map(() => false);
    sessionRecordedAt = null;
    activeExerciseIndex = 0;
    editingExerciseIndex = null;
    mode = 'session';
    reviewResult = null;
    await refreshData();
    render();
  }

  async function refreshData() {
    [metrics, categories, entries, plans, sessions] = await Promise.all([
      listMetrics(false),
      listCategories(),
      listEntries(),
      listWorkoutPlans({ includeArchived: true }),
      listWorkoutSessions(),
    ]);
  }

  function updateWorkoutImportReview() {
    const review = getWorkoutImportReview();
    const summary = root.querySelector('[data-workout-import-summary]');
    const warning = root.querySelector('[data-workout-import-warning]');
    const confirmButton = root.querySelector('[data-workout-import-confirm]');
    if (summary) summary.textContent = review.summary;
    if (warning) {
      warning.textContent = review.warning;
      warning.classList.toggle('muted-text', !review.invalid);
      warning.setAttribute('role', review.invalid ? 'alert' : 'status');
    }
    if (confirmButton) confirmButton.disabled = review.invalid;
  }

  async function readWorkoutImportFile(file) {
    capturePlanFormValues();
    workoutImportFileName = file.name;
    workoutImportError = '';
    try {
      workoutImportJson = await file.text();
      parseWorkoutImportText(workoutImportJson);
    } catch (error) {
      pendingWorkoutImport = null;
      workoutImportSelections = {};
      workoutImportError = error.message;
    }
    showWorkoutImport = true;
    render();
    root.querySelector('[data-workout-import-confirm], [data-workout-import-review]')?.focus();
  }

  function parseWorkoutImportText(text) {
    try {
      pendingWorkoutImport = parseWorkoutImportJson(text);
      workoutImportSelections = Object.fromEntries(pendingWorkoutImport.metrics.map((definition) => {
        const exactMatch = findWorkoutMetricMatches(definition, metrics)
          .find((match) => match.exact && match.compatible && !match.unitMismatch);
        return [definition.key, exactMatch?.metric.id || CREATE_IMPORTED_METRIC];
      }));
      workoutImportError = '';
    } catch (error) {
      pendingWorkoutImport = null;
      workoutImportSelections = {};
      workoutImportError = error.message;
    }
    render();
    root.querySelector('[data-workout-import-confirm], [data-workout-import-review]')?.focus();
  }

  async function confirmWorkoutImport() {
    if (!pendingWorkoutImport) return;
    const review = getWorkoutImportReview();
    if (review.invalid) return;
    try {
      const metricDecisions = pendingWorkoutImport.metrics.map((definition) => ({
        key: definition.key,
        definition,
        metricId: workoutImportSelections[definition.key] === CREATE_IMPORTED_METRIC
          ? null
          : workoutImportSelections[definition.key],
      }));
      const result = await saveWorkoutPlanImport({
        plan: pendingWorkoutImport.plan,
        metricDecisions,
      });
      const createdCount = result.createdMetrics.length;
      const reusedCount = metricDecisions.length - createdCount;
      const planName = result.plan.name;
      pendingWorkoutImport = null;
      workoutImportSelections = {};
      workoutImportFileName = '';
      workoutImportError = '';
      workoutImportJson = '';
      showWorkoutImport = false;
      planSection = 'select';
      await onDataChanged();
      window.alert(`Imported "${planName}". Created ${createdCount} metric${createdCount === 1 ? '' : 's'} and reused ${reusedCount}.`);
    } catch (error) {
      workoutImportError = error.message;
      showWorkoutImport = true;
      render();
    }
  }

  async function savePlan(event) {
    event.preventDefault();
    capturePlanFormValues();
    try {
      const validated = validateWorkoutPlan({
        name: planName,
        exercises: exerciseRows,
        outcomeMetrics: outcomeRows,
      });
      const editing = plans.find((plan) => plan.id === editingPlanId);
      await saveWorkoutPlan({
        ...editing,
        ...validated,
        id: editingPlanId || undefined,
      });
      editingPlanId = null;
      isEditingPlan = false;
      planName = '';
      exerciseRows = [];
      outcomeRows = [];
      planSection = 'select';
      await onDataChanged();
    } catch (error) {
      window.alert(error.message);
    }
  }

  async function saveSession(event) {
    event.preventDefault();
    try {
      if (!completedExercises.every(Boolean) || editingExerciseIndex !== null) {
        throw new Error('Finish or skip the remaining sets for every exercise before saving.');
      }
      if (!sessionSets.some((sets) => sets.length)) {
        throw new Error('Add at least one set before saving the workout.');
      }
      const recordedAt = new Date(sessionRecordedAt ?? Date.now()).toISOString();
      const exercises = sessionPlan.exercises.map((exercise, index) => ({
        metricId: exercise.metricId,
        metricName: metricFor(exercise.metricId)?.name || 'Archived exercise',
        sets: sessionSets[index],
        skippedSets: Math.max(0, Number(exercise.targetSets) - sessionSets[index].length),
      }));
      const saved = await saveWorkoutSession(sessionPlan, {
        recordedAt,
        exercises,
      });
      sessionPlan = null;
      sessionSets = [];
      completedExercises = [];
      sessionRecordedAt = null;
      activeExerciseIndex = 0;
      editingExerciseIndex = null;
      historyPlanId = saved.planId;
      mode = 'history';
      await onDataChanged();
      root.querySelector('[data-back-to-workouts]')?.focus();
      return saved;
    } catch (error) {
      window.alert(error.message);
      return null;
    }
  }

  function saveReview(event) {
    event.preventDefault();
    const form = event.target;
    const plan = plans.find((item) => item.id === reviewPlanId);
    if (!plan) {
      window.alert('Choose a workout to review.');
      return;
    }
    try {
      reviewRange = {
        startAt: new Date(`${form.elements.reviewStart.value}T00:00:00`).toISOString(),
        endAt: new Date(`${form.elements.reviewEnd.value}T23:59:59.999`).toISOString(),
      };
      reviewResult = summarizeWorkoutBlock({
        plan,
        sessions,
        entries,
        metrics,
        ...reviewRange,
      });
      render();
    } catch (error) {
      window.alert(error.message);
    }
  }

  function mountSessionEditors() {
    root.querySelectorAll('[data-session-exercise]').forEach((card) => {
      const index = Number(card.dataset.sessionExercise);
      const exercise = sessionPlan.exercises[index];
      const loadInput = card.querySelector('.workout-load');
      const repsInput = card.querySelector('.workout-reps');
      const tempoInput = card.querySelector('.workout-tempo');
      const strengthMeasure = exercise.strengthMeasure || metricFor(exercise.metricId)?.strengthMeasure || 'reps';
      const previous = entries
        .filter((entry) => entry.metricId === exercise.metricId)
        .sort((a, b) => new Date(b.recordedAt) - new Date(a.recordedAt))[0];
      const previousSets = previous?.sets || [];
      const applyPreviousSetPrefill = (setIndex) => {
        const prefill = resolveStrengthSetPrefill(previousSets, setIndex, strengthMeasure, {
          durationSeconds: exercise.targetDurationSeconds,
          reps: exercise.targetReps,
          tempo: exercise.targetTempo,
        });
        loadInput.value = prefill.loadValue;
        repsInput.value = prefill.measureValue;
        tempoInput.value = prefill.tempo;
      };
      const editor = mountStrengthSetEditor({
        container: card.querySelector('.workout-set-list'),
        loadInput,
        repsInput,
        tempoInput,
        addButton: card.querySelector('.workout-add-set'),
        loadUnit: metricFor(exercise.metricId)?.unitName || 'kg',
        strengthMeasure,
        onChange: (sets) => {
          sessionSets[index] = sets;
          updateSessionProgress();
        },
      });
      editor.setMeasure(strengthMeasure);
      editor.replace(sessionSets[index] || []);
      applyPreviousSetPrefill(sessionSets[index]?.length || 0);
    });
  }

  function render() {
    if (!root) return;
    if (mode === 'session') {
      root.innerHTML = `${renderModes()}${renderSession()}`;
      mountSessionEditors();
      updateSessionProgressPosition();
      return;
    }
    const content = mode === 'plans'
      ? renderPlans()
      : mode === 'history'
        ? renderHistory()
        : renderReview();
    root.innerHTML = `${renderModes()}${content}`;
    if (mode === 'plans' && isEditingPlan) renderPlanPickers();
    if (mode === 'review') {
      const form = root.querySelector('#workoutReviewForm');
      if (form) {
        if (reviewRange) {
          form.elements.reviewStart.value = dateInputValue(reviewRange.startAt);
          form.elements.reviewEnd.value = dateInputValue(reviewRange.endAt);
        }
      }
    }
  }

  async function runPlanAction(plan, action) {
    if (action === 'start') {
      await startPlan(plan);
    } else if (action === 'history') {
      historyPlanId = plan.id;
      mode = 'history';
      render();
    } else if (action === 'review') {
      reviewPlanId = plan.id;
      reviewResult = null;
      reviewRange = null;
      mode = 'review';
      render();
    } else if (action === 'edit') {
      beginEditPlan(plan);
    } else if (action === 'copy-json') {
      const humanReadablePlan = {
        name: plan.name,
        exercises: plan.exercises.map((exercise) => {
          const metric = metricFor(exercise.metricId);
          const strengthMeasure = exercise.strengthMeasure || metric?.strengthMeasure || 'reps';
          return {
            exercise: metric?.name || 'Unknown exercise',
            sets: exercise.targetSets,
            ...(strengthMeasure === 'duration'
              ? { duration_seconds: exercise.targetDurationSeconds ?? exercise.targetReps }
              : { reps: exercise.targetReps }),
            ...(exercise.targetTempo ? { tempo: exercise.targetTempo } : {}),
            ...(metric?.unitName ? { unit: metric.unitName } : {}),
          };
        }),
        ...(plan.outcomeMetrics?.length ? {
          outcome_metrics: plan.outcomeMetrics.map((outcome) => {
            const metric = metricFor(outcome.metricId);
            return {
              metric: metric?.name || 'Unknown metric',
              goal: outcome.direction === 'increase' ? 'increase' : 'decrease',
              ...(metric?.unitName ? { unit: metric.unitName } : {}),
            };
          }),
        } : {}),
      };
      const json = JSON.stringify(humanReadablePlan, null, 2);
      try {
        if (!navigator.clipboard) throw new Error('Clipboard API unavailable');
        await navigator.clipboard.writeText(json);
      } catch {
        const textarea = document.createElement('textarea');
        textarea.value = json;
        document.body.append(textarea);
        textarea.select();
        document.execCommand('copy');
        textarea.remove();
      }
    } else if (action === 'move-up' || action === 'move-down') {
      const activePlans = plans.filter((item) => !item.isArchived);
      const currentIndex = activePlans.findIndex((item) => item.id === plan.id);
      const targetIndex = action === 'move-up' ? currentIndex - 1 : currentIndex + 1;
      if (targetIndex < 0 || targetIndex >= activePlans.length) return;
      [activePlans[currentIndex], activePlans[targetIndex]] = [activePlans[targetIndex], activePlans[currentIndex]];
      await Promise.all(activePlans.map((item, index) => saveWorkoutPlan({ ...item, sortIndex: index })));
      await onDataChanged();
    } else if (action === 'archive') {
      if (window.confirm(`Archive "${plan.name}"? Past workout history will be kept.`)) {
        await archiveWorkoutPlan(plan.id);
        await onDataChanged();
      }
    }
  }

  document.addEventListener('scroll', updateSessionProgressPosition, { capture: true, passive: true });
  window.addEventListener('resize', updateSessionProgressPosition, { passive: true });

  root.addEventListener('input', (event) => {
    const input = event.target;
    if (input.matches('[data-workout-import-json]')) {
      workoutImportJson = input.value;
      workoutImportFileName = '';
      pendingWorkoutImport = null;
      workoutImportSelections = {};
      workoutImportError = '';
      root.querySelector('[data-workout-import-preview]')?.remove();
      const error = root.querySelector('[data-workout-import-error]');
      if (error) {
        error.textContent = '';
        error.classList.add('hidden');
      }
      return;
    }
    const picker = input.closest('.workout-metric-picker');
    if (picker && input.matches('.search-field')) {
      const row = picker.dataset.pickerType === 'exercise'
        ? exerciseRows[Number(picker.dataset.pickerIndex)]
        : outcomeRows[Number(picker.dataset.pickerIndex)];
      if (!row) return;
      row.searchTerm = input.value;
      row.isOpen = true;
      refreshPicker(
        picker,
        row,
        picker.dataset.pickerType === 'exercise' ? strengthMetrics() : outcomeMetrics(),
        picker.dataset.pickerType === 'exercise' ? 'Strength metric' : 'Outcome metric'
      );
      picker.querySelector('.search-field').focus();
    }
  });

  root.addEventListener('change', async (event) => {
    if (event.target.matches('[data-workout-import-file]')) {
      const file = event.target.files?.[0];
      if (file) await readWorkoutImportFile(file);
      return;
    }
    if (event.target.matches('[data-workout-import-json]')) return;
    if (event.target.matches('[data-import-metric-key]')) {
      workoutImportSelections[event.target.dataset.importMetricKey] = event.target.value;
      workoutImportError = '';
      updateWorkoutImportReview();
      return;
    }
  });

  root.addEventListener('keydown', (event) => {
    const input = event.target.closest('.workout-metric-picker .search-field');
    if (!input || event.key !== 'Escape') return;
    const picker = input.closest('.workout-metric-picker');
    const row = picker.dataset.pickerType === 'exercise'
      ? exerciseRows[Number(picker.dataset.pickerIndex)]
      : outcomeRows[Number(picker.dataset.pickerIndex)];
    row.isOpen = false;
    const parts = getPickerParts(picker);
    setMetricPickerOpen(false, parts.suggestionsContainer, parts.searchInput, parts.expandButton);
  });

  root.addEventListener('click', async (event) => {
    if (!event.target.closest('.workout-metric-picker')) {
      exerciseRows.forEach((row) => { row.isOpen = false; });
      outcomeRows.forEach((row) => { row.isOpen = false; });
      root.querySelectorAll('.workout-metric-picker').forEach((picker) => {
        const parts = getPickerParts(picker);
        setMetricPickerOpen(false, parts.suggestionsContainer, parts.searchInput, parts.expandButton);
      });
    }

    if (event.target.closest('[data-copy-review-json]')) {
      const status = root.querySelector('[data-review-export-status]');
      try {
        if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is unavailable.');
        await navigator.clipboard.writeText(JSON.stringify(buildReviewExport(), null, 2));
        if (status) status.textContent = 'Review JSON copied.';
      } catch (error) {
        if (status) status.textContent = `Could not copy review JSON: ${error.message}`;
      }
      return;
    }
    if (event.target.closest('[data-download-review-json]')) {
      const workout = plans.find((plan) => plan.id === reviewPlanId);
      const blob = new Blob([JSON.stringify(buildReviewExport(), null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${(workout?.name || 'workout-review').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'workout-review'}.json`;
      link.click();
      URL.revokeObjectURL(url);
      return;
    }

    const sessionExerciseCard = event.target.closest('[data-session-exercise]');
    if (sessionExerciseCard) {
      const exerciseIndex = Number(sessionExerciseCard.dataset.sessionExercise);
      if (event.target.closest('[data-hold-timer-toggle]')) {
        toggleHoldTimer(exerciseIndex);
        return;
      }
      if (event.target.closest('[data-hold-timer-reset]')) {
        resetHoldTimer();
        return;
      }
      if (event.target.closest('[data-hold-timer-expand]')) {
        openHoldTimerOverlay(exerciseIndex);
        return;
      }
      const addSetButton = event.target.closest('.workout-add-set');
      if (addSetButton && sessionSets[exerciseIndex]?.length && sessionRecordedAt === null) {
        sessionRecordedAt = Date.now();
      }
    }

    const finishExerciseButton = event.target.closest('[data-finish-exercise]');
    if (finishExerciseButton) {
      pauseHoldTimer();
      if (!sessionSets[activeExerciseIndex]?.length) return;
      clearHoldTimer();
      completedExercises[activeExerciseIndex] = true;
      activeExerciseIndex = sessionPlan.exercises.findIndex(
        (_, index) => index > activeExerciseIndex && !completedExercises[index]
      );
      if (activeExerciseIndex < 0) {
        activeExerciseIndex = sessionPlan.exercises.length;
      }
      render();
      focusSessionStep();
      return;
    }

    const finishEditButton = event.target.closest('[data-finish-edit]');
    if (finishEditButton) {
      const editedSets = sessionSets[editingExerciseIndex] || [];
      if (!editedSets.length) return;
      pauseHoldTimer();
      clearHoldTimer();
      editingExerciseIndex = null;
      render();
      focusSessionStep();
      return;
    }

    const editExerciseButton = event.target.closest('[data-edit-session-exercise]');
    if (editExerciseButton && editingExerciseIndex === null) {
      editingExerciseIndex = Number(editExerciseButton.dataset.editSessionExercise);
      render();
      root.querySelector('[data-finish-edit]')?.focus();
      return;
    }

    if (event.target.closest('[data-new-workout-plan]')) {
      beginNewPlan();
      return;
    }
    if (event.target.closest('[data-workout-import-toggle]')) {
      capturePlanFormValues();
      showWorkoutImport = !showWorkoutImport;
      if (!showWorkoutImport) root.querySelector('[data-workout-prompt-dialog]')?.close();
      render();
      return;
    }
    if (event.target.closest('[data-back-to-workouts]')) {
      mode = 'plans';
      showWorkoutImport = false;
      historyPlanId = null;
      root.querySelector('[data-workout-prompt-dialog]')?.close();
      if (planSection === 'create') {
        editingPlanId = null;
        isEditingPlan = false;
        exerciseRows = [];
        outcomeRows = [];
        planName = '';
        planSection = 'select';
      }
      render();
      return;
    }
    if (event.target.closest('[data-workout-import-choose]')) {
      root.querySelector('[data-workout-import-file]')?.click();
      return;
    }
    if (event.target.closest('[data-workout-import-review]')) {
      parseWorkoutImportText(workoutImportJson);
      return;
    }
    if (event.target.closest('[data-workout-import-confirm]')) {
      await confirmWorkoutImport();
      return;
    }
    if (event.target.closest('[data-workout-import-cancel]')) {
      pendingWorkoutImport = null;
      workoutImportSelections = {};
      workoutImportFileName = '';
      workoutImportError = '';
      workoutImportJson = '';
      showWorkoutImport = false;
      render();
      return;
    }
    if (event.target.closest('[data-workout-prompt-open]')) {
      [metrics, categories] = await Promise.all([
        listMetrics(false),
        listCategories(),
      ]);
      updatePromptText();
      root.querySelector('[data-workout-prompt-dialog]')?.showModal();
      return;
    }
    if (event.target.closest('[data-workout-prompt-close]')) {
      root.querySelector('[data-workout-prompt-dialog]')?.close();
      return;
    }
    if (event.target.closest('[data-workout-prompt-copy]')) {
      const status = root.querySelector('[data-workout-prompt-status]');
      try {
        if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is unavailable.');
        await navigator.clipboard.writeText(currentPromptText);
        status.textContent = 'Prompt copied. Paste it into your chatbot.';
      } catch (error) {
        status.textContent = `Could not copy the prompt: ${error.message} Select the prompt above and copy it manually.`;
      }
      return;
    }
    const planSectionButton = event.target.closest('[data-plan-section]');
    if (planSectionButton) {
      capturePlanFormValues();
      showWorkoutImport = false;
      root.querySelector('[data-workout-prompt-dialog]')?.close();
      if (planSectionButton.dataset.planSection === 'create' && !isEditingPlan) {
        beginNewPlan();
      } else {
        planSection = planSectionButton.dataset.planSection;
        render();
      }
      return;
    }
    if (event.target.closest('[data-add-exercise]')) {
      capturePlanFormValues();
      exerciseRows.push({ metricId: '', targetSets: 3, targetReps: 8, searchTerm: '', isOpen: false });
      render();
      return;
    }
    if (event.target.closest('[data-add-outcome]')) {
      capturePlanFormValues();
      if (outcomeRows.length < 2) {
        outcomeRows.push({ metricId: '', direction: 'increase', searchTerm: '', isOpen: false });
        render();
      }
      return;
    }

    const removeExercise = event.target.closest('[data-remove-exercise]');
    if (removeExercise) {
      capturePlanFormValues();
      exerciseRows.splice(Number(removeExercise.dataset.removeExercise), 1);
      render();
      return;
    }
    const moveExercise = event.target.closest('[data-exercise-move]');
    if (moveExercise) {
      capturePlanFormValues();
      const index = Number(moveExercise.dataset.rowIndex);
      const target = moveExercise.dataset.exerciseMove === 'up' ? index - 1 : index + 1;
      [exerciseRows[index], exerciseRows[target]] = [exerciseRows[target], exerciseRows[index]];
      render();
      return;
    }
    const removeOutcome = event.target.closest('[data-remove-outcome]');
    if (removeOutcome) {
      capturePlanFormValues();
      outcomeRows.splice(Number(removeOutcome.dataset.removeOutcome), 1);
      render();
      return;
    }

    const metricButton = event.target.closest('.workout-metric-picker button[data-metric-id]');
    if (metricButton) {
      const picker = metricButton.closest('.workout-metric-picker');
      const row = picker.dataset.pickerType === 'exercise'
        ? exerciseRows[Number(picker.dataset.pickerIndex)]
        : outcomeRows[Number(picker.dataset.pickerIndex)];
      capturePlanFormValues();
      row.metricId = metricButton.dataset.metricId;
      if (picker.dataset.pickerType === 'exercise') {
        const selectedMetric = metricFor(row.metricId);
        const nextMeasure = selectedMetric?.strengthMeasure || 'reps';
        if ((row.strengthMeasure || 'reps') !== nextMeasure) {
          row.targetReps = nextMeasure === 'reps' ? 8 : undefined;
          row.targetDurationSeconds = nextMeasure === 'duration' ? 30 : undefined;
        }
        row.strengthMeasure = nextMeasure;
      }
      row.searchTerm = '';
      row.isOpen = false;
      render();
      return;
    }

    const clearButton = event.target.closest('.workout-metric-picker .search-dropdown-clear');
    const expandButton = event.target.closest('.workout-metric-picker .search-dropdown-expand');
    if (clearButton || expandButton) {
      const picker = event.target.closest('.workout-metric-picker');
      const row = picker.dataset.pickerType === 'exercise'
        ? exerciseRows[Number(picker.dataset.pickerIndex)]
        : outcomeRows[Number(picker.dataset.pickerIndex)];
      row.searchTerm = clearButton ? '' : row.searchTerm;
      row.isOpen = clearButton ? false : !row.isOpen;
      refreshPicker(
        picker,
        row,
        picker.dataset.pickerType === 'exercise' ? strengthMetrics() : outcomeMetrics(),
        picker.dataset.pickerType === 'exercise' ? 'Strength metric' : 'Outcome metric'
      );
      if (row.isOpen) picker.querySelector('.search-field').focus();
      return;
    }

    const menuToggle = event.target.closest('[data-workout-menu-toggle]');
    if (menuToggle) {
      const menu = [...root.querySelectorAll('[data-workout-menu]')]
        .find((item) => item.dataset.planId === menuToggle.dataset.planId);
      const willOpen = menu?.classList.contains('hidden');
      root.querySelectorAll('[data-workout-menu]').forEach((item) => item.classList.add('hidden'));
      root.querySelectorAll('[data-workout-menu-toggle]').forEach((item) => item.setAttribute('aria-expanded', 'false'));
      if (menu && willOpen) {
        menu.classList.remove('hidden');
        menuToggle.setAttribute('aria-expanded', 'true');
      }
      return;
    }

    const menuAction = event.target.closest('[data-workout-menu-action]');
    if (menuAction) {
      const menu = menuAction.closest('[data-workout-menu]');
      const plan = plans.find((item) => item.id === menu?.dataset.planId);
      menu?.classList.add('hidden');
      if (!plan) return;
      await runPlanAction(plan, menuAction.dataset.workoutMenuAction);
      return;
    }

    const planAction = event.target.closest('[data-plan-action]');
    if (planAction) {
      const plan = plans.find((item) => item.id === planAction.dataset.planId);
      if (!plan) return;
      await runPlanAction(plan, planAction.dataset.planAction);
      return;
    }

    if (event.target.closest('[data-cancel-plan]')) {
      editingPlanId = null;
      isEditingPlan = false;
      exerciseRows = [];
      outcomeRows = [];
      planName = '';
      planSection = 'select';
      render();
      return;
    }
    if (event.target.closest('[data-cancel-session]')) {
      const hasSets = sessionSets.some((sets) => sets.length > 0);
      if (hasSets && !window.confirm('Discard the workout in progress?')) return;
      clearHoldTimer();
      sessionPlan = null;
      sessionSets = [];
      completedExercises = [];
      sessionRecordedAt = null;
      activeExerciseIndex = 0;
      editingExerciseIndex = null;
      mode = 'plans';
      planSection = 'select';
      render();
      return;
    }

    const form = event.target.closest('#workoutPlanForm');
    if (form) return;
  });

  root.addEventListener('submit', async (event) => {
    if (event.target.id === 'workoutPlanForm') await savePlan(event);
    else if (event.target.id === 'workoutSessionForm') await saveSession(event);
    else if (event.target.id === 'workoutReviewForm') saveReview(event);
  });

  return {
    async render() {
      if (mode === 'session' && root.querySelector('#workoutSessionForm')) return;
      capturePlanFormValues();
      await refreshData();
      render();
    },
  };
}
