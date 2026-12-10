"use strict";

async function playEmitterAudio(vfs, entry, signal, report) {
	signal.throwIfAborted();
	if (entry.kind === "speech") {
		if (typeof pageSettings === "undefined") await loadBuilderScript("page-settings.js");
		if (typeof transformerModelAssets === "undefined") await loadBuilderScript("transformer-model-assets.js");
		if (typeof tts === "undefined") await loadBuilderScript("tts.js");
		const settings = await tts.activeSettings(vfs);
		if (!settings) throw new Error("Set up speech output in Voice Models and try again.");
		return tts.play(vfs, settings, entry.text, signal, report);
	}
	let fileUrl;
	if (entry.path) {
		const mime = emitterSoundType(entry.path);
		const { bytes } = await vfs.fileSystem.readFile(entry.path);
		if (bytes.byteLength > 25 * 1024 * 1024) throw new Error("Choose an audio file up to 25 MiB.");
		signal.throwIfAborted();
		fileUrl = URL.createObjectURL(new Blob([bytes], { type: mime }));
	}
	const audio = new Audio(fileUrl || "sounds/robot-chime.wav");
	try {
		await new Promise((resolve, reject) => {
			const stop = () => finish(signal.reason);
			function finish(error) {
				signal.removeEventListener("abort", stop);
				if (error) reject(error);
				else resolve();
			}
			audio.onended = () => finish();
			audio.onerror = () => finish(new Error("This audio file could not be played in this browser."));
			signal.addEventListener("abort", stop, { once: true });
			audio.play().catch(error => finish(error.name === "NotAllowedError"
				? new Error("The browser blocked audio. Use Play in Emitter activity.") : error));
		});
	} finally {
		audio.pause();
		if (fileUrl) URL.revokeObjectURL(fileUrl);
	}
}

function mountEmitterActivity(panel, output, { alertWindow, signal, instanceId, kind, onPendingQuestion } = {}) {
	const list = panel.querySelector("[data-emitter-list]");
	const status = panel.querySelector("[data-emitter-status]");
	const stop = panel.querySelector("[data-emitter-stop]");
	const filter = panel.querySelector("[data-emitter-filter]");
	let entries = [], playback, seen, request = 0;
	const rendered = new Map();
	const eventKey = entry => JSON.stringify([entry.instanceId, entry.id]);
	const date = new Intl.DateTimeFormat(undefined, { dateStyle: "short", timeStyle: "short" });
	const notice = (text, error = false) => {
		status.textContent = text;
		status.toggleAttribute("data-error", error);
	};
	const el = (tag, text, className) => {
		const node = document.createElement(tag);
		if (text) node.textContent = text;
		if (className) node.className = className;
		return node;
	};

	async function play(entry, automatic = false) {
		if (playback && automatic) return;
		playback?.abort();
		const controller = playback = new AbortController();
		stop.hidden = false;
		notice("Playing " + (emitterTools.get(entry.kind)?.title ?? entry.kind) + "…");
		try {
			const signal = entry.kind === "speech" ? controller.signal : AbortSignal.any([controller.signal, AbortSignal.timeout(120_000)]);
			await playEmitterAudio(output.vfs, entry, signal, message => {
				if (playback === controller) notice(message);
			});
			if (playback === controller) notice("Audio finished.");
		} catch (error) {
			if (controller.signal.aborted || playback !== controller) return;
			notice(error.message || String(error), true);
			if (automatic && alertWindow && !alertWindow.open) alertWindow.show();
		} finally {
			if (playback === controller) {
				playback = undefined;
				stop.hidden = true;
			}
		}
	}

	stop.addEventListener("click", () => {
		playback?.abort();
		notice("Audio stopped.");
	});

	function row(entry) {
		const item = el("li", "", "emitter-entry");
		const heading = el("header", "", "emitter-entry-heading");
		heading.append(el("strong", (emitterTools.get(entry.kind)?.title ?? entry.kind)));
		if (entry.urgency) {
			const marks = { info: "ⓘ Info", warning: "⚠ Warning", urgent: "⚠ Urgent" };
			const indicator = el("span", marks[entry.urgency], "emitter-urgency");
			indicator.dataset.level = entry.urgency;
			heading.append(indicator);
		}
		item.append(heading, el("small", `${entry.agent} · ${date.format(entry.createdAt)}`, "emitter-entry-source"),
			el("p", entry.text ?? (entry.path || "Built-in chime")));
		if (entry.kind === "speech" || entry.kind === "sound") {
			const button = el("button", "Play", "emitter-secondary");
			button.type = "button";
			button.onclick = () => void play(entry);
			item.append(button);
		}
		if (entry.kind === "question" && entry.answer !== undefined) {
			item.append(el("strong", "Answer: " + entry.answer));
		} else if (entry.kind === "question") {
			const choices = el("div", "", "emitter-choices");
			for (const option of entry.options) {
				const button = el("button", option, "emitter-secondary");
				button.type = "button";
				button.onclick = async () => {
					for (const control of choices.children) control.disabled = true;
					try { await output.answer(entry.id, option, entry.instanceId); }
					catch (error) {
						notice(error.message || String(error), true);
						for (const control of choices.children) control.disabled = false;
						void refresh();
					}
				};
				choices.append(button);
			}
			item.append(choices);
		}
		return item;
	}

	function render() {
		const visible = entries.filter(entry => !filter?.value || entry.kind === filter.value);
		if (!visible.length) {
			list.replaceChildren(el("li", "No emitter activity yet.", "emitter-empty"));
			rendered.clear();
			return;
		}
		const rows = visible.map(entry => {
			const cached = rendered.get(eventKey(entry));
			if (cached && cached.answer === entry.answer && cached.agent === entry.agent) return cached.node;
			const node = row(entry);
			rendered.set(eventKey(entry), { answer: entry.answer, agent: entry.agent, node });
			return node;
		});
		const current = [...list.children];
		if (rows.length !== current.length || rows.some((node, index) => node !== current[index])) list.replaceChildren(...rows);
		const visibleIds = new Set(visible.map(eventKey));
		for (const id of rendered.keys()) if (!visibleIds.has(id)) rendered.delete(id);
	}

	async function refresh() {
		const token = ++request;
		try {
			const latest = (await output.read(instanceId)).filter(entry =>
				(!instanceId || entry.instanceId === instanceId) && (!kind || entry.kind === kind)).reverse();
			if (request !== token || signal?.aborted) return;
			const newAlert = seen && latest.some(entry => !entry.imported && !seen.has(eventKey(entry)) &&
				(entry.kind === "notification" || (entry.kind === "question" && entry.answer === undefined)));
			seen = new Set(latest.map(eventKey));
			entries = latest;
			onPendingQuestion?.(latest.find(entry => entry.kind === "question" && entry.answer === undefined));
			render();
			if (newAlert && alertWindow && !alertWindow.open) alertWindow.show();
		} catch (error) {
			notice(error.message || String(error), true);
		}
	}

	filter?.addEventListener("change", render);
	output.addEventListener("change", refresh, { signal });
	window.addEventListener("focus", refresh, { signal });
	window.addEventListener("pageshow", refresh, { signal });
	window.addEventListener("pagehide", () => playback?.abort(), { signal });
	const poll = !output.channel && setInterval(refresh, 2000);
	signal?.addEventListener("abort", () => { clearInterval(poll); playback?.abort(); }, { once: true });
	void refresh();
	return { play, refresh };
}
