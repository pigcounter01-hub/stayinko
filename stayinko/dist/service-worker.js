// StayInKo service worker: static shell cache + offline fallback.
// Bump CACHE_VERSION on every deploy that changes cached files so old
// caches are deleted on activation.
const CACHE_VERSION = 'stayinko-v30';
const STATIC_CACHE = `${CACHE_VERSION}-static`;
// GitHub Pages 하위 경로(/stayinko/)에서도 루트 배포에서도 같은 캐시 목록을 쓴다.
// 기준은 서비스 워커 등록 범위(scope)이며, 없으면 워커 파일 위치에서 구한다.
const BASE_PATH = new URL(self.registration?.scope || self.location.href).pathname.replace(/\/service-worker\.js$/, '').replace(/\/$/, '');
const scoped = path => BASE_PATH + path;
const PRECACHE = [
  '/',
  '/offline.html',
  '/style.css',
  '/account-deletion.js',
  '/alert-text.js',
  '/app.js',
  '/base-path.js',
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
  '/explore-search.js',
  '/help-filters.js',
  '/help-operator.js',
  '/help-reviews.js',
  '/language.js',
  '/listing-data.js',
  '/listing-messages.js',
  '/listing-review.js',
  '/member-alerts.js',
  '/member-profile.js',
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
const isNeverCache = pathname => NEVER_CACHE.some(path => pathname === scoped(path));

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(STATIC_CACHE)
      .then(cache => Promise.allSettled(PRECACHE.map(url => cache.add(scoped(url)))))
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
  if (isNeverCache(url.pathname)) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(async () => {
        const cache = await caches.open(STATIC_CACHE);
        return (await cache.match(request)) || (await cache.match(scoped('/'))) || cache.match(scoped('/offline.html'));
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
