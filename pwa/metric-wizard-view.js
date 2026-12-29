import {
  answersToFields,
  answerStep,
  createWizardState,
  currentStep,
  detailsInfo,
  goBack,
  setCategory,
  stepOptions,
  submitDetails,
  summarize,
  updateDetails,
  wizardPath,
} from './metric-wizard.js';
import { renderButton } from './ui-buttons.js';

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}[character]));

/**
 * Renders the new-metric wizard into a container element.
 *
 * Callbacks:
 * - onComplete(fields): the user clicked Save on the review step. fields
 *   contains everything createMetric needs (name, description, categoryId,
 *   unitName, metricKind, unitType, and strength fields where applicable).
 *   Validation happens in the callback; if it fails the wizard stays put.
 * - onSkip(fields): the user clicked "Skip to full form". fields contains
 *   whatever the wizard collected so far (possibly empty) so the caller can
 *   pre-fill the full form.
 * - onCancel(): the user abandoned the wizard.
 *
 * setData({ units, categories }) feeds the unit suggestions and the category
 * picker; call it whenever the wizard is (re)started.
 */
export function mountMetricWizard(container, { onComplete, onSkip, onCancel } = {}) {
  let state = createWizardState();
  let data = { units: [], categories: [] };
  let detailsError = '';

  function progressHtml() {
    const path = wizardPath(state);
    const index = path.indexOf(state.stepId);
    return `<p class="muted-text wizard-progress">Step ${index + 1} of ${path.length}</p>`;
  }

  function navButtonsHtml({ primaryLabel = null, primaryAttr = '' } = {}) {
    const path = wizardPath(state);
    const index = path.indexOf(state.stepId);
    return `<div class="wizard-nav">
      ${index > 0 ? renderButton({ label: '← Back', variant: 'secondary', attributes: { 'data-wizard-back': true } }) : ''}
      ${primaryLabel ? renderButton({ label: primaryLabel, variant: 'primary', attributes: { [primaryAttr]: true } }) : ''}
      ${renderButton({ label: 'Skip to full form', variant: 'secondary', attributes: { 'data-wizard-skip': true } })}
      ${renderButton({ label: 'Cancel', variant: 'secondary', attributes: { 'data-wizard-cancel': true } })}
    </div>`;
  }

  function renderOptions(step) {
    const options = stepOptions(state);
    const keptAnswer = state.answers[step.id];
    container.innerHTML = `
      <div class="metric-wizard">
        ${progressHtml()}
        <h3 class="wizard-question">${escapeHtml(step.question)}</h3>
        <div class="wizard-options">
          ${options.map((option) => `
            <button type="button"
              class="wizard-option${keptAnswer === option.id ? ' wizard-option--selected' : ''}"
              data-wizard-option="${escapeHtml(option.id)}">
              <span class="wizard-option-title">${escapeHtml(option.title)}</span>
              <span class="wizard-option-description">${escapeHtml(option.description)}</span>
            </button>
          `).join('')}
        </div>
        ${navButtonsHtml()}
      </div>
    `;
  }

  function renderDetails() {
    const info = detailsInfo(state);
    const details = state.details;
    let unitHtml = '';
    if (info.unitMode === 'select') {
      unitHtml = `
        <label>${escapeHtml(info.unitLabel)}
          <select data-wizard-unit>
            ${info.unitOptions.map((unit) => `
              <option value="${escapeHtml(unit)}"${details.unit === unit ? ' selected' : ''}>${escapeHtml(unit)}</option>
            `).join('')}
          </select>
        </label>`;
    } else if (info.unitMode === 'text') {
      unitHtml = `
        <label>${escapeHtml(info.unitLabel)}
          <input type="text" data-wizard-unit list="wizardUnitDatalist"
            placeholder="${escapeHtml(info.unitPlaceholder || '')}" value="${escapeHtml(details.unit)}" />
          <datalist id="wizardUnitDatalist">
            ${data.units.map((unit) => `<option value="${escapeHtml(unit)}"></option>`).join('')}
          </datalist>
        </label>`;
    }
    container.innerHTML = `
      <div class="metric-wizard">
        ${progressHtml()}
        <h3 class="wizard-question">${escapeHtml(info.question)}</h3>
        <div class="wizard-details">
          <label>Name
            <input type="text" data-wizard-name
              placeholder="${escapeHtml(info.namePlaceholder)}" value="${escapeHtml(details.name)}" />
          </label>
          ${unitHtml}
          <label>Description (optional)
            <input type="text" data-wizard-description
              placeholder="${escapeHtml(info.descriptionPlaceholder || '')}" value="${escapeHtml(details.description)}" />
          </label>
          ${detailsError ? `<p class="wizard-error">${escapeHtml(detailsError)}</p>` : ''}
        </div>
        ${navButtonsHtml({ primaryLabel: 'Continue', primaryAttr: 'data-wizard-continue' })}
      </div>
    `;
  }

  function renderReview() {
    const rows = summarize(state);
    container.innerHTML = `
      <div class="metric-wizard">
        ${progressHtml()}
        <h3 class="wizard-question">Review your metric</h3>
        <dl class="wizard-review">
          ${rows.map((row) => `
            <div class="wizard-review-row">
              <dt>${escapeHtml(row.label)}</dt>
              <dd>${escapeHtml(row.value)}</dd>
            </div>
          `).join('')}
        </dl>
        <label>Category (optional)
          <select data-wizard-category>
            <option value="">No category</option>
            ${data.categories.map((category) => `
              <option value="${escapeHtml(category.id)}"${state.categoryId === category.id ? ' selected' : ''}>${escapeHtml(category.name)}</option>
            `).join('')}
          </select>
        </label>
        ${navButtonsHtml({ primaryLabel: 'Save metric', primaryAttr: 'data-wizard-save' })}
      </div>
    `;
  }

  function render() {
    const step = currentStep(state);
    if (!step) return;
    if (step.input) renderDetails();
    else if (step.review) renderReview();
    else renderOptions(step);
  }

  function handleClick(event) {
    const optionButton = event.target.closest('[data-wizard-option]');
    if (optionButton) {
      state = answerStep(state, optionButton.dataset.wizardOption);
      render();
      return;
    }
    if (event.target.closest('[data-wizard-back]')) {
      state = goBack(state);
      detailsError = '';
      render();
      return;
    }
    if (event.target.closest('[data-wizard-continue]')) {
      const next = submitDetails(state, {
        name: container.querySelector('[data-wizard-name]')?.value ?? state.details.name,
        unit: container.querySelector('[data-wizard-unit]')?.value ?? state.details.unit,
        description: container.querySelector('[data-wizard-description]')?.value ?? state.details.description,
      });
      if (next.stepId === state.stepId) {
        detailsError = 'Please enter a name.';
        state = updateDetails(state, {
          name: container.querySelector('[data-wizard-name]')?.value ?? '',
          unit: container.querySelector('[data-wizard-unit]')?.value ?? '',
          description: container.querySelector('[data-wizard-description]')?.value ?? '',
        });
        render();
        return;
      }
      detailsError = '';
      state = next;
      render();
      return;
    }
    if (event.target.closest('[data-wizard-save]')) {
      onComplete?.(answersToFields(state));
      return;
    }
    if (event.target.closest('[data-wizard-skip]')) {
      onSkip?.(answersToFields(state));
      return;
    }
    if (event.target.closest('[data-wizard-cancel]')) {
      onCancel?.();
    }
  }

  function handleInput(event) {
    const target = event.target;
    if (target.tagName === 'SELECT') return;
    if (target.matches('[data-wizard-name]')) state = updateDetails(state, { name: target.value });
    else if (target.matches('[data-wizard-unit]')) state = updateDetails(state, { unit: target.value });
    else if (target.matches('[data-wizard-description]')) state = updateDetails(state, { description: target.value });
  }

  function handleChange(event) {
    const target = event.target;
    if (target.matches('select[data-wizard-unit]')) state = updateDetails(state, { unit: target.value });
    else if (target.matches('[data-wizard-category]')) state = setCategory(state, target.value);
  }

  container.addEventListener('click', handleClick);
  container.addEventListener('input', handleInput);
  container.addEventListener('change', handleChange);
  render();

  return {
    setData(newData) {
      data = { ...data, ...newData };
      render();
    },
    reset() {
      state = createWizardState();
      detailsError = '';
      render();
    },
    destroy() {
      container.removeEventListener('click', handleClick);
      container.removeEventListener('input', handleInput);
      container.removeEventListener('change', handleChange);
      container.innerHTML = '';
    },
  };
}
