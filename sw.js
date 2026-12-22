// Offline support for the published site. Network first: online you always get the latest version, the copies
// in the cache are used only without a connection. FILES is also the list the Pages workflow publishes.
const FILES = ["index.html", "style.css", "icon.svg", "core.js", "sounds.js", "js/song-structure.js", "generate.js", "js/project-format.js", "js/history.js", "js/mixer.js", "js/transport.js", "js/projects.js", "app.js", "roll.js", "lessons.js", "vocals.js",
  "sounds/index.js", "sounds/surge-any.js", "sounds/instruments.js", "sounds/studio-instruments.js", "sounds/surge-studio.js",
  "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png", "icons/maskable-512.png", "icons/apple-touch-icon.png"];
const CACHE = 'glowbeat';

self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES))); });
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET' || new URL(r.url).origin !== location.origin) return;
  e.respondWith(fetch(r)
    .then(res => { if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(r, copy)); } return res; })
    .catch(() => caches.match(r, { ignoreSearch: true }).then(hit => hit ?? (r.mode === 'navigate' ? caches.match('index.html') : Response.error()))));
});
