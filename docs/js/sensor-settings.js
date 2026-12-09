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
	window.addEventListener("pagehide", event => { if (!event.persisted) lifetime.abort(); });

	function retentionEditor(queue, field) {
		const editor = document.getElementById("sensor-retention-editor").content.firstElementChild.cloneNode(true);
		const form = editor.querySelector("form"), input = form.querySelector("input"), saved = editor.querySelector(".saved");
		const select = editor.querySelector("select"), expiry = editor.querySelector(".expiry"), receipts = editor.querySelector(".receipts");
		input.id = queue.sensor + "-retention";
		input.value = sensorRetention(retention[queue.sensor]);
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

	// Read snapshot bytes when their row approaches the viewport.
	const previewLoaders = new WeakMap();
	const previews = new IntersectionObserver(entries => {
		for (const { target, isIntersecting } of entries) {
			if (!isIntersecting) continue;
			previews.unobserve(target);
			previewLoaders.get(target)?.();
		}
	}, { rootMargin: "300px" });

	function renderReadings(field, queue, retained) {
		const list = field("next").querySelector("ul");
		const existing = new Map(Array.from(list.children, item => [item.dataset.id, item]));
		let next = list.firstElementChild;
		for (const row of retained.slice().reverse()) {
			let item = existing.get(row.id);
			if (!item) {
				item = mic("reading-row").content.firstElementChild.cloneNode(true);
				item.dataset.id = row.id;
				const time = item.querySelector("time");
				time.dateTime = row.capturedAt;
				time.textContent = new Date(row.capturedAt).toLocaleString();
				const content = item.querySelector(".sensor-reading");
				content.textContent = row.text;
				content.id = "reading-" + queue.sensor + "-" + row.id;
				const button = item.querySelector("button");
				if (queue.sensor === "microphone") button.textContent = "Delete transcript";
				button.setAttribute("aria-describedby", content.id);
				const paths = queue.snapshotPaths(row);
				for (const path of paths) {
					const image = document.createElement("img");
					image.className = "sensor-snapshot";
					const phase = paths.length === 2 ? (path === row.beforeImagePath ? "Before" : "After") : "";
					image.alt = phase ? phase + " the " + queue.sensor + " change" : queue.sensor + " snapshot at the change threshold";
					const status = item.querySelector("small");
					if (phase) status.before(document.createTextNode(phase));
					status.before(image);
					previewLoaders.set(image, async () => {
						try {
							const file = await queue.readSnapshot(row, path);
							if (file && image.isConnected) image.src = URL.createObjectURL(new Blob([file], { type: "image/jpeg" }));
							else image.alt = "Snapshot unavailable";
						} catch { image.alt = "Snapshot unavailable"; }
					});
					previews.observe(image);
				}
				button.onclick = async () => {
					button.disabled = true;
					try { await queue.removeReadings([row]); }
					catch (error) { button.disabled = false; field("error").textContent = error.message || String(error); }
				};
			}
			const status = row.reviewUntil ? "In review until " + new Date(row.reviewUntil).toLocaleTimeString() :
				row.deliveredTo ? "Delivered to Chat" : row.dismissedAt ? "Dismissed from Chat" : "Available to Chat";
			const receipts = row.agentReceipts ?? [];
			const count = receipts.filter(receipt => !receipt.skipped).length;
			const skipped = receipts.length - count + (row.skippedChats?.length ?? 0);
			item.querySelector("small").textContent = status + (count ? ` · Received by ${count} automation agent${count === 1 ? "" : "s"}` : "") +
				(skipped ? ` · Skipped by ${skipped} busy receiver${skipped === 1 ? "" : "s"}` : "");
			if (item !== next) list.insertBefore(item, next);
			next = item.nextElementSibling;
			existing.delete(row.id);
		}
		for (const item of existing.values()) {
			for (const image of item.querySelectorAll("img")) {
				previews.unobserve(image);
				if (image.src) URL.revokeObjectURL(image.src);
			}
			item.remove();
		}
	}

	function bindQueue(field, queue, label = queue.sensor) {
		let firstId, refreshId = 0;
		const updateReceipts = retentionEditor(queue, field);
		queue.maintain(lifetime.signal);
		async function refreshQueue() {
			const request = ++refreshId;
			try {
				const retained = await queue.retained();
				if (request !== refreshId) return;
				updateReceipts(retained);
				const readings = retained.filter(row => chatReadingAvailable(row));
				const first = readings[0];
				firstId = first?.id;
				const reviewing = retained.filter(row => row.reviewUntil).length;
				const delivery = field("delivery");
				if (reviewing) {
					const pending = reviewing + readings.length;
					delivery.textContent = pending + " " + label + (pending === 1 ? " reading" : " readings") +
						" · " + reviewing + " in review · " + readings.length + " ready to deliver";
				} else if (first) {
					delivery.textContent = `Ready to deliver · ${readings.length} ${label} reading${readings.length === 1 ? "" : "s"}`;
				} else {
					delivery.textContent = retained.length ? "Queue empty · " + retained.length + " retained for agents" : "Waiting for a reading · Queue empty";
				}
				renderReadings(field, queue, retained);
				field("next").hidden = !retained.length;
				field("dismiss").hidden = !first;
			} catch (failure) {
				if (request !== refreshId) return;
				field("next").hidden = true;
				field("delivery").textContent = "Could not read the delivery queue. " + (failure.message || failure);
			}
		}

		queue.addEventListener("change", refreshQueue);
		window.addEventListener("focus", refreshQueue);
		window.addEventListener("pageshow", refreshQueue);
		field("dismiss").addEventListener("click", async () => {
			try {
				await queue.acknowledge(firstId);
				await refreshQueue();
				if (field("next").hidden) field("toggle").focus();
			} catch (failure) { field("error").textContent = failure.message || String(failure); }
		});
		refreshQueue();
	}

	try {
		const vfs = await window.vfsReady;
		const [saved, prompts, savedRetention] = await Promise.all(["sensors", "sensorPrompts", "sensorRetention"].map(key => pageSettings.read(key)));
		retention = savedRetention;
		const automation = new AutomationStorage(vfs);
		const queueFor = name => {
			const queue = new SensorDeliveryQueue(vfs, name);
			const collect = rows => automation.collect(queue, lifetime.signal, rows).catch(error => {
				if (!lifetime.signal.aborted) {
					const field = document.getElementById((name === "microphone" ? "sensor" : name) + "-error");
					field.textContent = error.message || String(error);
				}
			});
			queue.addEventListener("deliver", event => collect([event.detail]));
			window.addEventListener("pageshow", () => collect());
			collect();
			return queue;
		};
		const microphoneQueue = queueFor("microphone");
		const microphone = new MicrophoneSensor(vfs, microphoneQueue);
		function restoreNumber(field, value) {
			if (Number.isInteger(value) && value >= +field.min && value <= +field.max) field.value = value;
		}

		function bindSensor(field, sensor, name, start) {
			const controls = field("controls");
			const tag = document.createElement("code");
			tag.className = "sensor-tag";
			tag.textContent = sensor.queue.sensor;
			controls.closest("section").querySelector("h2").append(" ", tag);
			bindPrompt(controls, sensor.queue.sensor, prompts);
			sensor.addEventListener("change", () => {
				const on = Boolean(sensor.session);
				for (const input of field("controls").querySelectorAll("input, textarea")) input.disabled = on;
				field("toggle").textContent = on ? "Turn off " + name : "Turn on " + name;
				if (field("activity").textContent !== sensor.activity) field("activity").textContent = sensor.activity;
				if (field("error").textContent !== sensor.error) field("error").textContent = sensor.error;
			});
			field("controls").addEventListener("submit", event => {
				event.preventDefault();
				if (sensor.session) sensor.stop();
				else start();
			});
			window.addEventListener("pagehide", () => sensor.stop());
			vfs.addEventListener("reset", () => sensor.stop("Workspace changed. Reload this page."));
			field("toggle").disabled = false;
		}

		restoreNumber(mic("threshold"), saved.thresholdDb);
		restoreNumber(mic("pause"), saved.pauseMs);
		bindQueue(mic, microphoneQueue);
		bindSensor(mic, microphone, "microphone", () => {
			const thresholdDb = mic("threshold").valueAsNumber, pauseMs = mic("pause").valueAsNumber;
			microphone.start(thresholdDb, pauseMs);
			pageSettings.save("sensors", { thresholdDb, pauseMs });
		});
		microphone.addEventListener("change", () => {
			mic("pending").textContent = microphone.pending ? `Awaiting transcription · ${microphone.pending}` : "";
		});
		for (const name of ["camera", "screen", "window"]) {
			const field = id => document.getElementById(name + "-" + id);
			const thresholdKey = name + "ThresholdPercent";
			const intervalKey = name + "IntervalMs";
			const queue = queueFor(name);
			const sensor = new ImageChangeSensor(queue);
			restoreNumber(field("threshold"), saved[thresholdKey]);
			restoreNumber(field("interval"), saved[intervalKey]);
			bindQueue(field, queue);
			bindSensor(field, sensor, name, () => {
				const threshold = field("threshold").valueAsNumber;
				const intervalMs = field("interval").valueAsNumber;
				sensor.start(threshold, intervalMs);
				pageSettings.save("sensors", { [thresholdKey]: threshold, [intervalKey]: intervalMs });
			});
			sensor.addEventListener("change", () => {
				field("level").textContent = sensor.percent === null ? "" : `Image changed · ${sensor.percent.toFixed(1)}%`;
			});
		}
		for (const [name, label] of [["web-text", "page text"], ["web-source", "page source"]]) {
			const field = id => document.getElementById(name + "-" + id);
			const queue = queueFor(name);
			const sensor = new WebChangeSensor(queue, name === "web-source");
			const options = saved[name] || {};
			const urls = field("urls"), interval = field("interval");
			if (Array.isArray(options.urls)) urls.value = options.urls.join("\n");
			restoreNumber(interval, options.seconds);
			bindQueue(field, queue, label);
			bindSensor(field, sensor, label, () => {
				let addresses;
				try { addresses = webWatchUrls(urls.value); }
				catch (error) {
					field("error").textContent = error.message;
					urls.focus();
					return;
				}
				const seconds = interval.valueAsNumber;
				urls.value = addresses.join("\n");
				sensor.start(addresses, seconds);
				pageSettings.save("sensors", { [name]: { urls: addresses, seconds } });
			});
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
		for (const [name, label, keys, listen] of [
			["dom", "live page element", ["address", "selector", "attribute"], observePageElement],
			["broadcast", "channel messages", ["name", "type"], listenToChannel]
		]) {
			const field = id => document.getElementById(name + "-" + id);
			const queue = queueFor(name);
			const sensor = new BrowserEventSensor(queue, listen);
			for (const key of keys) {
				if (typeof saved[name]?.[key] === "string") field(key).value = saved[name][key];
			}
			bindQueue(field, queue, name === "dom" ? "element" : "channel");
			bindSensor(field, sensor, label, () => {
				const options = Object.fromEntries(keys.map(key => [key, field(key).value.trim()]));
				sensor.start({ ...options, container: field("page"), queue });
				pageSettings.save("sensors", { [name]: options });
			});
		}
		const terminalField = id => document.getElementById("terminal-" + id);
		const terminalQueue = queueFor("terminal");
		const terminal = new BrowserEventSensor(terminalQueue, listenToTerminal);
		bindQueue(terminalField, terminalQueue);
		bindSensor(terminalField, terminal, "terminal", () => terminal.start({
			form: terminalField("prompt"), input: terminalField("input"), send: terminalField("send")
		}));
	} catch (failure) { mic("error").textContent = "Could not open Sensors. " + (failure.message || failure); }
})();
