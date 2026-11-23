// App-shell cache. Only registered over https. Never touches /api: live state always comes from the server.
const CACHE = "roomencore-shell-v2";

// Precache the shell and the hashed assets it references, so offline works from the first visit.
self.addEventListener("install", (e) => {
  e.waitUntil(fetch("/").then((r) => (r.ok ? r.text() : ""))
    .then((html) => {
      const assets = [...new Set(html.match(/\/assets\/[^"'\s>]+/g) ?? [])];
      return caches.open(CACHE).then((c) => c.addAll(["/", "/manifest.webmanifest", ...assets]));
    })
    .then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith("roomencore-shell-") && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/")) return;
  if (e.request.mode === "navigate") {
    // Network first so a new release shows up; the cached shell only when the server is unreachable.
    e.respondWith(fetch(e.request).then((r) => { if (r.ok) put("/", r.clone()); return r; }).catch(() => caches.match("/")));
    return;
  }
  // Hashed build assets, fonts and icons never change under the same name: cache first.
  e.respondWith(caches.match(e.request).then((hit) => hit ?? fetch(e.request).then((r) => {
    if (r.ok) put(e.request, r.clone());
    return r;
  })));
});

function put(key, res) { void caches.open(CACHE).then((c) => c.put(key, res)); }
