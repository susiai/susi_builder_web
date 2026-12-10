"use strict";

function mountGalleryUpload(tile, receive, notice, signal) {
	const input = tile.querySelector('input[type="file"]');
	const button = tile.querySelector("button");
	button.disabled = false;
	async function upload(files) {
		if (button.disabled || signal?.aborted) return;
		if (files.length !== 1 || !/\.zip$/i.test(files[0].name)) {
			notice("Choose one .zip file.", true);
			return;
		}
		button.disabled = true;
		notice("Reading " + files[0].name + "…");
		try { await receive(files[0]); }
		catch (error) { notice(error.message || String(error), true); }
		finally { button.disabled = Boolean(signal?.aborted); }
	}
	button.addEventListener("click", () => input.click(), { signal });
	input.addEventListener("change", () => {
		const files = Array.from(input.files);
		input.value = "";
		if (files.length) void upload(files);
	}, { signal });
	tile.addEventListener("dragover", event => {
		if (!event.dataTransfer.types.includes("Files")) return;
		event.preventDefault();
		event.dataTransfer.dropEffect = button.disabled ? "none" : "copy";
		tile.toggleAttribute("data-dragging", !button.disabled);
	}, { signal });
	tile.addEventListener("dragleave", event => {
		if (!tile.contains(event.relatedTarget)) tile.removeAttribute("data-dragging");
	}, { signal });
	tile.addEventListener("drop", event => {
		event.preventDefault();
		tile.removeAttribute("data-dragging");
		void upload(Array.from(event.dataTransfer.files));
	}, { signal });
	signal?.addEventListener("abort", () => { button.disabled = true; }, { once: true });
}
