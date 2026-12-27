import assert from 'node:assert/strict';
import test from 'node:test';

import {
  DEFAULT_HOLD_TIMER_SETTINGS,
  HOLD_TIMER_SETTING_FIELDS,
  HOLD_TIMER_SETTINGS_KEY,
  acquireHoldWakeLock,
  formatHoldTimerClock,
  getHoldTimerDisplay,
  hasHoldTimerCompleted,
  loadHoldTimerSettings,
  mountHoldTimerSettings,
  normalizeHoldTimerSettings,
  parseHoldTargetMs,
  playHoldCompletionBeep,
  primeHoldTimerAudio,
  releaseHoldWakeLock,
  saveHoldTimerSettings,
  vibrateHoldCompletion,
} from './hold-timer.js';

function createStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: (key) => data.delete(key),
  };
}

test('formats hold timer clocks as minutes:seconds.tenths', () => {
  assert.equal(formatHoldTimerClock(0), '00:00.0');
  assert.equal(formatHoldTimerClock(30000), '00:30.0');
   assert.equal(formatHoldTimerClock(65500), '01:05.5');
  assert.equal(formatHoldTimerClock(600000), '10:00.0');
  assert.equal(formatHoldTimerClock(-5000), '00:00.0');
  assert.equal(formatHoldTimerClock(Number.NaN), '00:00.0');
});

test('displays the remaining countdown before the target is reached', () => {
  assert.deepEqual(getHoldTimerDisplay(0, 30000), { text: '00:30.0', phase: 'countdown' });
  assert.deepEqual(getHoldTimerDisplay(10000, 30000), { text: '00:20.0', phase: 'countdown' });
  assert.deepEqual(getHoldTimerDisplay(29900, 30000), { text: '00:00.1', phase: 'countdown' });
});

test('displays overtime counting up once the target is reached', () => {
  assert.deepEqual(getHoldTimerDisplay(30000, 30000), { text: '00:00.0', phase: 'overtime' });
  assert.deepEqual(getHoldTimerDisplay(45500, 30000), { text: '00:15.5', phase: 'overtime' });
  assert.deepEqual(getHoldTimerDisplay(90000, 30000), { text: '01:00.0', phase: 'overtime' });
});

test('falls back to a plain count-up when no target is set', () => {
  assert.deepEqual(getHoldTimerDisplay(5000, 0), { text: '00:05.0', phase: 'countdown' });
  assert.deepEqual(getHoldTimerDisplay(0, 0), { text: '00:00.0', phase: 'countdown' });
});

test('detects the moment the countdown completes', () => {
  assert.equal(hasHoldTimerCompleted(29999, 30000), false);
  assert.equal(hasHoldTimerCompleted(30000, 30000), true);
  assert.equal(hasHoldTimerCompleted(45000, 30000), true);
  assert.equal(hasHoldTimerCompleted(5000, 0), false);
});

test('parses hold targets from field values with fallbacks', () => {
  assert.equal(parseHoldTargetMs('30'), 30000);
  assert.equal(parseHoldTargetMs('45.5'), 45500);
  assert.equal(parseHoldTargetMs(60), 60000);
  assert.equal(parseHoldTargetMs(''), 30000);
  assert.equal(parseHoldTargetMs('abc'), 30000);
  assert.equal(parseHoldTargetMs('-5'), 30000);
  assert.equal(parseHoldTargetMs('0'), 30000);
  assert.equal(parseHoldTargetMs(undefined), 30000);
  assert.equal(parseHoldTargetMs('', 45), 45000);
  assert.equal(parseHoldTargetMs('abc', 45), 45000);
  assert.equal(parseHoldTargetMs('', 'invalid'), 30000);
  assert.equal(parseHoldTargetMs('', -5), 30000);
  assert.equal(parseHoldTargetMs('', 0), 30000);
  assert.equal(parseHoldTargetMs('abc', -5), 30000);
});

test('normalizes stored settings against defaults', () => {
  assert.deepEqual(normalizeHoldTimerSettings(null), DEFAULT_HOLD_TIMER_SETTINGS);
  assert.deepEqual(normalizeHoldTimerSettings(undefined), DEFAULT_HOLD_TIMER_SETTINGS);
  assert.deepEqual(normalizeHoldTimerSettings('nonsense'), DEFAULT_HOLD_TIMER_SETTINGS);
  assert.deepEqual(normalizeHoldTimerSettings([true]), DEFAULT_HOLD_TIMER_SETTINGS);
  assert.deepEqual(
    normalizeHoldTimerSettings({ sound: false, vibration: false }),
    { ...DEFAULT_HOLD_TIMER_SETTINGS, sound: false, vibration: false }
  );
  assert.deepEqual(
    normalizeHoldTimerSettings({ sound: 'yes', unknown: true }),
    DEFAULT_HOLD_TIMER_SETTINGS
  );
});

test('loads defaults when storage is empty or corrupt', () => {
  assert.deepEqual(loadHoldTimerSettings(createStorage()), DEFAULT_HOLD_TIMER_SETTINGS);
  assert.deepEqual(
    loadHoldTimerSettings(createStorage({ [HOLD_TIMER_SETTINGS_KEY]: '{invalid json' })),
    DEFAULT_HOLD_TIMER_SETTINGS
  );
  assert.deepEqual(loadHoldTimerSettings(null), DEFAULT_HOLD_TIMER_SETTINGS);
});

test('saved settings round-trip through storage', () => {
  const storage = createStorage();
  saveHoldTimerSettings({ fullscreen: false, wakeLock: false }, storage);
  assert.deepEqual(
    loadHoldTimerSettings(storage),
    { ...DEFAULT_HOLD_TIMER_SETTINGS, fullscreen: false, wakeLock: false }
  );
  const raw = JSON.parse(storage.getItem(HOLD_TIMER_SETTINGS_KEY));
  assert.equal(raw.sound, true);
  assert.equal(raw.fullscreen, false);
});

test('tolerates storage that throws or is missing', () => {
  const throwingStorage = {
    getItem: () => { throw new Error('denied'); },
    setItem: () => { throw new Error('denied'); },
  };
  assert.deepEqual(loadHoldTimerSettings(throwingStorage), DEFAULT_HOLD_TIMER_SETTINGS);
  assert.doesNotThrow(() => saveHoldTimerSettings({ sound: false }, throwingStorage));
  assert.doesNotThrow(() => saveHoldTimerSettings({ sound: false }, null));
});

function createFakeSettingsRoot() {
  const listeners = new Map();
  return {
    innerHTML: '',
    addEventListener: (name, handler) => listeners.set(name, handler),
    dispatchChange: (event) => listeners.get('change')?.(event),
    hasListener: (name) => listeners.has(name),
  };
}

test('mountHoldTimerSettings renders a checked checkbox per setting with its label', () => {
  const root = createFakeSettingsRoot();
  const mount = mountHoldTimerSettings({ root, storage: createStorage() });
  assert.equal(root.hasListener('change'), true);
  assert.equal((root.innerHTML.match(/data-hold-timer-setting=/g) || []).length, HOLD_TIMER_SETTING_FIELDS.length);
  for (const field of HOLD_TIMER_SETTING_FIELDS) {
    assert.ok(root.innerHTML.includes(`data-hold-timer-setting="${field.id}"`), `missing input for ${field.id}`);
    assert.ok(root.innerHTML.includes(field.label), `missing label for ${field.id}`);
    assert.ok(root.innerHTML.includes(field.description), `missing description for ${field.id}`);
  }
  assert.equal((root.innerHTML.match(/checked/g) || []).length, HOLD_TIMER_SETTING_FIELDS.length);
  assert.deepEqual(mount.getSettings(), DEFAULT_HOLD_TIMER_SETTINGS);
});

test('mountHoldTimerSettings reflects stored settings in the checkboxes', () => {
  const storage = createStorage({ [HOLD_TIMER_SETTINGS_KEY]: JSON.stringify({ sound: false }) });
  const root = createFakeSettingsRoot();
  const mount = mountHoldTimerSettings({ root, storage });
  const soundInput = root.innerHTML.match(/<input[^>]*data-hold-timer-setting="sound"[^>]*>/)[0];
  assert.ok(!soundInput.includes('checked'));
  const fullscreenInput = root.innerHTML.match(/<input[^>]*data-hold-timer-setting="fullscreen"[^>]*>/)[0];
  assert.ok(fullscreenInput.includes('checked'));
  assert.equal(mount.getSettings().sound, false);
  assert.equal(mount.getSettings().fullscreen, true);
});

test('mountHoldTimerSettings persists checkbox changes and ignores unrelated events', () => {
  const storage = createStorage();
  const root = createFakeSettingsRoot();
  const mount = mountHoldTimerSettings({ root, storage });

  root.dispatchChange({ target: { closest: () => null } });
  assert.equal(storage.getItem(HOLD_TIMER_SETTINGS_KEY), null);
  assert.deepEqual(mount.getSettings(), DEFAULT_HOLD_TIMER_SETTINGS);

  let closestSelector = null;
  const checkbox = { dataset: { holdTimerSetting: 'vibration' }, checked: false };
  root.dispatchChange({
    target: {
      closest: (selector) => {
        closestSelector = selector;
        return checkbox;
      },
    },
  });
  assert.equal(closestSelector, '[data-hold-timer-setting]');
  assert.equal(mount.getSettings().vibration, false);
  assert.equal(mount.getSettings().sound, true);
  assert.equal(JSON.parse(storage.getItem(HOLD_TIMER_SETTINGS_KEY)).vibration, false);

  const snapshot = mount.getSettings();
  snapshot.sound = false;
  assert.equal(mount.getSettings().sound, true, 'getSettings must return a copy');
});

test('mountHoldTimerSettings tolerates a missing root', () => {
  const mount = mountHoldTimerSettings({ root: null, storage: createStorage() });
  assert.deepEqual(mount.getSettings(), DEFAULT_HOLD_TIMER_SETTINGS);
});

test('primeHoldTimerAudio creates and resumes the audio context once', async () => {
  const instances = [];
  class FakeAudioContext {
    constructor() {
      this.state = 'suspended';
      this.currentTime = 10;
      this.destination = {};
      this.resumeCount = 0;
      instances.push(this);
    }

    resume() {
      this.resumeCount += 1;
      this.state = 'running';
    }
  }
  Object.defineProperty(globalThis, 'AudioContext', { value: FakeAudioContext, configurable: true });
  try {
    const fresh = await import('./hold-timer.js?audio=prime');
    fresh.primeHoldTimerAudio();
    assert.equal(instances.length, 1);
    assert.equal(instances[0].resumeCount, 1);
    fresh.primeHoldTimerAudio();
    assert.equal(instances.length, 1, 'context must be reused');
    assert.equal(instances[0].resumeCount, 1, 'running context must not resume again');
  } finally {
    delete globalThis.AudioContext;
  }
});

test('playHoldCompletionBeep schedules three square beeps with a gain envelope', async () => {
  const contexts = [];
  class FakeAudioContext {
    constructor() {
      this.state = 'running';
      this.currentTime = 10;
      this.destination = { name: 'destination' };
      this.oscillators = [];
      this.gains = [];
      contexts.push(this);
    }

    resume() {}

    createOscillator() {
      const oscillator = {
        type: '',
        frequency: { value: 0 },
        connectCalls: [],
        startCalls: [],
        stopCalls: [],
        connect(node) { this.connectCalls.push(node); return node; },
        start(when) { this.startCalls.push(when); },
        stop(when) { this.stopCalls.push(when); },
      };
      this.oscillators.push(oscillator);
      return oscillator;
    }

    createGain() {
      const gain = {
        gain: {
          calls: [],
          setValueAtTime(...args) { this.calls.push(['set', ...args]); },
          exponentialRampToValueAtTime(...args) { this.calls.push(['ramp', ...args]); },
        },
        connectCalls: [],
        connect(node) { this.connectCalls.push(node); return node; },
      };
      this.gains.push(gain);
      return gain;
    }
  }
  Object.defineProperty(globalThis, 'AudioContext', { value: FakeAudioContext, configurable: true });
  try {
    const fresh = await import('./hold-timer.js?audio=beep');
    fresh.primeHoldTimerAudio();
    fresh.playHoldCompletionBeep();
    const context = contexts[0];
    assert.equal(context.oscillators.length, 3);
    assert.equal(context.gains.length, 3);
    const offsets = [0, 0.3, 0.6];
    context.oscillators.forEach((oscillator, index) => {
      const offset = offsets[index];
      assert.equal(oscillator.type, 'square');
      assert.equal(oscillator.frequency.value, 880);
      assert.deepEqual(oscillator.startCalls, [10 + offset]);
      assert.deepEqual(oscillator.stopCalls, [10 + offset + 0.22]);
      assert.deepEqual(oscillator.connectCalls, [context.gains[index]]);
    });
    context.gains.forEach((gain, index) => {
      const offset = offsets[index];
      assert.deepEqual(gain.gain.calls, [
        ['set', 0.0001, 10 + offset],
        ['ramp', 0.25, 10 + offset + 0.02],
        ['ramp', 0.0001, 10 + offset + 0.2],
      ]);
      assert.deepEqual(gain.connectCalls, [context.destination]);
    });
  } finally {
    delete globalThis.AudioContext;
  }
});

test('audio helpers are silent no-ops when the Web Audio API is missing', async () => {
  delete globalThis.AudioContext;
  delete globalThis.webkitAudioContext;
  const fresh = await import('./hold-timer.js?audio=missing');
  assert.doesNotThrow(() => fresh.primeHoldTimerAudio());
  assert.doesNotThrow(() => fresh.playHoldCompletionBeep());
});

test('playHoldCompletionBeep primes the audio context when none exists yet', async () => {
  const contexts = [];
  class FakeAudioContext {
    constructor() {
      this.state = 'running';
      this.currentTime = 5;
      this.destination = {};
      this.oscillators = [];
      contexts.push(this);
    }

    resume() {}

    createOscillator() {
      const oscillator = {
        type: '',
        frequency: { value: 0 },
        connect: (node) => node,
        start() {},
        stop() {},
      };
      this.oscillators.push(oscillator);
      return oscillator;
    }

    createGain() {
      return {
        gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
        connect: (node) => node,
      };
    }
  }
  Object.defineProperty(globalThis, 'AudioContext', { value: FakeAudioContext, configurable: true });
  try {
    const fresh = await import('./hold-timer.js?audio=autoprime');
    fresh.playHoldCompletionBeep();
    assert.equal(contexts.length, 1, 'beep must prime the context itself');
    assert.equal(contexts[0].oscillators.length, 3);
  } finally {
    delete globalThis.AudioContext;
  }
});

test('vibrateHoldCompletion vibrates with the completion pattern', async () => {
  const patterns = [];
  Object.defineProperty(globalThis, 'navigator', {
    value: { vibrate: (pattern) => { patterns.push(pattern); return true; } },
    configurable: true,
  });
  try {
    const fresh = await import('./hold-timer.js?vibrate=pattern');
    fresh.vibrateHoldCompletion();
    assert.deepEqual(patterns, [[300, 150, 300]]);
  } finally {
    delete globalThis.navigator;
  }
});

test('vibrateHoldCompletion is a no-op when vibration is unavailable', async () => {
  delete globalThis.navigator;
  const fresh = await import('./hold-timer.js?vibrate=missing');
  assert.doesNotThrow(() => fresh.vibrateHoldCompletion());
  Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true });
  try {
    const freshNoVibrate = await import('./hold-timer.js?vibrate=absent');
    assert.doesNotThrow(() => freshNoVibrate.vibrateHoldCompletion());
  } finally {
    delete globalThis.navigator;
  }
});

function createFakeWakeLock() {
  const state = { requestTypes: [], sentinel: null, releaseCount: 0, failRequest: false };
  const navigator = {
    wakeLock: {
      request: async (type) => {
        state.requestTypes.push(type);
        if (state.failRequest) throw new Error('denied');
        const listeners = new Map();
        state.sentinel = {
          listeners,
          released: false,
          addEventListener: (name, handler) => listeners.set(name, handler),
          release: async () => {
            state.releaseCount += 1;
            state.sentinel.released = true;
          },
        };
        return state.sentinel;
      },
    },
  };
  return { state, navigator };
}

test('wake lock is acquired once, released, and re-acquirable', async () => {
  const { state, navigator } = createFakeWakeLock();
  Object.defineProperty(globalThis, 'navigator', { value: navigator, configurable: true });
  try {
    const fresh = await import('./hold-timer.js?wakelock=lifecycle');
    await fresh.acquireHoldWakeLock();
    assert.deepEqual(state.requestTypes, ['screen']);
    assert.equal(state.sentinel.listeners.has('release'), true);
    await fresh.acquireHoldWakeLock();
    assert.deepEqual(state.requestTypes, ['screen'], 'existing sentinel must be reused');
    await fresh.releaseHoldWakeLock();
    assert.equal(state.releaseCount, 1);
    await fresh.releaseHoldWakeLock();
    assert.equal(state.releaseCount, 1, 'release without sentinel must be a no-op');
    await fresh.acquireHoldWakeLock();
    assert.deepEqual(state.requestTypes, ['screen', 'screen']);
  } finally {
    delete globalThis.navigator;
  }
});

test('wake lock acquisition tolerates missing API and rejected requests', async () => {
  delete globalThis.navigator;
  const freshMissing = await import('./hold-timer.js?wakelock=missing');
  await assert.doesNotReject(() => freshMissing.acquireHoldWakeLock());
  await assert.doesNotReject(() => freshMissing.releaseHoldWakeLock());

  const { state, navigator } = createFakeWakeLock();
  state.failRequest = true;
  Object.defineProperty(globalThis, 'navigator', { value: navigator, configurable: true });
  try {
    const freshDenied = await import('./hold-timer.js?wakelock=denied');
    await assert.doesNotReject(() => freshDenied.acquireHoldWakeLock());
    assert.deepEqual(state.requestTypes, ['screen']);
  } finally {
    delete globalThis.navigator;
  }
});

test('wake lock is re-acquired when the page becomes visible again', async () => {
  const { state, navigator } = createFakeWakeLock();
  Object.defineProperty(globalThis, 'navigator', { value: navigator, configurable: true });
  const documentListeners = new Map();
  const fakeDocument = {
    hidden: true,
    addEventListener: (name, handler) => documentListeners.set(name, handler),
  };
  Object.defineProperty(globalThis, 'document', { value: fakeDocument, configurable: true });
  try {
    const fresh = await import('./hold-timer.js?wakelock=visibility');
    assert.equal(documentListeners.has('visibilitychange'), true);

    // No timer has ever run: visibility changes must not grab the wake lock.
    fakeDocument.hidden = false;
    documentListeners.get('visibilitychange')();
    await Promise.resolve();
    assert.deepEqual(state.requestTypes, [], 'no acquire before the timer ever wanted the lock');

    await fresh.acquireHoldWakeLock();
    assert.deepEqual(state.requestTypes, ['screen']);

    // The OS releases the sentinel (e.g. when the tab is hidden); the module forgets it.
    state.sentinel.listeners.get('release')();
    fakeDocument.hidden = true;
    documentListeners.get('visibilitychange')();
    assert.deepEqual(state.requestTypes, ['screen'], 'hidden page must not re-acquire');

    fakeDocument.hidden = false;
    documentListeners.get('visibilitychange')();
    await Promise.resolve();
    assert.deepEqual(state.requestTypes, ['screen', 'screen'], 'visible page must re-acquire');

    // After an explicit release the timer no longer wants the lock.
    await fresh.releaseHoldWakeLock();
    state.sentinel.listeners.get('release')();
    documentListeners.get('visibilitychange')();
    await Promise.resolve();
    assert.deepEqual(state.requestTypes, ['screen', 'screen'], 'released lock must stay released');
  } finally {
    delete globalThis.navigator;
    delete globalThis.document;
  }
});
