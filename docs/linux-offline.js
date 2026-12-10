"use strict";

// Only app_build_unkernel-linux-bash.html is in this worker's scope. Runtime images have a separate, release-pinned cache.
const shellCache = "susi-linux-page-v21";
const shell = new Set([
    "app_build_unkernel-linux-bash.html", "css/webstation.css", "css/select.css", "css/context-help.css", "css/console.css", "css/prompt-chat.css",
    "fonts/geist-latin.woff2", "fonts/barlow-condensed-800.woff2", "fonts/barlow-condensed-800-italic.woff2",
    "js/vendor/xterm-6.0.0.css", "js/vendor/xterm-6.0.0.js", "js/vendor/xterm-addon-fit-0.11.0.js",
    "js/quest-journal.js", "js/quests.js", "css/quest-guide.css", "assets/quest-firefly.webp", "js/script-loader.js",
    "js/context-help.js", "js/vendor/interestfor-1.0.14.min.js",
    "js/vfs.js", "js/console-chat.js", "js/console-terminal.js", "js/linux.js", "js/linux-runtime.js", "js/linux-scrollback.js",
    "js/workspace-config-store.js", "js/unkernel-relay.js", "js/linux-client.js", "js/linux-host.js", "js/linux-worker.js", "js/vfs-projects.js", "js/susi-unkernel-fs.js", "js/navigation-frame.js", "navigation.html", "js/navigation.js",
    "js/unkernel-relay-probe.js", "js/select-picker.js", "img/susi26_black_small.png", "favicon.svg", "favicon.ico"
].map(path => new URL(path, self.location.href).href));

self.addEventListener("install", event => event.waitUntil((async () => {
    const cache = await caches.open(shellCache);
    await cache.addAll(Array.from(shell, url => new Request(url, { cache: "reload" })));
    await self.skipWaiting();
})()));

self.addEventListener("activate", event => event.waitUntil((async () => {
    await caches.delete("susi-linux-page-v1");
    await caches.delete("susi-linux-page-v2");
    await caches.delete("susi-linux-page-v3");
    await caches.delete("susi-linux-page-v4");
    await caches.delete("susi-linux-page-v5");
    await caches.delete("susi-linux-page-v6");
    await caches.delete("susi-linux-page-v7");
    await caches.delete("susi-linux-page-v8");
    await caches.delete("susi-linux-page-v9");
    await caches.delete("susi-linux-page-v10");
    await caches.delete("susi-linux-page-v11");
    await caches.delete("susi-linux-page-v12");
    await caches.delete("susi-linux-page-v13");
    await caches.delete("susi-linux-page-v14");
    await caches.delete("susi-linux-page-v15");
    await caches.delete("susi-linux-page-v16");
    await caches.delete("susi-linux-page-v17");
    await caches.delete("susi-linux-page-v18");
    await caches.delete("susi-linux-page-v19");
    await caches.delete("susi-linux-page-v20");
    await self.clients.claim();
})()));
self.addEventListener("fetch", event => {
    const url = new URL(event.request.url);
    url.search = "";
    if (event.request.method !== "GET" || !shell.has(url.href)) return;
    event.respondWith((async () => {
        const cache = await caches.open(shellCache);
        try {
            const response = await fetch(event.request);
            if (response.ok) await cache.put(url.href, response.clone());
            return response;
        } catch (error) {
            const saved = await cache.match(url.href);
            if (saved) return saved;
            throw error;
        }
    })());
});
