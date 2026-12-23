import {
  formatNutrientValue,
  filterNutritionDaysForPeriod,
  getNutritionPreviewRecords,
  NUTRIENTS,
  NUTRITION_TARGET_TYPES,
  formatNutritionTarget,
  parseNutritionImportJson,
} from './nutrition.js';
import { generateNutritionSvgChart } from './chart.js';

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&#39;',
}[character]));

const localDateString = (date = new Date()) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

export function mountNutritionView(root, {
  listNutritionDays,
  saveNutritionDay,
  listNutritionTargets,
  saveNutritionTarget,
  onDataChanged,
  onVisibilityChanged,
  incrementUnsavedCount,
}) {
  const element = (id) => root.querySelector(`#${id}`) || document.getElementById(id);
  const visibilityKey = 'quantifi-nutrition-visible-nutrients';
  const migrationKey = 'quantifi-nutrition-vegetables-visible-migrated';
  let pendingImport = null;
  let activePeriod = 'Month';
  let chartDays = [];
  let chartTargets = [];
  let visibleNutrients = loadVisibility();

  function loadVisibility() {
    const saved = localStorage.getItem(visibilityKey);
    if (!saved) {
      localStorage.setItem(migrationKey, 'true');
      return new Set(NUTRIENTS.map((nutrient) => nutrient.id));
    }
    try {
      const parsed = JSON.parse(saved);
      if (!Array.isArray(parsed)) throw new Error();
      const visible = new Set(parsed.filter((id) => NUTRIENTS.some((nutrient) => nutrient.id === id)));
      if (localStorage.getItem(migrationKey) !== 'true') {
        visible.add('vegetables');
        localStorage.setItem(visibilityKey, JSON.stringify([...visible]));
        localStorage.setItem(migrationKey, 'true');
      }
      return visible;
    } catch {
      return new Set(NUTRIENTS.map((nutrient) => nutrient.id));
    }
  }

  function setSection(section) {
    const isTrends = section === 'trends';
    const isMore = section === 'more';
    const isTargets = section === 'targets';
    const isHistory = section === 'history';
    const isAdd = section === 'add';
    element('nutritionTrendsHome')?.classList.toggle('hidden', !isTrends);
    element('nutritionAddSection')?.classList.toggle('hidden', !isAdd);
    element('nutritionMoreSection')?.classList.toggle('hidden', !(isMore || isTargets || isHistory));
    element('nutritionFlowBack')?.classList.toggle('hidden', isTrends);
    element('nutritionMoreChooser')?.closest('.panel')?.classList.toggle('hidden', !isMore);
    element('nutritionTargetsSection')?.classList.toggle('hidden', !isTargets);
    element('nutritionHistorySection')?.classList.toggle('hidden', !isHistory);
  }

  function setAddMode(mode) {
    element('nutritionImportSection')?.classList.toggle('hidden', mode !== 'import');
    element('nutritionManualSection')?.classList.toggle('hidden', mode !== 'manual');
  }

  function formatDate(date) {
    return new Date(`${date}T12:00:00`).toLocaleDateString(undefined, {
      year: 'numeric', month: 'short', day: 'numeric',
    });
  }

  function appendValues(container, values, nutrientIds = null) {
    NUTRIENTS.filter((nutrient) => !nutrientIds || nutrientIds.has(nutrient.id)).forEach((nutrient) => {
      const value = values[nutrient.id];
      if (value === null || value === undefined) return;
      const item = document.createElement('span');
      item.className = 'nutrition-value';
      item.textContent = `${nutrient.label}: ${formatNutrientValue(value, nutrient)}`;
      container.append(item);
    });
  }

  function initializeForms() {
    const values = element('nutritionValueFields');
    values.replaceChildren();
    NUTRIENTS.forEach((nutrient) => {
      const label = document.createElement('label');
      label.textContent = `${nutrient.label} (${nutrient.unit})`;
      const input = document.createElement('input');
      input.id = `nutrition-${nutrient.id}`;
      input.type = 'number';
      input.min = '0';
      input.step = nutrient.decimals ? 'any' : '1';
      input.inputMode = 'decimal';
      input.placeholder = 'Unknown';
      input.autocomplete = 'off';
      label.append(input);
      values.append(label);
    });
    const nutrientSelect = element('nutritionTargetNutrient');
    nutrientSelect.innerHTML = NUTRIENTS.map((nutrient) =>
      `<option value="${nutrient.id}">${nutrient.label} (${nutrient.unit})</option>`).join('');
    element('nutritionTargetEffectiveFrom').value = localDateString();
    updateTargetFields();
  }

  function updateTargetFields() {
    const type = element('nutritionTargetType').value;
    const nutrient = NUTRIENTS.find((item) => item.id === element('nutritionTargetNutrient').value);
    const range = type === 'range';
    element('nutritionTargetRangeFields').classList.toggle('hidden', !range);
    element('nutritionTargetSingleValueField').classList.toggle('hidden', range);
    element('nutritionTargetValue').required = !range;
    element('nutritionTargetMinValue').required = range;
    element('nutritionTargetMaxValue').required = range;
    const typeLabel = NUTRITION_TARGET_TYPES.find((item) => item.id === type)?.label || 'Target';
    element('nutritionTargetSingleValueLabel').textContent = `${typeLabel} (${nutrient?.unit || ''})`;
  }

  function resetTargetForm() {
    element('nutritionTargetForm').reset();
    element('nutritionTargetEffectiveFrom').value = localDateString();
    element('nutritionTargetFormHeading').textContent = 'Add or change a target';
    updateTargetFields();
  }

  function renderTrends(days, targets) {
    element('nutritionPeriodControl').querySelectorAll('.segment').forEach((button) => {
      const active = button.dataset.period === activePeriod;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', String(active));
    });
    element('nutritionChartContainer').innerHTML = generateNutritionSvgChart(
      filterNutritionDaysForPeriod(days, activePeriod),
      targets
    );
  }

  async function render() {
    const [days, targets] = await Promise.all([listNutritionDays(), listNutritionTargets()]);
    chartDays = days;
    chartTargets = targets;
    renderTrends(days, targets);
    await renderTargets(targets);
    renderHistory(days);
    renderVisibility();
  }

  async function renderTargets(targets) {
    const current = element('nutritionCurrentTargets');
    const history = element('nutritionTargetHistory');
    current.replaceChildren();
    history.replaceChildren();
    const effective = new Map();
    targets.filter((target) => target.effectiveFrom <= localDateString())
      .sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom))
      .forEach((target) => effective.set(target.nutrientId, target));
    NUTRIENTS.forEach((nutrient) => {
      const target = effective.get(nutrient.id);
      const card = document.createElement('article');
      card.className = 'nutrition-target-row';
      card.innerHTML = `<div class="nutrition-record-heading"><h4>${escapeHtml(nutrient.label)}</h4>${target ? '<button type="button" class="secondary" data-edit-nutrition-target="' + target.id + '">Edit</button>' : ''}</div>
        <p class="${target ? 'nutrition-target-value' : 'nutrition-target-value muted-text'}">${target ? escapeHtml(formatNutritionTarget(target, nutrient)) : 'No target set'}</p>`;
      current.append(card);
    });
    if (!targets.length) history.innerHTML = '<p class="muted-text">No target history yet.</p>';
    targets.slice().sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom)).forEach((target) => {
      const nutrient = NUTRIENTS.find((item) => item.id === target.nutrientId);
      const card = document.createElement('article');
      card.className = 'nutrition-record';
      card.innerHTML = `<div class="nutrition-record-heading"><h4>${escapeHtml(nutrient?.label)} · ${escapeHtml(formatDate(target.effectiveFrom))}</h4><button type="button" class="secondary" data-edit-nutrition-target="${target.id}">Edit</button></div><p class="muted-text">${escapeHtml(formatNutritionTarget(target, nutrient))}</p>${target.note ? `<p>${escapeHtml(target.note)}</p>` : ''}`;
      history.append(card);
    });
  }

  function renderHistory(days) {
    const container = element('nutritionHistory');
    container.replaceChildren();
    if (!days.length) {
      container.innerHTML = '<p class="muted-text">No nutrition days yet.</p>';
      return;
    }
    days.forEach((day) => {
      const card = document.createElement('article');
      card.className = 'nutrition-record';
      card.innerHTML = `<div class="nutrition-record-heading"><h4>${escapeHtml(formatDate(day.date))}</h4><button type="button" class="secondary" data-edit-nutrition-date="${day.date}">Edit</button></div><div class="nutrition-values"></div>`;
      appendValues(card.querySelector('.nutrition-values'), day.values, visibleNutrients);
      container.append(card);
    });
  }

  function renderVisibility() {
    const container = element('nutritionVisibilitySettings');
    container.replaceChildren();
    NUTRIENTS.forEach((nutrient) => {
      const label = document.createElement('label');
      label.className = 'checkbox-label nutrition-visibility-option';
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.checked = visibleNutrients.has(nutrient.id);
      checkbox.dataset.nutrientId = nutrient.id;
      label.append(checkbox, document.createTextNode(nutrient.label));
      container.append(label);
    });
  }

  initializeForms();
  element('nutritionDate').value = localDateString();

  element('nutritionImportChip')?.addEventListener('click', () => { setSection('add'); setAddMode('import'); });
  element('nutritionMoreChip')?.addEventListener('click', () => setSection('more'));
  element('nutritionManualChip')?.addEventListener('click', () => { setSection('add'); setAddMode('manual'); });
  element('nutritionTargetsChip')?.addEventListener('click', () => setSection('targets'));
  element('nutritionHistoryChip')?.addEventListener('click', () => setSection('history'));
  element('nutritionFlowBack')?.addEventListener('click', () => setSection('trends'));
  element('nutritionPeriodControl').addEventListener('click', (event) => {
    const button = event.target.closest('.segment');
    if (!button) return;
    activePeriod = button.dataset.period;
    renderTrends(chartDays, chartTargets);
  });

  element('nutritionTargetType').addEventListener('change', updateTargetFields);
  element('nutritionTargetNutrient').addEventListener('change', updateTargetFields);
  element('nutritionTargetClearButton').addEventListener('click', resetTargetForm);
  element('nutritionImportButton').addEventListener('click', () => element('nutritionImportFile').click());
  element('nutritionReviewJsonButton').addEventListener('click', async () => {
    try {
      pendingImport = parseNutritionImportJson(element('nutritionJsonInput').value);
      await showImportPreview();
    } catch (error) {
      window.alert(error.message);
    }
  });
  element('nutritionImportFile').addEventListener('change', async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      pendingImport = parseNutritionImportJson(await file.text());
      await showImportPreview();
    } catch (error) {
      event.target.value = '';
      window.alert(error.message);
    }
  });
  element('nutritionConfirmImport').addEventListener('click', async () => {
    if (!pendingImport) return;
    for (const record of pendingImport.records) await saveNutritionDay(record);
    incrementUnsavedCount(pendingImport.records.length);
    pendingImport = null;
    element('nutritionImportPreview').classList.add('hidden');
    element('nutritionJsonInput').value = '';
    await onDataChanged();
  });
  element('nutritionCancelImport').addEventListener('click', () => {
    pendingImport = null;
    element('nutritionImportPreview').classList.add('hidden');
  });
  element('nutritionHistory').addEventListener('click', async (event) => {
    const button = event.target.closest('[data-edit-nutrition-date]');
    if (!button) return;
    const day = (await listNutritionDays()).find((item) => item.date === button.dataset.editNutritionDate);
    if (!day) return;
    setSection('add');
    setAddMode('manual');
    element('nutritionDate').value = day.date;
    NUTRIENTS.forEach((nutrient) => {
      element('nutritionValueFields').querySelector(`#nutrition-${nutrient.id}`).value = day.values[nutrient.id] ?? '';
    });
  });
  [element('nutritionHistory'), element('nutritionTargetHistory'), element('nutritionCurrentTargets')].forEach((container) => {
    container?.addEventListener('click', async (event) => {
      const button = event.target.closest('[data-edit-nutrition-target]');
      if (!button) return;
      const target = (await listNutritionTargets()).find((item) => item.id === button.dataset.editNutritionTarget);
      if (!target) return;
      setSection('targets');
      element('nutritionTargetNutrient').value = target.nutrientId;
      element('nutritionTargetType').value = target.type;
      element('nutritionTargetValue').value = target.value ?? '';
      element('nutritionTargetMinValue').value = target.minValue ?? '';
      element('nutritionTargetMaxValue').value = target.maxValue ?? '';
      element('nutritionTargetEffectiveFrom').value = target.effectiveFrom;
      element('nutritionTargetNote').value = target.note || '';
      updateTargetFields();
    });
  });
  element('nutritionTargetForm').addEventListener('submit', async (event) => {
    event.preventEvent?.();
    event.preventDefault();
    const type = element('nutritionTargetType').value;
    await saveNutritionTarget({
      nutrientId: element('nutritionTargetNutrient').value,
      type,
      value: type === 'range' ? null : Number(element('nutritionTargetValue').value),
      minValue: type === 'range' ? Number(element('nutritionTargetMinValue').value) : null,
      maxValue: type === 'range' ? Number(element('nutritionTargetMaxValue').value) : null,
      effectiveFrom: element('nutritionTargetEffectiveFrom').value,
      note: element('nutritionTargetNote').value,
    });
    incrementUnsavedCount();
    resetTargetForm();
    await onDataChanged();
  });

  element('nutritionDayForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const values = {};
    NUTRIENTS.forEach((nutrient) => {
      const input = element('nutritionValueFields').querySelector(`#nutrition-${nutrient.id}`);
      values[nutrient.id] = input.value.trim() ? Number(input.value) : null;
    });
    await saveNutritionDay({ date: element('nutritionDate').value, values });
    incrementUnsavedCount();
    await onDataChanged();
  });

  element('nutritionVisibilitySettings').addEventListener('change', (event) => {
    const checkbox = event.target.closest('input[data-nutrient-id]');
    if (!checkbox) return;
    checkbox.checked ? visibleNutrients.add(checkbox.dataset.nutrientId) : visibleNutrients.delete(checkbox.dataset.nutrientId);
    localStorage.setItem(visibilityKey, JSON.stringify([...visibleNutrients]));
    onVisibilityChanged?.();
  });

  async function showImportPreview() {
    if (!pendingImport) return;
    setSection('add');
    setAddMode('import');
    const preview = getNutritionPreviewRecords(pendingImport.records);
    const records = element('nutritionImportRecords');
    records.replaceChildren();
    preview.records.forEach((record) => {
      const card = document.createElement('article');
      card.className = 'nutrition-record';
      card.innerHTML = `<h4>${escapeHtml(formatDate(record.date))}</h4><div class="nutrition-values"></div>`;
      appendValues(card.querySelector('.nutrition-values'), record.values);
      records.append(card);
    });
    element('nutritionImportSummary').textContent = `${preview.totalCount} day${preview.totalCount === 1 ? '' : 's'} ready to import.`;
    element('nutritionImportPreview').classList.remove('hidden');
  }

  return { render, setSection, setAddMode, initializeForms };
}
