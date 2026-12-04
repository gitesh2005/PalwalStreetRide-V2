const prefix = 'palwal-ride-';
const cacheName = prefix + BUILD_VERSION;
const shell = new Set(SHELL_FILES);

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(SHELL_FILES)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith(prefix) && name !== cacheName) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || request.headers.has('range')) return;
  const pathname = url.pathname;
  const entry = pathname === '/' ? '/index.html' : pathname;
  if (request.mode === 'navigate' && (entry === '/index.html' || entry === '/controller.html')) {
    event.respondWith(networkPage(request, entry));
  } else if (shell.has(pathname) || /^\/(?:assets|sounds|music|models|data|textures|frames)\//.test(pathname) ||
             /^\/photo[1-5]\.jpg$/.test(pathname)) {
    event.respondWith(staticAsset(request, shell.has(pathname)||pathname.startsWith('/assets/')));
  }
});

async function networkPage(request, entry) {
  const cache = await caches.open(cacheName);
  try {
    const response = await fetch(request);
    if (response.ok) {
      await cache.put(entry, response.clone()).catch(() => {});
      return response;
    }
  } catch {}
  return await cache.match(entry) || Response.error();
}

async function staticAsset(request, immutable) {
  const cache = await caches.open(cacheName);
  const stored = await cache.match(request, { ignoreVary: true });
  if (immutable && stored) return stored;
  try {
    const response = await fetch(request);
    if (response.ok && !response.headers.get('content-type')?.includes('text/html')) {
      await cache.put(request, response.clone()).catch(() => {});
    }
    return response;
  } catch {
    return stored || Response.error();
  }
}
