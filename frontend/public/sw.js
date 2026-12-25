/* TubeIQ service worker: installable PWA + offline app shell.
 * Never caches /api/ or authenticated mutations.
 */
const CACHE_NAME = "tubeiq-shell-v1";
const SHELL = [
  "/",
  "/index.html",
  "/site.webmanifest",
  "/logo.svg",
  "/icon-192.png",
  "/icon-512.png",
  "/apple-touch-icon.png",
  "/og-image.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      await Promise.all(
        SHELL.map((url) =>
          cache.add(new Request(url, { cache: "reload" })).catch(() => {
            /* ignore individual precache failures */
          }),
        ),
      );
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)));
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  // Never intercept API calls (auth, AI, YouTube, billing, thumbnails, etc.).
  if (url.pathname.startsWith("/api/") || url.pathname === "/api") return;

  // App navigations: network-first with offline shell fallback.
  if (request.mode === "navigate") {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        try {
          const fresh = await fetch(request);
          if (fresh && fresh.ok) {
            cache.put("/index.html", fresh.clone()).catch(() => {});
          }
          return fresh;
        } catch {
          return (
            (await cache.match("/index.html")) ||
            (await cache.match("/")) ||
            new Response("TubeIQ is offline. Please reconnect and try again.", {
              status: 503,
              headers: { "Content-Type": "text/plain; charset=utf-8" },
            })
          );
        }
      })(),
    );
    return;
  }

  // Static same-origin assets: cache-first, then network (and cache).
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(request);
      if (cached) return cached;
      try {
        const response = await fetch(request);
        if (response && response.ok && response.type === "basic") {
          cache.put(request, response.clone()).catch(() => {});
        }
        return response;
      } catch {
        return (
          cached ||
          new Response("", {
            status: 504,
            statusText: "Offline",
          })
        );
      }
    })(),
  );
});
