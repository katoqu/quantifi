export const HOLD_TIMER_SETTINGS_KEY = 'quantifi-hold-timer-settings';

export const HOLD_TIMER_SETTING_FIELDS = [
  {
    id: 'fullscreen',
    label: 'Fullscreen hold timer',
    description: 'Open a big fullscreen countdown during hold exercises, readable from a distance.',
  },
  {
    id: 'sound',
    label: 'Completion sound',
    description: 'Play a beep when the countdown reaches zero.',
  },
  {
    id: 'vibration',
    label: 'Completion vibration',
    description: 'Vibrate when the countdown reaches zero.',
  },
  {
    id: 'wakeLock',
    label: 'Keep screen awake',
    description: 'Prevent the screen from sleeping while the hold timer runs.',
  },
];

export const DEFAULT_HOLD_TIMER_SETTINGS = Object.fromEntries(
  HOLD_TIMER_SETTING_FIELDS.map((field) => [field.id, true])
);

export function normalizeHoldTimerSettings(saved) {
  const normalized = { ...DEFAULT_HOLD_TIMER_SETTINGS };
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return normalized;
  for (const field of HOLD_TIMER_SETTING_FIELDS) {
    if (typeof saved[field.id] === 'boolean') normalized[field.id] = saved[field.id];
  }
  return normalized;
}

export function loadHoldTimerSettings(storage = globalThis.localStorage) {
  try {
    return normalizeHoldTimerSettings(JSON.parse(storage?.getItem(HOLD_TIMER_SETTINGS_KEY)));
  } catch {
    return { ...DEFAULT_HOLD_TIMER_SETTINGS };
  }
}

export function saveHoldTimerSettings(settings, storage = globalThis.localStorage) {
  try {
    storage?.setItem(HOLD_TIMER_SETTINGS_KEY, JSON.stringify(normalizeHoldTimerSettings(settings)));
  } catch {
    // Storage may be unavailable (private mode, quota); the setting simply won't persist.
  }
}

export function mountHoldTimerSettings({ root = null, storage = globalThis.localStorage } = {}) {
  let settings = loadHoldTimerSettings(storage);

  function renderSettings() {
    if (!root) return;
    root.innerHTML = HOLD_TIMER_SETTING_FIELDS.map((field) => `
      <div class="hold-timer-setting">
        <label class="checkbox-label hold-timer-setting-option">
          <input type="checkbox" data-hold-timer-setting="${field.id}" ${settings[field.id] ? 'checked' : ''} />
          ${field.label}
        </label>
        <p class="muted-text hold-timer-setting-hint">${field.description}</p>
      </div>
    `).join('');
  }

  root?.addEventListener('change', (event) => {
    const checkbox = event.target.closest('[data-hold-timer-setting]');
    if (!checkbox) return;
    settings = { ...settings, [checkbox.dataset.holdTimerSetting]: checkbox.checked };
    saveHoldTimerSettings(settings, storage);
  });

  renderSettings();

  return {
    getSettings: () => ({ ...settings }),
  };
}

export function formatHoldTimerClock(durationMs) {
  const safeMs = Math.max(0, Number(durationMs) || 0);
  const tenths = Math.floor(safeMs / 100) % 10;
  const totalSeconds = Math.floor(safeMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = String(totalSeconds % 60).padStart(2, '0');
  return `${String(minutes).padStart(2, '0')}:${seconds}.${tenths}`;
}

export function getHoldTimerDisplay(elapsedMs, targetMs) {
  const elapsed = Math.max(0, Number(elapsedMs) || 0);
  const target = Math.max(0, Number(targetMs) || 0);
  if (target > 0 && elapsed < target) {
    return { text: formatHoldTimerClock(target - elapsed), phase: 'countdown' };
  }
  if (target > 0) {
    return { text: formatHoldTimerClock(elapsed - target), phase: 'overtime' };
  }
  return { text: formatHoldTimerClock(elapsed), phase: 'countdown' };
}

export function hasHoldTimerCompleted(elapsedMs, targetMs) {
  const target = Number(targetMs) || 0;
  return target > 0 && (Number(elapsedMs) || 0) >= target;
}

export function parseHoldTargetMs(value, fallbackSeconds = 30) {
  const parsed = Number(String(value ?? '').trim());
  if (Number.isFinite(parsed) && parsed > 0) return parsed * 1000;
  const fallback = Number(fallbackSeconds);
  return Number.isFinite(fallback) && fallback > 0 ? fallback * 1000 : 30000;
}

let audioContext = null;

export function primeHoldTimerAudio() {
  try {
    const AudioContextClass = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AudioContextClass) return;
    audioContext ||= new AudioContextClass();
    if (audioContext.state === 'suspended') audioContext.resume();
  } catch {
    audioContext = null;
  }
}

export function playHoldCompletionBeep() {
  try {
    if (!audioContext) primeHoldTimerAudio();
    if (!audioContext) return;
    const startAt = audioContext.currentTime;
    [0, 0.3, 0.6].forEach((offset) => {
      const oscillator = audioContext.createOscillator();
      const gain = audioContext.createGain();
      oscillator.type = 'square';
      oscillator.frequency.value = 880;
      gain.gain.setValueAtTime(0.0001, startAt + offset);
      gain.gain.exponentialRampToValueAtTime(0.25, startAt + offset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, startAt + offset + 0.2);
      oscillator.connect(gain);
      gain.connect(audioContext.destination);
      oscillator.start(startAt + offset);
      oscillator.stop(startAt + offset + 0.22);
    });
  } catch {
    // Audio is unavailable; the visual overtime state still signals completion.
  }
}

export function vibrateHoldCompletion() {
  try {
    globalThis.navigator?.vibrate?.([300, 150, 300]);
  } catch {
    // Vibration is unavailable on this device.
  }
}

let wakeLockSentinel = null;
let wakeLockWanted = false;

export async function acquireHoldWakeLock() {
  wakeLockWanted = true;
  if (wakeLockSentinel || !globalThis.navigator?.wakeLock) return;
  try {
    wakeLockSentinel = await globalThis.navigator.wakeLock.request('screen');
    wakeLockSentinel.addEventListener('release', () => {
      wakeLockSentinel = null;
    });
  } catch {
    wakeLockSentinel = null;
  }
}

export async function releaseHoldWakeLock() {
  wakeLockWanted = false;
  try {
    await wakeLockSentinel?.release();
  } catch {
    // The sentinel may already be released.
  }
  wakeLockSentinel = null;
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && wakeLockWanted && !wakeLockSentinel) acquireHoldWakeLock();
  });
}
