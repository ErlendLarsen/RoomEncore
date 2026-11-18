// App-shell cache. Only registered over https. Never touches /api: live state always comes from the server.
const CACHE = "roomencore-shell-v1";

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(["/", "/manifest.webmanifest"])).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/")) return;
  if (e.request.mode === "navigate") {
    // Network first so a new release shows up; the cached shell only when the server is unreachable.
    e.respondWith(fetch(e.request).then((r) => { put("/", r.clone()); return r; }).catch(() => caches.match("/")));
    return;
  }
  // Hashed build assets, fonts and icons never change under the same name: cache first.
  e.respondWith(caches.match(e.request).then((hit) => hit ?? fetch(e.request).then((r) => {
    if (r.ok) put(e.request, r.clone());
    return r;
  })));
});

function put(key, res) { void caches.open(CACHE).then((c) => c.put(key, res)); }
