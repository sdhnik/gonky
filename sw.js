// Гра відкривається й без інтернету. З інтернетом завжди беремо свіжі файли, щоб у друзів була однакова версія.
const CACHE = 'gonky-2';
const FILES = ['./', 'css/game.css', 'fonts/vga.woff2', 'vendor/trystero.js', 'manifest.webmanifest', 'img/icon-192.png', 'img/icon-32.png',
  ...['config', 'input', 'link', 'lobby', 'main', 'pack', 'render', 'room', 'sim', 'sound', 'track'].map(f => `js/${f}.js`)];
addEventListener('install', e => { skipWaiting(); e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'no-cache' }))))); });
addEventListener('activate', e => e.waitUntil((async () => { for (const k of await caches.keys()) if (k.startsWith('gonky-') && k !== CACHE) await caches.delete(k); await clients.claim(); })()));
addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || !u.href.startsWith(registration.scope)) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE), key = u.origin + u.pathname, saved = await c.match(key);
    const fresh = fetch(u.href, { cache: 'no-cache' }).then(r => { if (r.ok) e.waitUntil(c.put(key, r.clone())); return r; });
    if (!saved) return fresh;
    const slow = new Promise(r => setTimeout(r, 4000, saved));        // зв'язок ледь живий: граємо зі збереженого
    return Promise.race([fresh.catch(() => saved), slow]);
  })());
});
