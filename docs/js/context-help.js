"use strict";

(() => {
	const circle = ".info-button[interestfor]";
	const guide = ".info-panel[popover]";
	const nativeInterest = "interestForElement" in HTMLButtonElement.prototype;
	const openGuides = new Map();
	let positionFrame = 0;

	function positionGuide(panel, button) {
		const anchor = button.getBoundingClientRect();
		const viewport = window.visualViewport;
		const gutter = 8;
		const left = (viewport?.offsetLeft ?? 0) + gutter;
		const top = (viewport?.offsetTop ?? 0) + gutter;
		const width = (viewport?.width ?? document.documentElement.clientWidth) - 2 * gutter;
		const bottom = top + (viewport?.height ?? document.documentElement.clientHeight) - 2 * gutter;
		const below = Math.max(0, bottom - Math.max(top, anchor.bottom));
		const above = Math.max(0, Math.min(bottom, anchor.top) - top);

		// The popover can open even when its implicit CSS anchor is unavailable.
		// Override the positioning independently of the stylesheet and measure the guide at its normal height.
		Object.assign(panel.style, {
			position: "fixed",
			positionArea: "none",
			positionTryFallbacks: "none",
			justifySelf: "auto",
			inset: "auto",
			margin: "0",
			left: `${left}px`,
			maxWidth: `${Math.max(0, width)}px`,
			maxHeight: "",
			translate: ""
		});
		const box = panel.getBoundingClientRect();
		const openBelow = box.height <= below || below >= above;
		const available = openBelow ? below : above;
		const x = Math.max(left, Math.min(anchor.left, left + width - box.width));
		// Keep the panel flush with the button so the pointer can reach links inside it.
		const y = openBelow ? Math.max(top, anchor.bottom) : Math.min(bottom, anchor.top);
		panel.style.left = `${x}px`;
		panel.style.top = `${y}px`;
		panel.style.translate = openBelow ? "" : "0 -100%";
		if (box.height > available) panel.style.maxHeight = `${available}px`;
	}

	function schedulePositions() {
		if (positionFrame || !openGuides.size) return;
		positionFrame = requestAnimationFrame(() => {
			positionFrame = 0;
			for (const [panel, button] of openGuides) {
				if (panel.matches(":popover-open") && button.isConnected) positionGuide(panel, button);
				else openGuides.delete(panel);
			}
		});
	}

	document.addEventListener("interest", event => {
		const { source, target } = event;
		if (!source?.matches(circle) || !target.matches(guide)) return;
		openGuides.set(target, source);
		schedulePositions();
		// Preserve the polyfill's light dismissal behavior around the invoking button.
		if (!nativeInterest) source.popoverTargetElement = target;
	}, true);

	document.addEventListener("beforetoggle", event => {
		const { source, target } = event;
		if (!target.matches(guide)) return;
		if (event.newState === "closed") openGuides.delete(target);
		else if (source?.matches(circle)) {
			openGuides.set(target, source);
			schedulePositions();
		}
	}, true);

	window.addEventListener("scroll", schedulePositions, { capture: true, passive: true });
	window.addEventListener("resize", schedulePositions);
	window.visualViewport?.addEventListener("scroll", schedulePositions, { passive: true });
	window.visualViewport?.addEventListener("resize", schedulePositions);

	// Hover and keyboard focus are independent. A mouse click must not move focus
	// to the circle and reopen a guide that was just dismissed with Escape.
	document.addEventListener("mousedown", event => {
		if (event.button === 0 && event.target.closest(circle)) event.preventDefault();
	});

	if (nativeInterest) {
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

	// Clicking the circle has no separate action.
	document.addEventListener("click", event => {
		if (event.target.closest(circle)) event.preventDefault();
	});

	const script = document.createElement("script");
	script.src = "js/vendor/interestfor-1.0.14.min.js";
	document.head.append(script);
})();
