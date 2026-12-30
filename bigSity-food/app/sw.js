// Minimal service worker: lets Android Chrome offer "Install app".
// It deliberately caches nothing, so every update to bigSity shows up right away.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
