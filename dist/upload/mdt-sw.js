/* Pass-through service worker — satisfies Chrome install criteria; no offline caching. */
self.addEventListener("install", (event) => {
  self.skipWaiting();
});
self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});
self.addEventListener("fetch", (event) => {
  // Fetched again from here, a request to the hub on the home network loses the page's permission for it.
  if (!event.request.url.startsWith(self.location.origin + "/")) return;
  event.respondWith(fetch(event.request));
});
