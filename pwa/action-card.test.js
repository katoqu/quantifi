import test from 'node:test';
import assert from 'node:assert/strict';
import { renderActionCard } from './action-card.js';

test('renders minimal card with only title', () => {
  const html = renderActionCard({ title: 'Test Card' });
  assert.match(html, /class="action-card"/);
  assert.match(html, /action-card-title/);
  assert.match(html, /Test Card/);
  assert.doesNotMatch(html, /action-card-badge/);
  assert.doesNotMatch(html, /action-card-subtitle/);
  assert.doesNotMatch(html, /action-card-meta/);
  assert.doesNotMatch(html, /action-card-actions/);
  assert.doesNotMatch(html, /action-card-content/);
});

test('renders card with badge', () => {
  const html = renderActionCard({ title: 'Test', badge: 'Fitness' });
  assert.match(html, /action-card-badge/);
  assert.match(html, /Fitness/);
});

test('renders card with badge variant', () => {
  const html = renderActionCard({ title: 'Test', badge: 'Nutrition', badgeVariant: 'nutrition' });
  assert.match(html, /action-card-badge--nutrition/);
});

test('renders card with subtitle', () => {
  const html = renderActionCard({ title: 'Test', subtitle: '4 servings' });
  assert.match(html, /action-card-subtitle/);
  assert.match(html, /4 servings/);
});

test('renders card with meta', () => {
  const html = renderActionCard({
    title: 'Test',
    meta: { value: '80 kg', secondary: '5 reps', date: '15 Jan' },
  });
  assert.match(html, /action-card-meta/);
  assert.match(html, /action-card-meta-value/);
  assert.match(html, /80 kg/);
  assert.match(html, /action-card-meta-secondary/);
  assert.match(html, /5 reps/);
  assert.match(html, /action-card-meta-date/);
  assert.match(html, /15 Jan/);
});

test('renders card with partial meta', () => {
  const html = renderActionCard({
    title: 'Test',
    meta: { value: '80 kg' },
  });
  assert.match(html, /action-card-meta-value/);
  assert.match(html, /80 kg/);
  assert.doesNotMatch(html, /action-card-meta-secondary/);
  assert.doesNotMatch(html, /action-card-meta-date/);
});

test('renders clickable title button with chevron by default', () => {
  const html = renderActionCard({
    title: 'Test Recipe',
    titleAction: { attributes: { 'data-open-recipe': '123' } },
  });
  assert.match(html, /action-card-title-button/);
  assert.match(html, /data-open-recipe="123"/);
  assert.match(html, /title-button-text/);
  assert.match(html, /Test Recipe/);
  assert.match(html, /title-button-chevron/);
  assert.match(html, /›/);
});

test('renders clickable title button without chevron when disabled', () => {
  const html = renderActionCard({
    title: 'Test',
    titleAction: { attributes: {}, chevron: false },
  });
  assert.doesNotMatch(html, /title-button-chevron/);
});

test('renders disabled title button', () => {
  const html = renderActionCard({
    title: 'Test',
    titleAction: { attributes: { 'data-plan-action': 'start' }, disabled: true },
  });
  assert.match(html, /disabled/);
});

test('renders actions inline in header', () => {
  const html = renderActionCard({
    title: 'Test',
    actions: '<button>Edit</button>',
    actionsPosition: 'inline',
  });
  assert.match(html, /action-card-header--inline-actions/);
  // Actions should appear inside the header
  const headerMatch = html.match(/<div class="action-card-header[^"]*"[\s\S]*?<\/div>\s*<div class="action-card-actions">/);
  assert.ok(headerMatch, 'Actions should be inside header for inline position');
});

test('renders actions at bottom by default', () => {
  const html = renderActionCard({
    title: 'Test',
    actions: '<button>Edit</button>',
  });
  assert.doesNotMatch(html, /action-card-header--inline-actions/);
  // Actions should appear after content
  const contentEnd = html.indexOf('action-card-content');
  const actionsStart = html.indexOf('action-card-actions');
  if (contentEnd !== -1) {
    assert.ok(actionsStart > contentEnd, 'Bottom actions should come after content');
  }
});

test('renders content area', () => {
  const html = renderActionCard({
    title: 'Test',
    content: '<p>Some content</p>',
  });
  assert.match(html, /action-card-content/);
  assert.match(html, /Some content/);
});

test('renders card with modifiers', () => {
  const html = renderActionCard({
    title: 'Test',
    modifiers: ['recipe-card', 'special'],
  });
  assert.match(html, /class="action-card recipe-card special"/);
});

test('renders card with custom attributes', () => {
  const html = renderActionCard({
    title: 'Test',
    attributes: { 'data-metric-id': 'abc123' },
  });
  assert.match(html, /data-metric-id="abc123"/);
});

test('renders card with custom tag', () => {
  const html = renderActionCard({
    title: 'Test',
    tag: 'div',
  });
  assert.match(html, /^<div class="action-card"/);
  assert.match(html, /<\/div>$/);
});

test('escapes HTML in title', () => {
  const html = renderActionCard({ title: '<script>alert("xss")</script>' });
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /&lt;script&gt;/);
});

test('escapes HTML in subtitle', () => {
  const html = renderActionCard({ title: 'Test', subtitle: '<b>bold</b>' });
  assert.doesNotMatch(html, /<b>bold<\/b>/);
  assert.match(html, /&lt;b&gt;/);
});

test('escapes HTML in badge', () => {
  const html = renderActionCard({ title: 'Test', badge: '<img src=x>' });
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /&lt;img/);
});

test('escapes HTML in meta values', () => {
  const html = renderActionCard({
    title: 'Test',
    meta: { value: '<script>' },
  });
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /&lt;script&gt;/);
});

test('does not escape actions HTML (trusted content)', () => {
  const html = renderActionCard({
    title: 'Test',
    actions: '<button class="primary">Click</button>',
  });
  assert.match(html, /<button class="primary">Click<\/button>/);
});

test('does not escape content HTML (trusted content)', () => {
  const html = renderActionCard({
    title: 'Test',
    content: '<div class="sparkline"><svg></svg></div>',
  });
  assert.match(html, /<div class="sparkline">/);
});

test('renders full card with all options', () => {
  const html = renderActionCard({
    badge: 'Nutrition',
    badgeVariant: 'nutrition',
    title: 'Daily Calories',
    subtitle: 'Target: 2000 kcal',
    meta: { value: '1850', date: '15 Jan' },
    actions: '<button class="card-pill">+</button>',
    actionsPosition: 'bottom',
    content: '<div class="sparkline">...</div>',
    modifiers: ['nutrition-card'],
    attributes: { 'data-metric-id': 'cal-001' },
  });
  assert.match(html, /action-card-badge--nutrition/);
  assert.match(html, /Daily Calories/);
  assert.match(html, /Target: 2000 kcal/);
  assert.match(html, /action-card-meta-value/);
  assert.match(html, /1850/);
  assert.match(html, /action-card-content/);
  assert.match(html, /sparkline/);
  assert.match(html, /action-card-actions/);
  assert.match(html, /nutrition-card/);
  assert.match(html, /data-metric-id="cal-001"/);
});

test('inline actions replace meta in header', () => {
  const html = renderActionCard({
    title: 'Test',
    meta: { value: '80 kg' },
    actions: '<button>Edit</button>',
    actionsPosition: 'inline',
  });
  // When actions are inline, meta should NOT be rendered
  assert.doesNotMatch(html, /action-card-meta/);
  assert.match(html, /action-card-header--inline-actions/);
});

test('renders title as span when no titleAction', () => {
  const html = renderActionCard({ title: 'Plain Title' });
  assert.match(html, /<span class="action-card-title">Plain Title<\/span>/);
  assert.doesNotMatch(html, /action-card-title-button/);
});
