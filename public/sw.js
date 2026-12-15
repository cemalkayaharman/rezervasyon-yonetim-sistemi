// RezervPro Service Worker
const CACHE_NAME = 'rezervpro-v5-installment-fields';
const ASSETS_TO_CACHE = ['./','./index.html','./app.js','./enhancements.js','./styles.css','./manifest.json','./icon-192.png','./icon-512.png'];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(ASSETS_TO_CACHE)));
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key)))));
  self.clients.claim();
});

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (url.pathname.startsWith('/api/')) {
    event.respondWith(fetch(event.request));
    return;
  }
  if (event.request.mode === 'navigate' || event.request.headers.get('accept')?.includes('text/html')) {
    event.respondWith(fetch(event.request).then(async response => {
      if (!response.ok || !response.headers.get('content-type')?.includes('text/html')) return response;
      const html = await response.text();
      if (html.includes('enhancements.js')) return new Response(html, {status: response.status, statusText: response.statusText, headers: response.headers});
      const injected = html.replace(/<\/body>/i, '<script src="./enhancements.js?v=5"></script></body>');
      const headers = new Headers(response.headers);
      headers.delete('content-length');
      return new Response(injected, {status: response.status, statusText: response.statusText, headers});
    }).catch(async () => {
      const cached = await caches.match(event.request) || await caches.match('./index.html');
      if (!cached) throw new Error('Offline page unavailable');
      const html = await cached.text();
      const injected = html.includes('enhancements.js') ? html : html.replace(/<\/body>/i, '<script src="./enhancements.js?v=5"></script></body>');
      const headers = new Headers(cached.headers); headers.set('content-type','text/html; charset=utf-8'); headers.delete('content-length');
      return new Response(injected,{headers});
    }));
    return;
  }
  event.respondWith(fetch(event.request).then(response => {
    if (response.ok && url.origin === self.location.origin) {
      const copy=response.clone(); caches.open(CACHE_NAME).then(cache=>cache.put(event.request,copy));
    }
    return response;
  }).catch(()=>caches.match(event.request)));
});
