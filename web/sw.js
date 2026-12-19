// Minimal offline shell service worker. API calls always go to the network.
const CACHE = "northstar-shell-v4";
const SHELL = [
  "/",
  "/web/design.css",
  "/web/main.js",
  "/web/api.js",
  "/web/store.js",
  "/web/toast.js",
  "/web/drawer.js",
  "/web/wizard.js",
  "/web/components/table.js",
  "/web/components/format.js",
  "/web/components/job-drawer.js",
  "/web/components/resume-review.js",
  "/web/components/profile-rules.js",
  "/web/pages/prepare.js",
  "/web/pages/outreach.js",
  "/web/pages/today.js",
  "/web/pages/jobs.js",
  "/web/pages/applications.js",
  "/web/pages/profile.js",
  "/web/pages/settings.js",
  "/web/pages/settings-advanced.js",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .catch(() => {}),
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith("/api/"))
    return;
  event.respondWith(
    fetch(request).catch(() =>
      caches.match(request).then((cached) => cached || caches.match("/")),
    ),
  );
});
