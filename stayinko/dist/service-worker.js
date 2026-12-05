const cacheName = 'stayinko-shell-v3';
const shell = [
  '/', '/app.js', '/style.css', '/assets/logo.jpg', '/assets/hero-bg.jpg',
  '/assets/fonts/manrope.ttf',
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(shell)));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(names => Promise.all(
    names.filter(name => name.startsWith('stayinko-shell-') && name !== cacheName)
      .map(name => caches.delete(name))
  )));
});

self.addEventListener('fetch', event => {
  const {request} = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  const navigation = request.mode === 'navigate';
  if (!navigation && !shell.includes(url.pathname)) return;

  event.respondWith(fetch(request).catch(async () => {
    const cache = await caches.open(cacheName);
    const cached = await cache.match(navigation ? '/' : url.pathname);
    return cached || Response.error();
  }));
});
