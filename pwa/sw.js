const CACHE_NAME = 'quantifi-pwa-v79';
const APP_SHELL = ['./', './index.html', './styles.css', './app.js', './db.js', './dummy-recipes.js', './nutrition.js', './recipe-model.js', './recipe-scale.js', './recipe-search.js', './recipes-view.js', './recipes-settings-view.js', './books-view.js', './books-model.js', './books-import.js', './books-backup.js', './dom-utils.js', './icons.js', './tab-settings.js', './hold-timer.js', './navigation-shell.js', './backup-controller.js', './nutrition-view.js', './strength.js', './strength-set-editor.js', './metric-picker.js', './workout-model.js', './workout-import.js', './workout-data.js', './workouts-view.js', './stats.js', './metric-filters.js', './chart.js', './manifest.webmanifest', './app-icons/icon-192.png', './app-icons/icon-512.png', './app-icons/icon-maskable-512.png', './app-icons/apple-touch-icon.png', './app-icons/favicon-32.png', './sw.js'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))))
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  event.respondWith(
    fetch(event.request)
      .then((response) => {
        const copy = response.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        return response;
      })
      .catch(() => caches.match(event.request).then((cached) => cached || caches.match('./index.html')))
  );
});
