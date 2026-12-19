// オフラインでも開けるように保存する。ページ類はネットワーク優先で、ブラウザの保存分を使わずに取る。
const CACHE_PREFIX = 'fusioncore-';
const CACHE = CACHE_PREFIX + 'v2';
const FILES = [
    './', 'index.html', 'style.css', 'script.js', 'save-store.js', 'icons.js', 'version-history.js', 'version.json',
    'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png',
    'lib/break_infinity.min.js', 'lib/inter-latin-400-normal.woff2', 'lib/inter-latin-700-normal.woff2', 'lib/inter-latin-900-normal.woff2'
];

self.addEventListener('install', (e) => {
    e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'no-cache' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
    e.waitUntil(caches.keys()
        .then((keys) => Promise.all(keys.filter((k) => k.startsWith(CACHE_PREFIX) && k !== CACHE).map((k) => caches.delete(k))))
        .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
    const req = e.request;
    if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
    const fresh = req.mode === 'navigate'
        ? new Request(req.url, { cache: 'no-cache', credentials: 'same-origin' })
        : new Request(req, { cache: 'no-cache' });
    e.respondWith(
        fetch(fresh).then((res) => {
            if (res.ok) {
                const copy = res.clone();
                caches.open(CACHE).then((c) => c.put(req, copy));
            }
            return res;
        }).catch(() => caches.match(req, { ignoreSearch: true }).then((r) => r || caches.match('index.html')))
    );
});
