"use strict";

(() => {
	const circle = ".info-button[interestfor]";
	// Hover and keyboard focus are independent. A mouse click must not move focus
	// to the circle and reopen a guide that was just dismissed with Escape.
	document.addEventListener("mousedown", event => {
		if (event.button === 0 && event.target.closest(circle)) event.preventDefault();
	});

	if ("interestForElement" in HTMLButtonElement.prototype) {
		document.addEventListener("touchend", event => {
			const panel = event.target.closest(circle)?.interestForElement;
			if (!panel?.matches(":popover-open")) return;
			// Keep a long-pressed guide readable when the finger lifts. A tap
			// outside still dismisses it, and links in the guide stay usable.
			const keepOpen = loss => loss.preventDefault();
			panel.addEventListener("loseinterest", keepOpen, { once: true });
			setTimeout(() => panel.removeEventListener("loseinterest", keepOpen), 0);
		}, { passive: true });
		return;
	}

	// Let the browser treat the circle as part of the open panel for light dismissal.
	// The fallback opens it on interest. Clicking the circle has no separate action.
	document.addEventListener("interest", event => {
		if (event.source?.matches(circle)) event.source.popoverTargetElement = event.target;
	}, true);
	document.addEventListener("click", event => {
		if (event.target.closest(circle)) event.preventDefault();
	});

	const script = document.createElement("script");
	script.src = "js/vendor/interestfor-1.0.14.min.js";
	document.head.append(script);
})();
