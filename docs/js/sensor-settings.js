"use strict";

(async () => {
	const mic = id => document.getElementById("sensor-" + id);

	function bindPrompt(controls, source, overrides) {
		const editor = document.getElementById("sensor-prompt-editor").content.firstElementChild.cloneNode(true);
		const input = editor.querySelector("textarea"), save = editor.querySelector("button");
		const status = editor.querySelector("[role=status]");
		input.id = source + "-agent-prompt";
		editor.querySelector("label").htmlFor = input.id;
		let saved = sensorPrompt(source, overrides);
		input.value = saved;
		input.addEventListener("input", () => {
			save.disabled = input.value === saved;
			status.textContent = "";
		});
		editor.querySelector("form").addEventListener("submit", async event => {
			event.preventDefault();
			if (save.disabled) return;
			input.readOnly = save.disabled = true;
			const text = input.value.trim() ? input.value : undefined;
			const ok = await pageSettings.save("sensorPrompts", { [source]: text });
			input.readOnly = false;
			if (ok) {
				saved = text ?? defaultSensorPrompts[source];
				input.value = saved;
			}
			save.disabled = input.value === saved;
			status.textContent = ok ? "Prompt saved." : "Could not save this prompt. Try again.";
		});
		controls.after(editor);
	}

	const lifetime = new AbortController();
	let retention;
	window.addEventListener("pagehide", () => lifetime.abort(), { once: true });
	window.addEventListener("pageshow", event => { if (event.persisted) location.reload(); });

	function retentionEditor(queue, field) {
		const editor = document.getElementById("sensor-retention-editor").content.firstElementChild.cloneNode(true);
		const form = editor.querySelector("form"), input = form.querySelector("input"), saved = editor.querySelector(".saved");
		const select = editor.querySelector("select"), expiry = editor.querySelector(".expiry"), receipts = editor.querySelector(".receipts");
		input.id = queue.sensor + "-retention";
		input.value = sensorRetention(retention[queue.sensor], queue.sensor);
		form.addEventListener("submit", async event => {
			event.preventDefault();
			const seconds = input.valueAsNumber;
			if (!form.reportValidity() || sensorRetention(seconds) !== seconds) return;
			const ok = await pageSettings.save("sensorRetention", { [queue.sensor]: seconds });
			saved.textContent = ok ? "Saved for new readings." : "Could not save retention.";
		});
		field("controls").after(editor);
		let rows = [];
		function showReceipts() {
			const row = rows.find(row => row.id === select.value);
			receipts.replaceChildren();
			expiry.textContent = row ? "Expires " + new Date(sensorExpiry(row)).toLocaleString() + " · " +
				(row.reviewUntil ? "In review" : row.deliveredTo ? "Delivered to " + row.deliveredTo : row.dismissedAt ? "Dismissed from Chat" : "Available to Chat") : "";
			if (!row) return;
			const items = (row.agentReceipts ?? []).map(receipt =>
				receipt.skipped ? receipt.name + " · Skipped while busy" :
					receipt.name + " · " + receipt.instanceId + " · Log/" + receipt.log + ".json" + (receipt.receivedAt ? " · " + new Date(receipt.receivedAt).toLocaleString() : " · Existing log"));
			for (const key of row.skippedChats ?? []) items.push("Chat " + key + " · Skipped while busy");
			for (const text of items.length ? items : ["No recorded agent receipts."]) {
				const li = document.createElement("li"); li.textContent = text; receipts.append(li);
			}
		}
		select.onchange = showReceipts;
		return retained => {
			rows = retained;
			const previous = select.value;
			select.replaceChildren(...rows.slice().reverse().map(row => new Option(
				new Date(row.capturedAt).toLocaleString() + " · " + row.text.slice(0, 65), row.id)));
			select.disabled = !rows.length;
			if (!rows.length) select.add(new Option("No retained readings", ""));
			else if (rows.some(row => row.id === previous)) select.value = previous;
			showReceipts();
		};
	}

	function bindQueue(field, queue, label = queue.sensor) {
		mountSensorStack(field, queue, label, lifetime.signal, retentionEditor(queue, field));
	}

	try {
		const vfs = await window.vfsReady;
		const [saved, prompts, savedRetention] = await Promise.all(["sensors", "sensorPrompts", "sensorRetention"].map(key => pageSettings.read(key)));
		retention = savedRetention;
		lifetime.signal.throwIfAborted();
		const automation = new AutomationStorage(vfs);
		lifetime.signal.addEventListener("abort", () => automation.channel?.close(), { once: true });
		vfs.addEventListener("reset", () => lifetime.abort(), { signal: lifetime.signal });
		const queueFor = name => {
			const queue = new SensorDeliveryQueue(vfs, name);
			const collect = rows => automation.collect(queue, lifetime.signal, rows).catch(error => {
				if (!lifetime.signal.aborted) {
					const field = document.getElementById((name === "microphone" ? "sensor" : name) + "-error");
					field.textContent = error.message || String(error);
				}
			});
			queue.addEventListener("deliver", event => collect([event.detail]), { signal: lifetime.signal });
			window.addEventListener("pageshow", () => collect(), { signal: lifetime.signal });
			collect();
			return queue;
		};
		const microphoneQueue = queueFor("microphone");
		const microphone = createSensorCapture(microphoneQueue);
		function restoreNumber(field, value) {
			if (Number.isInteger(value) && value >= +field.min && value <= +field.max) field.value = value;
		}

		function bindSensor(field, sensor, name, readSettings, elements) {
			const controls = field("controls");
			const tag = document.createElement("code");
			tag.className = "sensor-tag";
			tag.textContent = sensor.queue.sensor;
			controls.closest("section").querySelector("h2").append(" ", tag);
			bindPrompt(controls, sensor.queue.sensor, prompts);
			function settings() {
				const changes = readSettings?.() ?? {};
				if (readSettings) void pageSettings.save("sensors", changes);
				return changes;
			}
			if (readSettings) controls.addEventListener("change", () => {
				try {
					if (controls.checkValidity()) { settings(); field("error").textContent = ""; }
				} catch (error) { field("error").textContent = error.message || String(error); }
			}, { signal: lifetime.signal });
			bindSensorActivation(field, sensor, name, () => startConfiguredSensor(sensor, settings(), elements), lifetime.signal);
		}

		restoreNumber(mic("threshold"), saved.thresholdDb);
		restoreNumber(mic("pause"), saved.pauseMs);
		bindQueue(mic, microphoneQueue);
		bindSensor(mic, microphone, "microphone", () => ({ thresholdDb: mic("threshold").valueAsNumber, pauseMs: mic("pause").valueAsNumber }));
		microphone.addEventListener("change", () => {
			mic("pending").textContent = microphone.pending ? `Awaiting transcription · ${microphone.pending}` : "";
		});
		for (const name of ["camera", "screen", "window"]) {
			const field = id => document.getElementById(name + "-" + id);
			const thresholdKey = name + "ThresholdPercent";
			const intervalKey = name + "IntervalMs";
			const queue = queueFor(name);
			const sensor = createSensorCapture(queue);
			restoreNumber(field("threshold"), saved[thresholdKey]);
			restoreNumber(field("interval"), saved[intervalKey]);
			bindQueue(field, queue);
			bindSensor(field, sensor, name, () => ({
				[thresholdKey]: field("threshold").valueAsNumber, [intervalKey]: field("interval").valueAsNumber
			}));
			sensor.addEventListener("change", () => {
				field("level").textContent = sensor.percent === null ? "" : `Image changed · ${sensor.percent.toFixed(1)}%`;
			});
		}
		for (const [name, label] of [["web-text", "page text"], ["web-source", "page source"]]) {
			const field = id => document.getElementById(name + "-" + id);
			const queue = queueFor(name);
			const sensor = createSensorCapture(queue);
			const options = saved[name] || {};
			const urls = field("urls"), interval = field("interval");
			if (Array.isArray(options.urls)) urls.value = options.urls.join("\n");
			restoreNumber(interval, options.seconds);
			bindQueue(field, queue, label);
			bindSensor(field, sensor, label, () => ({
				[name]: { urls: webWatchUrls(urls.value), seconds: interval.valueAsNumber }
			}));
			sensor.addEventListener("change", () => {
				const rows = (sensor.session?.pages ?? []).map(page => {
					const row = document.createElement("li");
					const time = page.checkedAt ? page.checkedAt.toLocaleTimeString() + " · " : "";
					row.textContent = `${page.url} — ${time}${page.status}`;
					return row;
				});
				field("pages").replaceChildren(...rows);
			});
		}
		for (const [name, label, keys] of [
			["dom", "live page element", ["address", "selector", "attribute"]],
			["broadcast", "channel messages", ["name", "type"]]
		]) {
			const field = id => document.getElementById(name + "-" + id);
			const queue = queueFor(name);
			const sensor = createSensorCapture(queue);
			for (const key of keys) {
				if (typeof saved[name]?.[key] === "string") field(key).value = saved[name][key];
			}
			bindQueue(field, queue, name === "dom" ? "element" : "channel");
			bindSensor(field, sensor, label, () => ({
				[name]: Object.fromEntries(keys.map(key => [key, field(key).value.trim()]))
			}), { container: field("page") });
		}
		const terminalField = id => document.getElementById("terminal-" + id);
		const terminalQueue = queueFor("terminal");
		const terminal = createSensorCapture(terminalQueue);
		bindQueue(terminalField, terminalQueue);
		bindSensor(terminalField, terminal, "terminal", null, {
			form: terminalField("prompt"), input: terminalField("input"), send: terminalField("send")
		});
	} catch (failure) { mic("error").textContent = "Could not open Sensors. " + (failure.message || failure); }
})();
