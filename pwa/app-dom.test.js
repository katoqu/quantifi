import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const appSource = readFileSync(new URL('./app.js', import.meta.url), 'utf8');
const htmlSource = readFileSync(new URL('./index.html', import.meta.url), 'utf8');

test('every document-level #id referenced in app.js exists in index.html', () => {
  // Matches document.querySelector('#id') and document.querySelector('#id ...')
  // so descendant selectors are checked by their leading id as well.
  const referenced = new Set(
    [...appSource.matchAll(/document\.querySelector\('#([A-Za-z0-9_-]+)/g)]
      .map((match) => match[1]),
  );
  const defined = new Set(
    [...htmlSource.matchAll(/id="([^"]+)"/g)].map((match) => match[1]),
  );
  const missing = [...referenced].filter((id) => !defined.has(id));
  assert.deepEqual(
    missing,
    [],
    `app.js references element ids missing from index.html: ${missing.join(', ')}`,
  );
});

test('the metric form strength fields exist exactly once each', () => {
  // Guard against duplicate ids, which make querySelector silently pick the wrong element.
  for (const id of ['metricForm', 'metricKind', 'metricUnitField', 'metricTypeField', 'strengthMeasureField', 'strengthLoadRoleField', 'strengthLoadRole', 'strengthUnitField', 'strengthUnit', 'strengthPrimaryField', 'strengthPrimary']) {
    const occurrences = htmlSource.split(`id="${id}"`).length - 1;
    assert.equal(occurrences, 1, `Expected exactly one #${id} in index.html, found ${occurrences}`);
  }
});

test('every form info button has exactly one tooltip', () => {
  const buttons = htmlSource.split('class="form-info-button"').length - 1;
  const tooltips = htmlSource.split('class="form-info-tooltip"').length - 1;
  assert.ok(buttons > 0, 'Expected at least one form info button');
  assert.equal(buttons, tooltips, 'Each info button needs exactly one tooltip');
});
