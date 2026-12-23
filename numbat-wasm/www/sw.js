const CACHE_NAME = "numbat-pwa-v1";

const APP_SHELL = [
    "./",
    "./index.html",
    "./index.js",
    "./main.css",
    "./terminal.css",
    "./jquery.min.js",
    "./jquery.terminal.min.js",
    "./jquery.mousewheel-min.js",
    "./keyboardevent-key-polyfill.js",
    "./numbat.svg",
    "./icon.svg",
    "./numbat-192x192.png",
    "./numbat-512x512.png",
    "./apple-touch-icon.png",
    "./manifest.webmanifest",
    "./pkg/numbat_wasm.js",
    "./pkg/numbat_wasm_bg.wasm",
];

self.addEventListener("install", (event) => {
    event.waitUntil(
        caches
            .open(CACHE_NAME)
            .then((cache) =>
                Promise.allSettled(
                    APP_SHELL.map((url) => cache.add(url))
                )
            )
            .then(() => self.skipWaiting())
    );
});

self.addEventListener("activate", (event) => {
    event.waitUntil(
        caches
            .keys()
            .then((keys) =>
                Promise.all(
                    keys
                        .filter((key) => key !== CACHE_NAME)
                        .map((key) => caches.delete(key))
                )
            )
            .then(() => self.clients.claim())
    );
});

self.addEventListener("fetch", (event) => {
    const { request } = event;
    if (request.method !== "GET") {
        return;
    }

    const url = new URL(request.url);
    // Only cache same-origin requests (leave live exchange rates and external origins alone).
    if (url.origin !== self.location.origin) {
        return;
    }

    // Network-first for HTML navigations so deploys are picked up immediately when online.
    if (request.mode === "navigate") {
        event.respondWith(
            fetch(request)
                .then((response) => {
                    if (response && response.ok) {
                        const copy = response.clone();
                        caches.open(CACHE_NAME).then((cache) => cache.put("./index.html", copy));
                    }
                    return response;
                })
                .catch(() => caches.match("./index.html").then((cached) => cached || caches.match("./")))
        );
        return;
    }

    // Stale-while-revalidate for same-origin static assets (JS, CSS, WASM, icons).
    event.respondWith(
        caches.match(request).then((cached) => {
            const networkFetch = fetch(request)
                .then((response) => {
                    if (response && response.ok) {
                        const copy = response.clone();
                        caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
                    }
                    return response;
                })
                .catch(() => cached);

            return cached || networkFetch;
        })
    );
});
