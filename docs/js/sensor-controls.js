"use strict";

function createSensorCapture(queue) {
	switch (queue.sensor) {
		case "microphone": return new MicrophoneSensor(queue.vfs, queue);
		case "camera":
		case "screen":
		case "window": return new ImageChangeSensor(queue);
		case "web-source":
		case "web-text": return new WebChangeSensor(queue, queue.sensor === "web-source");
		case "dom": return new BrowserEventSensor(queue, observePageElement);
		case "broadcast": return new BrowserEventSensor(queue, listenToChannel);
		case "terminal": return new BrowserEventSensor(queue, listenToTerminal);
		default: throw new Error("Unknown sensor: " + queue.sensor);
	}
}

function startConfiguredSensor(sensor, settings, elements = {}) {
	const tag = sensor.queue.sensor;

	switch (tag) {
		case "microphone": return sensor.start(settings.thresholdDb, settings.pauseMs);
		case "camera":
		case "screen":
		case "window": return sensor.start(settings.thresholdPercent, settings.intervalMs);
		case "web-source":
		case "web-text": {
			const { urls, seconds } = settings;
			if (!Array.isArray(urls) || !urls.length) throw new Error("Add a page address in the sensor settings before turning this source on.");
			return sensor.start(webWatchUrls(urls.join("\n")), seconds);
		}
		case "dom": return sensor.start({ ...settings, container: elements.container });
		case "broadcast": return sensor.start({ ...settings, queue: sensor.queue });
		case "terminal": return sensor.start(elements);
	}
}

// A queued lock request is also a cancellable subscription to take over capture.
// Only the holder calls start(), including opening any device permission picker.
function bindSensorActivation(field, sensor, name, start, signal, enabled = true) {
	const queue = sensor.queue, button = field("toggle");
	const controls = field("controls");
	// Keep the default workspace lock compatible with already-open Sensors tabs.
	const lockName = queue.captureLock;
	// Each typed line originates in exactly one form. All forms append to the same stack.
	const manual = queue.sensor === "terminal";
	let participation, opening, owner = false, remote = false, needsGesture = false, revision = 0;
	let ready = false, serving = false;
	let controlError = "";
	const cancel = document.createElement("button");
	cancel.type = "button";
	cancel.textContent = "Cancel";
	cancel.hidden = true;
	if (sensor.surface) {
		const actions = document.createElement("div");
		actions.className = "sensor-capture-actions";
		button.replaceWith(actions);
		actions.append(button, cancel);
	}
	let ownership;
	if (!manual) {
		try { ownership = new BroadcastChannel(lockName + ".state"); }
		catch { /* Poll ownership when cross-tab notifications are unavailable. */ }
	}
	const notify = () => ownership?.postMessage(null);
	let sharedActivity = "", publishedActivity = "";
	const livePhases = {
		Listening: "listening", Watching: "watching", Recording: "recording",
		"Change detected": "detecting", "Element absent": "watching", "Attribute absent": "watching",
		"Finishing queued events": "detecting", "Waiting for a pause": "listening"
	};
	function publishActivity() {
		// Share transitions only. Camera sampling can update several times per second.
		const activity = owner && sensor.session && Object.hasOwn(livePhases, sensor.activity) ? sensor.activity : "";
		if (activity === publishedActivity) return;
		publishedActivity = activity;
		ownership?.postMessage({ type: "capture-activity", activity });
	}

	function render() {
		const action = needsGesture ? "Choose" : participation && !serving ? (remote && !owner ? "Leave" : "Turn off") : remote ? "Join" : "Turn on";
		const fullLabel = action + " " + name;
		const compact = button.hasAttribute("data-compact");
		const label = compact ? action : fullLabel;
		if (compact && button.getAttribute("aria-label") !== fullLabel) button.setAttribute("aria-label", fullLabel);
		if (button.textContent !== label) button.textContent = label;
		cancel.hidden = !needsGesture;
		button.disabled = !enabled;
		// On the robot, Pause input controls delivery and capture participation together.
		if (compact) button.hidden = enabled && !!participation && !needsGesture;
		button.setAttribute("aria-pressed", String(Boolean(participation && !serving)));
		publishActivity();
		const liveActivity = owner && sensor.session ? sensor.activity : participation && remote ? sharedActivity : "";
		const phase = Object.hasOwn(livePhases, liveActivity) ? livePhases[liveActivity] : "idle";
		const indicator = field("activity");
		if (indicator.dataset.phase !== phase) indicator.dataset.phase = phase;
		const activity = serving ? "Capturing for another tab" : needsGesture ? "Choose a source to continue sharing" : sensor.session ? sensor.activity :
			participation && remote && sharedActivity ? sharedActivity + " · shared" :
			participation && !owner ? "Waiting for capture · using shared readings" : remote ? (sharedActivity ? "Shared from another tab" : "Awaiting capture report") : "Off";
		const state = needsGesture ? "attention" : serving || (remote && sharedActivity) ? "shared" :
			sensor.session && phase !== "idle" ? "active" : participation || remote ? "waiting" : "off";
		if (indicator.dataset.state !== state) indicator.dataset.state = state;
		const description = sensor.session?.transcription || activity;
		if (indicator.textContent !== description) indicator.textContent = description;
		if (field("error").textContent !== (controlError || sensor.error)) field("error").textContent = controlError || sensor.error;
		for (const input of controls.querySelectorAll("input, textarea")) input.disabled = Boolean(participation);
	}
	async function checkOwner() {
		if (manual || !navigator.locks?.query || signal.aborted) return;
		const request = ++revision;
		try {
			const { held, pending } = await navigator.locks.query();
			if (request !== revision || signal.aborted) return;
			// A participating dashboard keeps its capture request queued. Keep
			// the original stream (including the selected display) until the last leaves.
			if (serving && !pending.some(lock => lock.name === lockName)) {
				const automationOpen = held.some(lock => lock.name === AutomationStorage.dashboardLock(queue.vfs));
				const needed = automationOpen && (await AutomationStorage.instances(queue.vfs)).some(({ data }) =>
					AutomationStorage.awake(data) && AutomationStorage.acceptsInput(data, queue.sensor));
				if (request !== revision || signal.aborted) return;
				if (!needed) { stop(); return; }
			}
			const heldRemotely = !owner && held.some(lock => lock.name === lockName);
			if (heldRemotely && !remote) ownership?.postMessage({ type: "request-activity" });
			if (!heldRemotely) sharedActivity = "";
			remote = heldRemotely;
			render();
		} catch {
			if (serving && request === revision) stop();
		}
	}
	function stop() {
		participation?.abort();
		participation = null;
		owner = needsGesture = serving = ready = false;
		if (sensor.session) sensor.stop();
		render();
	}
	function beginCapture() {
		const request = participation;
		needsGesture = false;
		try {
			opening = Promise.resolve(start(request.signal)).then(() => {
				if (participation === request && sensor.session) ready = true;
			}).catch(error => {
				if (participation !== request) return;
				controlError = error.message || String(error);
				stop();
			});
		} catch (error) {
			controlError = error.message || String(error);
			stop();
		}
	}

	async function turnOn(allowPicker = true) {
		if (!enabled || participation || signal.aborted) return;
		const request = participation = new AbortController();
		let joining = remote;
		controlError = sensor.error = "";
		render();
		if (manual) {
			owner = true;
			beginCapture();
			return;
		}
		try {
			if (!navigator.locks) throw new Error("Shared capture needs Web Locks. Open Builder on HTTPS or localhost.");
			const captureWhileHeld = async () => {
				if (request.signal.aborted) return;
				owner = true;
				remote = false;
				opening = undefined;
				const stopped = new Promise(resolve => request.signal.addEventListener("abort", resolve, { once: true }));
				notify();
				if (sensor.surface && (!allowPicker || joining || navigator.userActivation?.isActive === false)) {
					// A waiting tab needs a new gesture to open a screen or window picker.
					needsGesture = true;
					render();
				} else beginCapture();
				await stopped;
				// Device permission dialogs cannot be cancelled by script. A stopped
				// sensor releases a late stream before the next tab opens its source.
				await opening;
			};
			if (sensor.surface && allowPicker && !joining) {
				// Only an immediately available display lease may consume this click.
				// A queued takeover always needs a new gesture, even if the old owner closes quickly.
				await navigator.locks.request(lockName, { ifAvailable: true }, lock => {
					if (lock) return captureWhileHeld();
					joining = true;
				});
				if (!joining) return;
			}
			await navigator.locks.request(lockName, { signal: request.signal }, captureWhileHeld);
		} catch (error) {
			if (!request.signal.aborted) {
				controlError = error.message || String(error);
				stop();
			}
		} finally {
			if (!signal.aborted) { notify(); void checkOwner(); }
		}
	}
	sensor.addEventListener("change", () => {
		if (owner && !sensor.session && participation) stop();
		else render();
	}, { signal });
	cancel.addEventListener("click", stop, { signal });
	controls.addEventListener(controls.tagName === "FORM" ? "submit" : "click", event => {
		if (controls.tagName !== "FORM" && !button.contains(event.target)) return;
		event.preventDefault();
		if (needsGesture) beginCapture();
		else if (participation) stop();
		else void turnOn();
	}, { signal });
	ownership?.addEventListener("message", ({ data }) => {
		if (data?.type === "request-activity") {
			if (owner) ownership.postMessage({ type: "capture-activity", activity: publishedActivity });
		} else if (data?.type === "capture-activity") {
			if (owner) return;
			sharedActivity = Object.hasOwn(livePhases, data.activity) ? data.activity : "";
			render();
		} else void checkOwner();
	}, { signal });
	window.addEventListener("focus", checkOwner, { signal });
	// A closed or crashed owner cannot always broadcast its departure.
	const timer = manual ? undefined : setInterval(() => {
		if (serving || (!document.hidden && (remote || !ownership))) void checkOwner();
	}, 3000);
	signal.addEventListener("abort", () => { clearInterval(timer); stop(); notify(); ownership?.close(); }, { once: true });
	render();
	void checkOwner();
	return function setRobotActive(active, allowPicker) {
		enabled = active;
		++revision;
		if (active) {
			serving = false;
			void turnOn(allowPicker);
		} else if (owner && ready && !manual && navigator.locks?.query) {
			serving = true;
			void checkOwner();
		} else {
			stop();
			void checkOwner();
		}
		render();
	};
}

// Both pages render the retained workspace rows, including delivery receipts.
function mountSensorStack(field, queue, label, signal, onReadings, robot) {
	const pendingTranscripts = robot && queue.sensor === "microphone";
	const terminal = robot && queue.sensor === "terminal";
	const rowTemplate = document.getElementById("sensor-reading-row");
	// Read snapshot bytes when their row approaches the viewport.
	const previewLoaders = new WeakMap();
	const previews = new IntersectionObserver(entries => {
		for (const { target, isIntersecting } of entries) {
			if (!isIntersecting) continue;
			previews.unobserve(target);
			previewLoaders.get(target)?.();
		}
	}, { rootMargin: "300px" });

	function readingStatus(row, receipt) {
		if (pendingTranscripts) return "Waiting for this robot";
		if (terminal) {
			if (receipt?.skipped) return "Skipped by this robot";
			if (receipt) return "Delivered to this robot";
			return robot.accepts(row) ? "Awaiting this robot" : "Outside this robot’s subscription";
		}
		return row.deliveredTo ? "Delivered to Chat" : row.dismissedAt ? "Dismissed from Chat" : "Available to Chat";
	}
	function renderReadings(retained) {
		const list = field("next").querySelector("ul");
		const existing = new Map(Array.from(list.children, item => [item.dataset.id, item]));
		let next = list.firstElementChild;
		for (const row of retained.slice().reverse()) {
			let item = existing.get(row.id);
			if (!item) {
				item = rowTemplate.content.firstElementChild.cloneNode(true);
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
							if (file && image.isConnected && !signal.aborted) image.src = URL.createObjectURL(new Blob([file], { type: "image/jpeg" }));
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
			const receipts = row.agentReceipts ?? [];
			const receipt = terminal && receipts.find(item => item.instanceId === robot.id);
			const count = receipts.filter(receipt => !receipt.skipped).length;
			const skipped = receipts.length - count + (row.skippedChats?.length ?? 0);
			const detail = item.querySelector("small");
			const text = readingStatus(row, receipt) + (count ? ` · Received by ${count} automation agent${count === 1 ? "" : "s"}` : "") +
				(skipped ? ` · Skipped by ${skipped} busy receiver${skipped === 1 ? "" : "s"}` : "");
			if (detail.firstChild?.textContent !== text) detail.textContent = text;
			if (receipt?.log && !detail.querySelector("a")) {
				const link = document.createElement("a");
				link.href = robot.logUrl(receipt.log);
				link.textContent = "Open conversation";
				detail.append(" · ", link);
			}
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

	let firstId, refreshId = 0;

	queue.maintain(signal);
	async function refreshQueue() {
		const request = ++refreshId;
		try {
			const shared = await queue.retained();
			const retained = pendingTranscripts ? shared.filter(row => sensorExpiry(row) > Date.now() && robot.accepts(row) && !row.agentReceipts?.some(receipt => receipt.instanceId === robot.id)) : shared;
			if (request !== refreshId || signal.aborted) return;
			onReadings?.(retained, shared);
			const readings = retained.filter(row => chatReadingAvailable(row));
			const first = readings[0];
			firstId = first?.id;
			const delivery = field("delivery");
			if (pendingTranscripts) {
				delivery.textContent = retained.length ? retained.length + " waiting for this robot" : "No pending transcripts";
			} else if (terminal) {
				const waiting = retained.filter(row => robot.accepts(row) && !row.agentReceipts?.some(receipt => receipt.instanceId === robot.id)).length;
				delivery.textContent = waiting + " awaiting this robot";
			} else if (first) {
				delivery.textContent = `Ready to deliver · ${readings.length} ${label} reading${readings.length === 1 ? "" : "s"}`;
			} else {
				delivery.textContent = retained.length ? "Queue empty · " + retained.length + " retained for agents" : "Waiting for a reading · Queue empty";
			}
			renderReadings(retained);
			field("next").hidden = !retained.length;
			field("dismiss").hidden = !!pendingTranscripts || !first;
		} catch (failure) {
			if (request !== refreshId || signal.aborted) return;
			field("next").hidden = true;
			field("delivery").textContent = "Could not read the delivery queue. " + (failure.message || failure);
		}
	}

	queue.addEventListener("change", refreshQueue, { signal });
	const poll = queue.channel ? undefined : setInterval(refreshQueue, 3000);
	window.addEventListener("focus", refreshQueue, { signal });
	window.addEventListener("pageshow", refreshQueue, { signal });
	field("dismiss").addEventListener("click", async () => {
		try {
			await queue.acknowledge(firstId);
			await refreshQueue();
			if (field("next").hidden) field("toggle").focus();
		} catch (failure) { field("error").textContent = failure.message || String(failure); }
	}, { signal });
	signal.addEventListener("abort", () => {
		clearInterval(poll);
		previews.disconnect();
		for (const image of field("next").querySelectorAll("img")) if (image.src) URL.revokeObjectURL(image.src);
	}, { once: true });
	refreshQueue();
	return refreshQueue;
}

