// StayInKo service worker: static shell cache + offline fallback.
// Bump CACHE_VERSION on every deploy that changes cached files so old
// caches are deleted on activation.
const CACHE_VERSION = 'stayinko-v15';
const STATIC_CACHE = `${CACHE_VERSION}-static`;
const PRECACHE = [
  '/',
  '/offline.html',
  '/style.css',
  '/account-deletion.js',
  '/alert-text.js',
  '/app.js',
  '/auth.js',
  '/community-data.js',
  '/community-filters.js',
  '/community-layout.js',
  '/community-photo-review.js',
  '/composer-drafts.js',
  '/connection-status.js',
  '/content-reports.js',
  '/data-export.js',
  '/direct-messages.js',
  '/discovery-suggestions.js',
  '/explore-search.js',
  '/help-filters.js',
  '/help-operator.js',
  '/help-reviews.js',
  '/language.js',
  '/listing-data.js',
  '/listing-messages.js',
  '/listing-review.js',
  '/meetup-fees.js',
  '/member-alerts.js',
  '/member-profile.js',
  '/my-activity.js',
  '/operator-dashboard.js',
  '/photo-upload.js',
  '/policy-consent.js',
  '/post-media.js',
  '/post-translation.js',
  '/pwa-install.js',
  '/room-filters.js',
  '/room-photo-editor.js',
  '/room-post-review.js',
  '/server-errors.js',
  '/site-notice.js',
  '/unread-badges.js',
  '/manifest.webmanifest',
  '/manifest.ko.webmanifest',
  '/assets/app-icon.svg',
  '/assets/app-icon-maskable.svg'
];
// Never cache: auth config, API calls, or anything cross-origin.
const NEVER_CACHE = ['/auth-config.json'];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(STATIC_CACHE)
      .then(cache => Promise.allSettled(PRECACHE.map(url => cache.add(url))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key !== STATIC_CACHE).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const {request} = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (NEVER_CACHE.includes(url.pathname)) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(async () => {
        const cache = await caches.open(STATIC_CACHE);
        return (await cache.match(request)) || (await cache.match('/')) || cache.match('/offline.html');
      })
    );
    return;
  }

  const isStatic = /\.(?:css|js|svg|png|jpg|jpeg|webp|gif|woff2?|ttf)$/.test(url.pathname);
  if (!isStatic) return;
  event.respondWith(
    caches.match(request).then(cached => {
      const network = fetch(request).then(response => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(STATIC_CACHE).then(cache => cache.put(request, copy));
        }
        return response;
      }).catch(() => cached);
      return cached || network;
    })
  );
});
