import assert from 'node:assert/strict';
import test from 'node:test';

import { icon } from './icons.js';
import { renderMetricPicker, setMetricPickerOpen } from './metric-picker.js';

function classList() {
  const classes = new Set();
  return {
    contains: (name) => classes.has(name),
    toggle: (name, enabled) => enabled ? classes.add(name) : classes.delete(name),
  };
}

function fakeElement(tagName) {
  return {
    tagName,
    children: [],
    dataset: {},
    attributes: {},
    className: '',
    classList: classList(),
    setAttribute(name, value) { this.attributes[name] = value; },
    append(child) { this.children.push(child); },
    replaceChildren() { this.children = []; },
    querySelector: () => null,
  };
}

test('opens and closes the metric search picker', () => {
  const pickerContainer = { classList: classList() };
  const suggestionsContainer = { classList: classList() };
  const chip = { setAttribute: (name, value) => { chip[name] = value; } };
  const selectedContainer = { querySelector: () => chip };
  const searchInput = { setAttribute: (name, value) => { searchInput[name] = value; } };

  setMetricPickerOpen(false, suggestionsContainer, searchInput, null, pickerContainer, selectedContainer);
  assert.equal(pickerContainer.classList.contains('is-open'), false);
  assert.equal(suggestionsContainer.classList.contains('hidden'), true);

  setMetricPickerOpen(true, suggestionsContainer, searchInput, null, pickerContainer, selectedContainer);
  assert.equal(pickerContainer.classList.contains('is-open'), true);
  assert.equal(suggestionsContainer.classList.contains('hidden'), false);
  assert.equal(searchInput['aria-expanded'], 'true');
  assert.equal(chip['aria-expanded'], 'true');

  setMetricPickerOpen(false, suggestionsContainer, searchInput, null, pickerContainer, selectedContainer);
  assert.equal(pickerContainer.classList.contains('is-open'), false);
  assert.equal(suggestionsContainer.classList.contains('hidden'), true);
  assert.equal(searchInput['aria-expanded'], 'false');
  assert.equal(chip['aria-expanded'], 'false');
});

test('renders a custom placeholder for comparison metric pickers', () => {
  Object.defineProperty(globalThis, 'document', {
    value: { createElement: (tagName) => fakeElement(tagName) },
    configurable: true,
  });
  try {
    const selectedContainer = fakeElement('div');
    renderMetricPicker({
      selectedContainer,
      pickerContainer: fakeElement('div'),
      suggestionsContainer: fakeElement('div'),
      searchInput: { value: '', setAttribute() {} },
      clearButton: fakeElement('button'),
      metrics: [],
      categories: [],
      selectedMetric: null,
      isOpen: false,
      placeholderText: 'Compare with',
    });
    const placeholder = selectedContainer.children[0];
    assert.equal(placeholder.className, 'selected-metric-chip selected-metric-placeholder');
    assert.equal(placeholder.textContent, 'Compare with');
  } finally {
    delete globalThis.document;
  }
});

test('renders picker actions as svg icons from the standard icon set', () => {
  Object.defineProperty(globalThis, 'document', {
    value: { createElement: (tagName) => fakeElement(tagName) },
    configurable: true,
  });
  try {
    const selectedContainer = fakeElement('div');
    renderMetricPicker({
      selectedContainer,
      pickerContainer: fakeElement('div'),
      suggestionsContainer: fakeElement('div'),
      searchInput: { value: '', setAttribute() {} },
      clearButton: fakeElement('button'),
      metrics: [],
      categories: [],
      selectedMetric: { id: 'm1', name: 'Mood' },
      isOpen: false,
      actions: [
        { action: 'settings', metricId: 'm1', icon: 'pencil', title: 'Edit metric' },
        { action: 'stats', metricId: 'm1', icon: 'chart', title: 'View stats' },
      ],
    });
    const actionButtons = selectedContainer.children.filter((child) => child.dataset.addMetricAction);
    assert.equal(actionButtons.length, 2);
    assert.equal(actionButtons[0].innerHTML, icon('pencil'));
    assert.equal(actionButtons[1].innerHTML, icon('chart'));
    assert.equal(actionButtons[0].dataset.metricId, 'm1');
    assert.equal(actionButtons[0].title, 'Edit metric');
    assert.equal(actionButtons[0].attributes['aria-label'], 'Edit metric');
    assert.equal(actionButtons[0].className.includes('card-pill'), true);
  } finally {
    delete globalThis.document;
  }
});
