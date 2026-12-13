const cacheName = 'stayinko-shell-v29';
const offlinePage = '/offline.html';
const assets = ['/style.css','/assets/app-icon-192.png'];

self.addEventListener('install',event=>{
  event.waitUntil(caches.open(cacheName).then(cache=>cache.addAll([offlinePage,...assets])));
});

self.addEventListener('activate',event=>{
  event.waitUntil(caches.keys().then(names=>Promise.all(
    names.filter(name=>name.startsWith('stayinko-shell-') && name!==cacheName).map(name=>caches.delete(name)),
  )));
});

self.addEventListener('fetch',event=>{
  const {request} = event;
  const url = new URL(request.url);
  if (request.method!=='GET' || url.origin!==self.location.origin) return;
  const navigation = request.mode==='navigate';
  if (!navigation && !assets.includes(url.pathname)) return;
  event.respondWith(fetch(request).catch(async ()=>{
    const cache = await caches.open(cacheName);
    return await cache.match(navigation ? offlinePage : url.pathname) || Response.error();
  }));
});
