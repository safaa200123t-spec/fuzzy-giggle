const CACHE_NAME = "smart-doctor-web-v4";
const RUNTIME_CACHE = "smart-doctor-runtime-v1";
const CORE_ASSETS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icon-192.png",
  "./icon-512.png",
  "./icon-maskable-512.png",
  "./apple-touch-icon.png",
];

// Assets required by the offline voice engine (WASM / JS) and by the app's
// optional CDN libraries. Piper model files (.onnx) live in OPFS, not here.
const RUNTIME_HOSTS = [
  "cdn.jsdelivr.net",
  "cdnjs.cloudflare.com",
  "fonts.googleapis.com",
  "fonts.gstatic.com",
  "cdn.tailwindcss.com",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      // Cache each asset independently so one transient failure cannot leave
      // the whole shell uncached.
      await Promise.all(
        CORE_ASSETS.map((asset) =>
          cache.add(new Request(asset, { cache: "reload" })).catch(() => {})
        )
      );
    })
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== CACHE_NAME && k !== RUNTIME_CACHE)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

function putSafe(cacheName, request, response) {
  if (!response) return;
  if (!(response.status === 200 || response.type === "opaque")) return;
  const copy = response.clone();
  caches.open(cacheName).then((cache) => cache.put(request, copy)).catch(() => {});
}

function runtimeCacheFirst(req) {
  return caches.match(req).then((hit) => {
    if (hit) {
      // Refresh in the background when online, keep serving the cached copy.
      fetch(req)
        .then((res) => putSafe(RUNTIME_CACHE, req, res))
        .catch(() => {});
      return hit;
    }
    return fetch(req)
      .then((res) => {
        putSafe(RUNTIME_CACHE, req, res);
        return res;
      })
      .catch(() => caches.match(req));
  });
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  if (RUNTIME_HOSTS.includes(url.hostname)) {
    event.respondWith(runtimeCacheFirst(req));
    return;
  }

  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          // Never let an error page replace the offline app shell.
          if (res && res.ok) putSafe(CACHE_NAME, "./index.html", res);
          return res;
        })
        .catch(() => caches.match("./index.html").then((hit) => hit || caches.match("./")))
    );
    return;
  }

  if (url.origin === location.origin) {
    event.respondWith(
      caches.match(req).then((hit) => {
        if (hit) return hit;
        return fetch(req).then((res) => {
          putSafe(CACHE_NAME, req, res);
          return res;
        });
      })
    );
  }
});
