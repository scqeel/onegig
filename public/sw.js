// OneGig Service Worker (v2 - Network-Only App Assets + Web Push)
// Never caches HTML/JS/CSS bundles so installed PWA users always get the latest deployment immediately.
const SW_VERSION = "onegig-v2-network-only";

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      // Purge all legacy caches (e.g. onegig-v1 or old runtime caches) from installed devices.
      if (typeof caches !== "undefined") {
        const cacheNames = await caches.keys();
        await Promise.all(cacheNames.map((name) => caches.delete(name)));
      }
      await self.clients.claim();
    })()
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

self.addEventListener("push", (event) => {
  const data = event.data ? event.data.json() : {};
  const title = data.title || "OneGig";
  const options = {
    body: data.message || "New notification!",
    icon: "/icon-192.png",
    badge: "/icon-192.png",
    data: data.url || "/",
    vibrate: [200, 100, 200, 100, 200, 100, 200],
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const urlToOpen = event.notification.data || "/";

  event.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then((windowClients) => {
      for (let i = 0; i < windowClients.length; i++) {
        const client = windowClients[i];
        if (client.url === urlToOpen && "focus" in client) {
          return client.focus();
        }
      }
      if (clients.openWindow) {
        let finalUrl = urlToOpen;
        try {
          const parsed = new URL(urlToOpen, self.location.origin);
          if (parsed.origin !== self.location.origin) {
            console.warn("Blocked opening cross-origin URL from notification:", urlToOpen);
            finalUrl = "/";
          } else {
            finalUrl = parsed.href;
          }
        } catch {
          finalUrl = "/";
        }
        return clients.openWindow(finalUrl);
      }
    })
  );
});
