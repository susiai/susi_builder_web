"use strict";

(() => {
	// Each open Builder page keeps the same small worker reachable. It opens
	// no storage and loads no Linux runtime until a client requests a shell.
	try {
		if (location.protocol !== "file:" && typeof SharedWorker !== "undefined") {
			const url = new URL("linux-worker.js?host=relay-v1", document.currentScript.src);
			let keeper;
			const connect = () => { keeper = new SharedWorker(url, { extendedLifetime: true }); };
			connect();
			window.addEventListener("pagehide", () => keeper.port.close());
			window.addEventListener("pageshow", event => { if (event.persisted) connect(); });
		}
	} catch { /* Browsers with opaque file origins use a document-owned host. */ }
	const frame = document.getElementById("site-menu");
	window.addEventListener("message", event => {
		if (event.source !== frame.contentWindow || event.origin !== window.origin ||
			event.data?.type !== "susi.navigation.layout") return;
		const { extraHeight, left, right } = event.data;
		if (!Number.isFinite(extraHeight) || extraHeight < 0 || extraHeight > 480) return;
		if (extraHeight && (!Number.isFinite(left) || !Number.isFinite(right) ||
			left < 0 || left >= right || right > frame.clientWidth)) return;
		frame.style.setProperty("--submenu-height", extraHeight + "px");
		frame.style.setProperty("--submenu-left", left + "px");
		frame.style.setProperty("--submenu-right", right + "px");
		frame.toggleAttribute("data-submenu-open", extraHeight > 0);
	});
})();
