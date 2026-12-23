const CHANGE_THRESHOLD = 10;
const REMINDER_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const PWA_CHANGE_THRESHOLD = 25;
const PWA_REMINDER_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const SNOOZE_MS = 3 * 24 * 60 * 60 * 1000;
const BUTTON_PRESSED_AT_KEY = 'quantifi-backup-button-pressed-at';

const isStandalonePwa = () => window.matchMedia?.('(display-mode: standalone)').matches === true
  || navigator.standalone === true;

export function mountBackupController({
  banner,
  countElement,
  reminderExportButton,
  reminderSnoozeButton,
  settingsExportButton,
  storage = localStorage,
  exportData,
  createObjectUrl = (blob) => URL.createObjectURL(blob),
  revokeObjectUrl = (url) => URL.revokeObjectURL(url),
}) {
  let reminderTimer = null;

  function updateBanner() {
    const storedCount = Number(storage.getItem('quantifi-unsaved-count') || 0);
    const count = Number.isFinite(storedCount) ? Math.max(0, storedCount) : 0;
    const now = Date.now();
    let unsavedSince = Number(storage.getItem('quantifi-unsaved-since') || 0);
    if (count > 0 && !unsavedSince) {
      unsavedSince = now;
      storage.setItem('quantifi-unsaved-since', String(unsavedSince));
    }
    countElement.textContent = count;
    const lastExportAt = Number(storage.getItem('quantifi-last-export-at') || 0);
    const backupButtonPressedAt = Number(storage.getItem(BUTTON_PRESSED_AT_KEY) || 0);
    const reminderAgeStart = Math.max(lastExportAt, backupButtonPressedAt) || unsavedSince;
    const standalonePwa = isStandalonePwa();
    const changeThreshold = standalonePwa ? PWA_CHANGE_THRESHOLD : CHANGE_THRESHOLD;
    const reminderAge = standalonePwa ? PWA_REMINDER_AGE_MS : REMINDER_AGE_MS;
    const shouldRemind = count >= changeThreshold
      || (count > 0 && now - reminderAgeStart >= reminderAge);
    const snoozedUntil = Number(storage.getItem('quantifi-backup-snoozed-until') || 0);

    if (reminderTimer) {
      clearTimeout(reminderTimer);
      reminderTimer = null;
    }
    if (!shouldRemind || now < snoozedUntil) {
      banner.classList.add('hidden');
      if (shouldRemind && now < snoozedUntil) {
        reminderTimer = setTimeout(updateBanner, snoozedUntil - now);
      }
      return;
    }
    banner.classList.remove('hidden');
  }

  function increment(amount = 1) {
    const storedCount = Number(storage.getItem('quantifi-unsaved-count') || 0);
    const previousCount = Number.isFinite(storedCount) ? Math.max(0, storedCount) : 0;
    const count = previousCount + amount;
    if (previousCount <= 0) storage.setItem('quantifi-unsaved-since', String(Date.now()));
    storage.setItem('quantifi-unsaved-count', String(count));
    updateBanner();
  }

  function reset({ exported = false } = {}) {
    storage.setItem('quantifi-unsaved-count', '0');
    storage.removeItem('quantifi-unsaved-since');
    storage.removeItem('quantifi-backup-snoozed-until');
    if (exported) storage.setItem('quantifi-last-export-at', String(Date.now()));
    updateBanner();
  }

  async function exportCsv({ fromReminder = false } = {}) {
    const csv = await exportData();
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = createObjectUrl(blob);
    const link = document.createElement('a');
    const date = new Date();
    const datePrefix = [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, '0'),
      String(date.getDate()).padStart(2, '0'),
    ].join('-');
    link.href = url;
    link.download = `${datePrefix}-quantifi-pwa-export.csv`;
    link.click();
    revokeObjectUrl(url);
    if (fromReminder) storage.setItem(BUTTON_PRESSED_AT_KEY, String(Date.now()));
    reset({ exported: true });
  }

  reminderExportButton?.addEventListener('click', () => exportCsv({ fromReminder: true }));
  reminderSnoozeButton?.addEventListener('click', () => {
    storage.setItem('quantifi-backup-snoozed-until', String(Date.now() + SNOOZE_MS));
    updateBanner();
  });
  settingsExportButton?.addEventListener('click', () => exportCsv());
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) updateBanner();
  });

  updateBanner();
  return { increment, reset, updateBanner, exportCsv };
}
