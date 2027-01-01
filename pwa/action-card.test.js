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

test('split layout: renders with layout modifier class', () => {
  const html = renderActionCard({
    layout: 'split',
    title: 'Test Recipe',
  });
  assert.match(html, /action-card--split-layout/);
});

test('split layout: renders title icon when titleIcon is set', () => {
  const html = renderActionCard({
    layout: 'split',
    titleIcon: 'play',
    title: 'Test Recipe',
  });
  assert.match(html, /action-card-title-icon/);
  assert.match(html, /<svg/);
});

test('split layout: renders title row with icon and title', () => {
  const html = renderActionCard({
    layout: 'split',
    titleIcon: 'play',
    title: 'Test Recipe',
    titleAction: { attributes: { 'data-open-recipe': '123' } },
  });
  assert.match(html, /action-card-title-row/);
  assert.match(html, /action-card-title-icon/);
  assert.match(html, /action-card-title-button/);
  assert.match(html, /data-open-recipe="123"/);
});

test('split layout: renders reusable details in the second row', () => {
  const html = renderActionCard({
    layout: 'split',
    title: 'A Very Long Book Title',
    details: ['Ursula K. Le Guin', 'Read', '★★★★★'],
  });
  assert.match(html, /action-card-details/);
  assert.match(html, /A Very Long Book Title/);
  assert.match(html, /Ursula K\. Le Guin/);
  assert.match(html, /Read/);
  assert.match(html, /★★★★★/);
  assert.match(html, /aria-hidden="true"> · <\/span>/);
});

test('split layout: renders inline actions in the title row', () => {
  const html = renderActionCard({
    layout: 'split',
    title: 'A Long Book Title',
    details: ['An Author', 'Read', '★★★★★'],
    tags: '<span class="recipe-tag">Fiction</span>',
    actions: '<button>Edit</button><button>Delete</button>',
    actionsPosition: 'inline',
  });
  assert.match(html, /action-card-title-actions/);
  assert.match(html, /<button>Edit<\/button><button>Delete<\/button>/);
  assert.doesNotMatch(html, /action-card-split-right/);
  const titleRowMatch = html.match(/action-card-title-row[\s\S]*?action-card-title-actions/);
  assert.ok(titleRowMatch, 'Inline actions should be in the title row');
});

test('split layout: renders split row with tags and actions', () => {
  const html = renderActionCard({
    layout: 'split',
    title: 'Test Recipe',
    tags: '<span class="recipe-tag">Quick</span>',
    actions: '<button>Edit</button>',
  });
  assert.match(html, /action-card-split-row/);
  assert.match(html, /action-card-split-left/);
  assert.match(html, /action-card-split-right/);
  assert.match(html, /Quick/);
  assert.match(html, /<button>Edit<\/button>/);
});

test('split layout: renders serving right-aligned in title row', () => {
  const html = renderActionCard({
    layout: 'split',
    title: 'Test Recipe',
    subtitle: '4 servings',
  });
  assert.match(html, /action-card-title-serving/);
  assert.match(html, /4 servings/);
  // Serving should appear in the title row
  const titleRowMatch = html.match(/action-card-title-row[\s\S]*?action-card-title-serving/);
  assert.ok(titleRowMatch, 'Serving should appear in title row');
});

test('split layout: renders tags vertically stacked in split-left', () => {
  const html = renderActionCard({
    layout: 'split',
    title: 'Test Recipe',
    tags: '<span class="recipe-tag">Quick</span><span class="recipe-tag">Dinner</span>',
    actions: '<button>Edit</button>',
  });
  assert.match(html, /action-card-split-left/);
  assert.match(html, /recipe-tag/);
  assert.match(html, /Quick/);
  assert.match(html, /Dinner/);
  // Tags should be in split-left, not in title row
  assert.doesNotMatch(html, /action-card-title-tags/);
});

test('split layout: tags trigger split row', () => {
  const html = renderActionCard({
    layout: 'split',
    title: 'Test Recipe',
    tags: '<span class="recipe-tag">Quick</span>',
  });
  assert.match(html, /action-card-split-row/);
  assert.match(html, /action-card-split-left/);
});

test('split layout: renders content below split row', () => {
  const html = renderActionCard({
    layout: 'split',
    title: 'Test Recipe',
    subtitle: '4 servings',
    content: '<p>Description text</p>',
  });
  assert.match(html, /action-card-content/);
  assert.match(html, /Description text/);
  // Content should appear after the split row
  const splitEnd = html.indexOf('action-card-split-row');
  const contentStart = html.indexOf('action-card-content');
  assert.ok(contentStart > splitEnd, 'Content should come after split row');
});

test('split layout: renders without split row when no tags or actions', () => {
  const html = renderActionCard({
    layout: 'split',
    title: 'Test Recipe',
    subtitle: '4 servings',
  });
  assert.doesNotMatch(html, /action-card-split-row/);
});

test('split layout: does not render chevron (icon serves as affordance)', () => {
  const html = renderActionCard({
    layout: 'split',
    titleIcon: 'play',
    title: 'Test Recipe',
    titleAction: { attributes: { 'data-open-recipe': '123' } },
  });
  assert.doesNotMatch(html, /title-button-chevron/);
  assert.match(html, /action-card-title-icon/);
});

test('default layout: renders titleIcon inside button and omits chevron', () => {
  const html = renderActionCard({
    title: 'Test Workout',
    titleIcon: 'play',
    titleAction: { attributes: { 'data-plan-action': 'start' } },
  });
  assert.match(html, /action-card-title-icon/);
  assert.match(html, /<svg/);
  assert.doesNotMatch(html, /title-button-chevron/);
  // Icon should be inside the button
  const buttonMatch = html.match(/action-card-title-button[\s\S]*?action-card-title-icon[\s\S]*?title-button-text/);
  assert.ok(buttonMatch, 'Icon should be inside the button before the title text');
});

test('default layout: renders titleIcon with non-clickable title', () => {
  const html = renderActionCard({
    title: 'Test',
    titleIcon: 'play',
  });
  assert.match(html, /action-card-title-icon/);
  assert.match(html, /action-card-title/);
  assert.doesNotMatch(html, /action-card-title-button/);
});

test('default layout: chevron still shown when no titleIcon', () => {
  const html = renderActionCard({
    title: 'Test',
    titleAction: { attributes: {} },
  });
  assert.match(html, /title-button-chevron/);
  assert.doesNotMatch(html, /action-card-title-icon/);
});

test('split layout: renders full card with all options', () => {
  const html = renderActionCard({
    layout: 'split',
    titleIcon: 'play',
    title: 'Pasta Carbonara',
    titleAction: { attributes: { 'data-open-recipe': 'recipe-1' } },
    subtitle: '4 servings',
    tags: '<span class="recipe-tag">Quick</span><span class="recipe-tag">Dinner</span>',
    actions: '<button class="secondary compact-icon-button">✎</button>',
    content: '<p>Creamy pasta with eggs and bacon.</p>',
    modifiers: ['recipe-card'],
  });
  assert.match(html, /action-card--split-layout/);
  assert.match(html, /recipe-card/);
  assert.match(html, /action-card-title-icon/);
  assert.match(html, /Pasta Carbonara/);
  assert.match(html, /data-open-recipe="recipe-1"/);
  assert.match(html, /action-card-title-serving/);
  assert.match(html, /4 servings/);
  assert.match(html, /action-card-split-left/);
  assert.match(html, /recipe-tag/);
  assert.match(html, /Quick/);
  assert.match(html, /Dinner/);
  assert.match(html, /action-card-split-right/);
  assert.match(html, /Creamy pasta/);
});
