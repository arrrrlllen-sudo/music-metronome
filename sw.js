"use strict";

// Increment the version when the offline files change.
const cachePrefix = "tempo-studio-shell-";
const cacheName = cachePrefix + "v1";
const home = new URL("./", self.registration.scope).href;
const index = new URL("index.html", home).href;
const assets = [
  "./", "style.css", "metronome.js", "offline.js", "manifest.webmanifest",
  "app-192.png", "app-512.png", "apple-touch-icon.png",
].map(path => new URL(path, home).href);

self.addEventListener("install", event => {
  event.waitUntil(saveApp());
});

async function saveApp() {
  // A private Site can serve a login page with HTTP 200 when a session expires.
  // The new worker activates only after every validated resource has been stored.
  const cache = await caches.open(cacheName);
  await Promise.all(assets.map(async url => {
    const response = await fetch(url, {cache: "reload", credentials: "same-origin"});
    if (!response.ok || response.redirected) throw new Error("App file unavailable");
    if (url === home) {
      const html = await response.clone().text();
      if (!html.includes('name="application-name" content="节拍器"')) throw new Error("App page unavailable");
    } else if (response.headers.get("content-type")?.includes("text/html")) {
      throw new Error("Unexpected HTML in app file");
    }
    // Drain each response immediately so remaining requests can use its connection.
    await cache.put(url, response);
  }));
  await self.skipWaiting();
}

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(cachePrefix) && key !== cacheName)
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", event => {
  const request = event.request;
  const key = request.url === index ? home : request.url;
  if (request.method !== "GET" || !assets.includes(key)) return;
  event.respondWith((async () => {
    try {
      return await fetch(request);
    } catch {
      const cache = await caches.open(cacheName);
      return await cache.match(key, {ignoreVary: true}) || Response.error();
    }
  })());
});
