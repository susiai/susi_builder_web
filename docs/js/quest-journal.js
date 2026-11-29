"use strict";

// Only the small progress store is shared by ordinary Builder pages. The tutorial
// and its styles load on the board or while a quest is being tracked.
globalThis.questJournal = (() => {
	const board = document.body.id === "quests-page";
	const enabled = window === window.top && !(document.body.id === "preview-page" && new URLSearchParams(location.search).get("menu") === "false");
	const key = "journal";
	let database, channel, runtime, initialRead;
	let state = { revision: 0, runs: {}, cleared: {}, active: null };
	if (enabled && "BroadcastChannel" in window) {
		try { channel = new BroadcastChannel("susi.quest-journal.v1"); }
		catch { /* Re-read progress on focus when this origin cannot broadcast. */ }
	}

	function open() {
		return database ??= new Promise((resolve, reject) => {
			const request = indexedDB.open("susi.quest-journal.v1", 1);
			request.onupgradeneeded = () => request.result.createObjectStore(key);
			request.onsuccess = () => resolve(request.result);
			request.onerror = () => reject(request.error);
		});
	}

	function loadGuide() {
		if (runtime) return runtime;
		const style = document.createElement("link");
		style.rel = "stylesheet"; style.href = "css/quest-guide.css";
		document.head.append(style);
		runtime = new Promise((resolve, reject) => {
			const script = document.createElement("script");
			script.src = "js/quests.js";
			script.onload = resolve;
			script.onerror = () => reject(new Error("Could not load the quest guide. Reload to try again."));
			document.head.append(script);
		});
		return runtime;
	}

	async function access(edit) {
		const db = await open();
		const next = await new Promise((resolve, reject) => {
			const transaction = db.transaction(key, edit ? "readwrite" : "readonly");
			const store = transaction.objectStore(key);
			const request = store.get(key);
			let result, changed = false;
			request.onsuccess = () => {
				result = request.result ?? { revision: 0, runs: {}, cleared: {}, active: null };
				if (edit && edit(result)) {
					result.revision++;
					store.put(result, key);
					changed = true;
				}
			};
			transaction.oncomplete = () => resolve({ result, changed });
			transaction.onabort = () => reject(transaction.error || new Error("Quest progress could not be saved."));
		});
		if (next.result.revision >= state.revision) state = next.result;
		initialRead ??= next.result;
		if (next.changed) channel?.postMessage(state.revision);
		if (board || state.active) await loadGuide();
		if (runtime) window.dispatchEvent(new Event("quest-journal-update"));
		return state;
	}
	function problem(error) {
		const status = document.querySelector("#quest-board-status, #quest-guide-status");
		if (status) status.textContent = error.message || "Quest progress is unavailable in this browser.";
	}
	function refresh() { return access().catch(problem); }
	if (channel) channel.onmessage = refresh;
	if (enabled) {
		window.addEventListener("focus", refresh);
		window.addEventListener("pageshow", event => { if (event.persisted) refresh(); });
	}
	const ready = enabled ? refresh() : Promise.resolve();
	async function captureAttempt() {
		// Bind a pending action to the run at submission, even on a freshly opened page.
		if (initialRead) return state.runs[state.active]?.attempt;
		await ready;
		return initialRead?.runs[initialRead.active]?.attempt;
	}
	async function reportAttempt(started, event, details) {
		const attempt = await started;
		if (!attempt) return;
		await ready;
		await globalThis.questJournal.signal?.(event, { ...details, attempt });
	}
	return { get state() { return state; }, change: access, problem, ready, captureAttempt, reportAttempt };
})();
