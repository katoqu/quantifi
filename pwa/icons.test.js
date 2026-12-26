import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { ICON_NAMES, icon } from './icons.js';

test('every icon renders an svg with currentColor and aria-hidden', () => {
  assert.ok(ICON_NAMES.length >= 10);
  for (const name of ICON_NAMES) {
    const svg = icon(name);
    assert.ok(svg.startsWith('<svg'), `${name} should render an svg`);
    assert.ok(svg.includes('stroke="currentColor"'), `${name} should inherit color`);
    assert.ok(svg.includes('aria-hidden="true"'), `${name} should be hidden from screen readers`);
    assert.ok(svg.includes('</svg>'), `${name} should be closed`);
  }
});

test('icon size is configurable', () => {
  assert.ok(icon('plus', 24).includes('width="24"'));
  assert.ok(icon('plus').includes('width="18"'));
});

test('unknown icon names throw', () => {
  assert.throws(() => icon('does-not-exist'), /Unknown icon/);
});

test('every icon referenced in app.js exists in the icon set', () => {
  const appSource = readFileSync(new URL('./app.js', import.meta.url), 'utf8');
  const used = new Set([...appSource.matchAll(/icon\('([a-z-]+)'/g)].map((match) => match[1]));
  assert.ok(used.size > 0, 'expected app.js to use icons');
  const missing = [...used].filter((name) => !ICON_NAMES.includes(name));
  assert.deepEqual(missing, [], `app.js uses unknown icons: ${missing.join(', ')}`);
});
