export const TAB_VISIBILITY_KEY = 'quantifi-visible-tabs';

export const OPTIONAL_TABS = [
  { id: 'workouts', label: 'Workouts' },
  { id: 'nutrition', label: 'Nutrition' },
  { id: 'recipes', label: 'Recipes' },
  { id: 'books', label: 'Books' },
  { id: 'log', label: 'Trials' },
];

export function normalizeVisibleOptionalTabs(saved, storage = globalThis.localStorage) {
  const knownIds = new Set(OPTIONAL_TABS.map((tab) => tab.id));
  if (Array.isArray(saved)) return new Set(saved.filter((id) => knownIds.has(id)));
  if (typeof storage?.getItem === 'function') {
    try {
      const parsed = JSON.parse(storage.getItem(TAB_VISIBILITY_KEY));
      if (Array.isArray(parsed)) return new Set(parsed.filter((id) => knownIds.has(id)));
    } catch {
      return new Set(OPTIONAL_TABS.map((tab) => tab.id));
    }
  }
  return new Set(OPTIONAL_TABS.map((tab) => tab.id));
}

export function loadVisibleOptionalTabs(storage = globalThis.localStorage) {
  try {
    return normalizeVisibleOptionalTabs(JSON.parse(storage?.getItem(TAB_VISIBILITY_KEY)), storage);
  } catch {
    return new Set(OPTIONAL_TABS.map((tab) => tab.id));
  }
}

export function saveVisibleOptionalTabs(visibleTabs, storage = globalThis.localStorage) {
  storage?.setItem(TAB_VISIBILITY_KEY, JSON.stringify([...visibleTabs]));
}

export function mountTabVisibilitySettings({
  tabs = [],
  root = null,
  storage = globalThis.localStorage,
  onChange = null,
} = {}) {
  let visibleTabs = loadVisibleOptionalTabs(storage);

  function applyTabVisibility() {
    tabs.forEach((tab) => {
      const tabId = tab.dataset.view;
      if (tabId === 'home' || tabId === 'settings') {
        tab.classList.remove('hidden');
        return;
      }
      tab.classList.toggle('hidden', !visibleTabs.has(tabId));
    });

    const activeTab = tabs.find((tab) => tab.classList.contains('active'));
    if (activeTab?.classList.contains('hidden')) {
      tabs.find((tab) => tab.dataset.view === 'home')?.click();
    }
  }

  function renderSettings() {
    if (!root) return;
    root.innerHTML = OPTIONAL_TABS.map((tab) => `
      <label class="checkbox-label tab-visibility-option">
        <input type="checkbox" data-visible-tab="${tab.id}" ${visibleTabs.has(tab.id) ? 'checked' : ''} />
        ${tab.label}
      </label>
    `).join('');
  }

  root?.addEventListener('change', (event) => {
    const checkbox = event.target.closest('[data-visible-tab]');
    if (!checkbox) return;
    if (checkbox.checked) visibleTabs.add(checkbox.dataset.visibleTab);
    else visibleTabs.delete(checkbox.dataset.visibleTab);
    saveVisibleOptionalTabs(visibleTabs, storage);
    applyTabVisibility();
    onChange?.(new Set(visibleTabs));
  });

  renderSettings();
  applyTabVisibility();

  return {
    applyTabVisibility,
    getVisibleTabs: () => new Set(visibleTabs),
  };
}
