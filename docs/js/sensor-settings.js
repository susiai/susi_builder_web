"use strict";

(async () => {
	const mic = id => document.getElementById("sensor-" + id);

	function bindPrompt(controls, source, overrides, label) {
		const editor = document.getElementById("sensor-prompt-editor").content.firstElementChild.cloneNode(true);
		const input = editor.querySelector("textarea"), save = editor.querySelector("button");
		const status = editor.querySelector("[role=status]");
		input.id = source + "-agent-prompt";
		editor.querySelector("label").htmlFor = input.id;
		if (label) {
			editor.querySelector("summary").textContent = label;
			editor.querySelector("label").textContent = label;
			editor.querySelector(".info-button").remove();
		}
		let saved = SensorCatalog.prompt(source, overrides);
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
				saved = text ?? SensorCatalog.prompt(source);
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
				(row.deliveredTo ? "Delivered to " + row.deliveredTo : row.dismissedAt ? "Dismissed from Chat" : "Available to Chat") : "";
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
		const timing = document.getElementById("continuation-controls");
		const timerDefinition = SensorCatalog.definitions.get("continuation");
		const defaults = SensorCatalog.defaults("continuation", { sensors: saved });
		const timingInputs = [...timing.querySelectorAll("[data-setting]")];
		for (const input of timingInputs) {
			const key = input.dataset.setting, spec = timerDefinition.settings[key];
			Object.assign(input, { min: spec.min, step: spec.step, value: defaults.settings[key] });
			if (spec.max !== undefined) input.max = spec.max;
		}
		timing.onsubmit = async event => {
			event.preventDefault();
			if (!timing.reportValidity()) return;
			const edited = timingInputs.filter(input => input.valueAsNumber !== defaults.settings[input.dataset.setting]);
			const values = edited.map(input => [input.dataset.setting, input.valueAsNumber]);
			const changes = Object.fromEntries(values.map(([key, value]) => [timerDefinition.settings[key].path[1], value]));
			const ok = !values.length || await pageSettings.save("sensors", changes);
			if (ok) Object.assign(defaults.settings, Object.fromEntries(values));
			document.getElementById("continuation-saved").textContent = ok ? "Timing saved." : "Could not save timing.";
		};
		const help = timing.parentElement.lastElementChild;
		for (const field of Object.values(timerDefinition.prompts).reverse()) bindPrompt(help, field.path[1], prompts, field.label);
		const microphoneQueue = queueFor("microphone");
		const microphone = createSensorCapture(microphoneQueue);
		function bindSensor(field, sensor, name, elements) {
			const controls = field("controls"), source = sensor.queue.sensor;
			const definition = SensorCatalog.definitions.get(source);
			const defaults = SensorCatalog.defaults(source, { sensors: saved }).settings;
			const inputs = [...controls.querySelectorAll("[data-setting]")];
			for (const input of inputs) {
				const key = input.dataset.setting, spec = definition.settings[key];
				if (spec.type === "number") Object.assign(input, { min: spec.min, max: spec.max, step: spec.step });
				if (input.value === input.defaultValue) input.value = spec.type === "urls" ? defaults[key].join("\n") : defaults[key];
			}
			const tag = document.createElement("code");
			tag.className = "sensor-tag";
			tag.textContent = sensor.queue.sensor;
			controls.closest("section").querySelector("h2").append(" ", tag);
			bindPrompt(controls, sensor.queue.sensor, prompts);
			function settings() {
				const values = { ...defaults }, changes = {};
				for (const input of inputs) {
					const key = input.dataset.setting, spec = definition.settings[key];
					const value = spec.type === "urls" ? webWatchUrls(input.value) : spec.type === "number" ? input.valueAsNumber : input.value.trim();
					if (!SensorCatalog.validValue(spec, value)) throw new Error("Invalid " + spec.label + ".");
					values[key] = value;
					const [, section, nested] = spec.path;
					if (nested) (changes[section] ??= {})[nested] = value;
					else changes[section] = value;
				}
				if (inputs.length) void pageSettings.save("sensors", changes);
				return values;
			}
			controls.addEventListener("change", () => {
				try {
					if (controls.checkValidity()) { settings(); field("error").textContent = ""; }
				} catch (error) { field("error").textContent = error.message || String(error); }
			}, { signal: lifetime.signal });
			bindSensorActivation(field, sensor, name, () => startConfiguredSensor(sensor, settings(), elements), lifetime.signal);
		}

		bindQueue(mic, microphoneQueue);
		bindSensor(mic, microphone, "microphone");
		microphone.addEventListener("change", () => {
			mic("pending").textContent = microphone.pending ? `Awaiting transcription · ${microphone.pending}` : "";
		});
		for (const name of ["camera", "screen", "window"]) {
			const field = id => document.getElementById(name + "-" + id);
			const queue = queueFor(name);
			const sensor = createSensorCapture(queue);
			bindQueue(field, queue);
			bindSensor(field, sensor, name);
			sensor.addEventListener("change", () => {
				field("level").textContent = sensor.percent === null ? "" : `Image changed · ${sensor.percent.toFixed(1)}%`;
			});
		}
		for (const [name, label] of [["web-text", "page text"], ["web-source", "page source"]]) {
			const field = id => document.getElementById(name + "-" + id);
			const queue = queueFor(name);
			const sensor = createSensorCapture(queue);
			bindQueue(field, queue, label);
			bindSensor(field, sensor, label);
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
		for (const [name, label] of [["dom", "live page element"], ["broadcast", "channel messages"]]) {
			const field = id => document.getElementById(name + "-" + id);
			const queue = queueFor(name);
			const sensor = createSensorCapture(queue);
			bindQueue(field, queue, name === "dom" ? "element" : "channel");
			bindSensor(field, sensor, label, { container: field("page") });
		}
		const terminalField = id => document.getElementById("terminal-" + id);
		const terminalQueue = queueFor("terminal");
		const terminal = createSensorCapture(terminalQueue);
		bindQueue(terminalField, terminalQueue);
		bindSensor(terminalField, terminal, "terminal", {
			form: terminalField("prompt"), input: terminalField("input"), send: terminalField("send")
		});
	} catch (failure) { mic("error").textContent = "Could not open Sensors. " + (failure.message || failure); }
})();
