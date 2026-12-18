/* ==========================================================================
   الزّنّان - مساعد VOX Media | Service Worker (sw.js)
   Handles offline caching, persistent OS notifications, and action buttons
   ========================================================================== */

const CACHE_NAME = 'zannan-vox-v1';
const APP_SHELL = [
  './',
  './index.html',
  './app.js',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon.svg'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
      .catch(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

// Network-first for same-origin app shell, fallback to cache when offline
self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) {
    return;
  }

  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response && response.status === 200) {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
        }
        return response;
      })
      .catch(() => caches.match(request).then((cached) => cached || caches.match('./index.html')))
  );
});

// Receive notification trigger from the web app so OS action buttons work reliably
self.addEventListener('message', (event) => {
  const msg = event.data;
  if (!msg || typeof msg !== 'object') return;

  if (msg.type === 'SHOW_NOTIFICATION') {
    const { title, options } = msg.payload || {};
    if (!title) return;

    event.waitUntil(
      self.registration.showNotification(title, {
        icon: './icons/icon-192.png',
        badge: './icons/icon-192.png',
        dir: 'rtl',
        lang: 'ar-EG',
        ...options
      })
    );
  }
});

// Handle clicks on the notification body or its action buttons ("خلصت" / "أجّله نص ساعة")
self.addEventListener('notificationclick', (event) => {
  const notification = event.notification;
  const action = event.action || 'open';
  const taskId = notification.data && notification.data.taskId ? notification.data.taskId : null;

  notification.close();

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          client.postMessage({
            type: 'NOTIFICATION_ACTION',
            action,
            taskId
          });
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        const query = taskId ? `?focusTask=${encodeURIComponent(taskId)}&notifAction=${encodeURIComponent(action)}` : '';
        return self.clients.openWindow(`./index.html${query}`);
      }
    })
  );
});
