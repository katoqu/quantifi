export function mountNavigationShell({
  tabs,
  views,
  primaryNav,
  onTabActivate,
  onFocusedView,
  setBackButtonText,
  suppressDetailsReset,
}) {
  let focusedViewOrigin = null;
  let settingsContextOrigin = null;

  const getTab = (viewName) => tabs.find((tab) => tab.dataset.view === viewName);

  function activateTabView(tab, { reset = true } = {}) {
    tabs.forEach((item) => item.classList.toggle('active', item === tab));
    views.forEach((view) => view.classList.remove('active'));
    const view = views.find((item) => item.id === `view-${tab.dataset.view}`);
    view?.classList.add('active');
    if (reset && view) {
      suppressDetailsReset(true);
      view.querySelectorAll('details').forEach((detail) => detail.removeAttribute('open'));
      suppressDetailsReset(false);
    }
  }

  async function showFocusedView(viewName, originView = 'home') {
    primaryNav.classList.add('hidden');
    const activeTabName = viewName === 'settings' ? 'settings' : 'home';
    const activeTab = getTab(activeTabName);
    if (activeTab) activateTabView(activeTab, { reset: false });
    views.forEach((view) => view.classList.remove('active'));
    const focusedView = views.find((view) => view.id === `view-${viewName}`);
    focusedView?.classList.add('active');
    focusedViewOrigin = originView;
    const backButton = focusedView?.querySelector('.back-button');
    setBackButtonText(backButton);

    suppressDetailsReset(true);
    focusedView?.querySelectorAll('details').forEach((detail) => detail.removeAttribute('open'));
    suppressDetailsReset(false);
    await onFocusedView?.(viewName);
  }

  tabs.forEach((tab) => {
    tab.addEventListener('click', async () => {
      primaryNav.classList.remove('hidden');
      focusedViewOrigin = null;
      if (tab.dataset.view === 'settings') settingsContextOrigin = null;
      activateTabView(tab);
      await onTabActivate?.(tab.dataset.view);
    });
  });

  document.querySelectorAll('.back-button').forEach((button) => {
    button.addEventListener('click', () => {
      const activeView = views.find((view) => view.classList.contains('active'));
      if (activeView?.id === 'view-settings' && settingsContextOrigin) {
        const origin = settingsContextOrigin;
        settingsContextOrigin = null;
        const originTab = getTab(origin) || getTab('home');
        originTab?.click();
        return;
      }
      if (activeView?.id === 'view-home-management') {
        getTab('home')?.click();
        return;
      }
      const isFocusedView = ['view-add', 'view-stats', 'view-home-management'].includes(activeView?.id);
      const origin = activeView?.id === 'view-settings'
        ? 'home'
        : (isFocusedView && focusedViewOrigin ? focusedViewOrigin : 'home');
      if (origin === 'add') {
        showFocusedView('add', 'home');
        return;
      }
      const originTab = getTab(origin) || getTab('home');
      originTab?.click();
    });
  });

  return {
    showFocusedView,
    setSettingsContextOrigin(origin) {
      settingsContextOrigin = origin;
    },
    clearSettingsContextOrigin() {
      settingsContextOrigin = null;
    },
  };
}
