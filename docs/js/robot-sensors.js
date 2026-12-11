"use strict";

function mountRobotSensorEditor(container, store, getAgent, refresh, signal) {
	let active;
	function open(tag, data) {
		const def = SensorCatalog.definitions.get(tag);
		const dialog = document.getElementById("robot-sensor-editor-template").content.firstElementChild.cloneNode(true);
		dialog.querySelector("h3").textContent = def.title + " settings and prompts";
		const form = dialog.querySelector(".sensor-config-form"), controls = form.querySelector(".sensor-config-fields");
		let pages = {}, saved = data.sensorConfig?.[tag];
		const [save, discard] = form.querySelectorAll("button"), status = form.querySelector("[role=status]");
		const rows = [];
		let initialized, busy = false;
		for (const group of ["prompts", "settings"]) {
			for (const [key, spec] of Object.entries(def[group])) {
				const label = robotElement("label", spec.label);
				const input = robotElement(spec.type === "prompt" || spec.type === "urls" ? "textarea" : "input");
				if (spec.type === "number") {
					Object.assign(input, { type: "number", min: spec.min, step: spec.step });
					if (spec.max !== undefined) input.max = spec.max;
				} else if (input.tagName === "TEXTAREA") input.rows = spec.type === "prompt" ? 6 : 3;
				input.required = !spec.optional && spec.type !== "urls";
				input.id = spec.type === "prompt" ? "robot-prompt-" + spec.path[1] : "robot-setting-" + tag + "-" + key;
				label.append(input);
				controls.append(label);
				rows.push({ group, key, spec, input });
			}
		}

		const dirty = ({ input }) => input.value !== input.defaultValue || input.validity.badInput;
		function buttons() {
			const changed = rows.some(dirty);
			save.disabled = !initialized || busy || !changed;
			discard.hidden = !changed || busy;
			for (const { input } of rows) input.readOnly = !initialized || busy;
		}
		function show(row, value) {
			row.before = value;
			value ??= row.spec.initial;
			if (row.key === "retentionSeconds") value = sensorRetention(value, tag);
			row.input.value = row.spec.type === "urls" ? value.join("\n") : value;
			row.input.defaultValue = row.input.value;
		}
		function showStatus(message) {
			if (status.textContent !== message) status.textContent = message;
		}
		form.oninput = () => { showStatus(""); buttons(); };
		discard.onclick = async () => {
			busy = true;
			buttons();
			try {
				const config = (await store.definition(getAgent())).sensorConfig?.[tag] ?? SensorCatalog.defaults(tag, pages);
				for (const row of rows) show(row, config[row.group]?.[row.key]);
				showStatus("Saved settings reloaded.");
			} catch (error) { showStatus(error.message || String(error)); }
			finally { busy = false; buttons(); }
		};
		form.onsubmit = async event => {
			event.preventDefault();
			if (save.disabled || !form.reportValidity()) return;
			busy = true;
			buttons();
			try {
				const edits = rows.filter(dirty).map(({ group, key, before, input, spec }) => {
					let value = input.value;
					if (spec.type === "number") value = input.valueAsNumber;
					if (spec.type === "urls") value = value.trim() ? webWatchUrls(value) : [];
					return { group, key, before, value };
				});
				await store.saveSensorConfig(getAgent(), tag, edits);
				for (const edit of edits) show(rows.find(row => row.group === edit.group && row.key === edit.key), edit.value);
				showStatus("Settings saved for this robot.");
				refresh();
			} catch (error) { showStatus(error.message || String(error)); }
			finally { busy = false; buttons(); }
		};
		function update(config) {
			saved = config;
			initialized = !!saved;
			config ??= SensorCatalog.defaults(tag, pages);
			for (const row of rows) {
				const value = config[row.group]?.[row.key];
				if (!busy && !dirty(row) && (!Object.hasOwn(row, "before") || JSON.stringify(row.before) !== JSON.stringify(value))) show(row, value);
			}
			if (!initialized) showStatus("Workspace defaults. Activate this input to edit the robot’s copy.");
			else if (status.textContent.startsWith("Workspace defaults.")) showStatus("");
			buttons();
		}
		async function loadDefaults() {
			if (initialized) return;
			try {
				pages = await store.sensorDefaults();
				if (dialog.open) update(saved);
			} catch (error) { showStatus(error.message || String(error)); }
		}
		active = { tag, dialog, update, loadDefaults };
		dialog.addEventListener("close", () => {
			if (active?.dialog === dialog) active = undefined;
			dialog.remove();
		}, { once: true });
		container.after(dialog);
		update(saved);
		dialog.showModal();
		void loadDefaults();
	}
	window.addEventListener("focus", () => active?.loadDefaults(), { signal });
	signal.addEventListener("abort", () => active?.dialog.close(), { once: true });
	return { open, update(data) {
		if (!active?.dialog.open) return;
		if (data.sensors.includes(active.tag)) active.update(data.sensorConfig?.[active.tag]);
		else active.dialog.close();
	} };
}

function mountRobotTerminal(card, monitor, elements) {
	const deck = document.getElementById("robot-terminal-deck").content.firstElementChild.cloneNode(true);
	card.querySelector(".sensor-scope").remove();
	card.querySelector(".sensor-stack-key").before(deck);
	const latch = deck.querySelector(".terminal-latch"), label = deck.querySelector(".terminal-latch-label");
	const drawer = deck.querySelector(".terminal-drawer"), hint = deck.querySelector(".terminal-hint");
	const form = deck.querySelector("form"), input = form.querySelector("input");
	Object.assign(elements, { form, input, send: form.querySelector("button"), focusOnStart: false });

	function setOpen(open, focus = true) {
		drawer.inert = !open;
		latch.setAttribute("aria-expanded", String(open));
		label.textContent = open ? "Close terminal" : "Open terminal";
		if (!focus) return;
		if (open && !input.disabled) input.focus({ preventScroll: true });
		else latch.focus({ preventScroll: true });
	}
	latch.onclick = () => setOpen(drawer.inert);
	deck.onkeydown = event => {
		if (event.key === "Escape" && !event.isComposing && !drawer.inert) {
			event.preventDefault();
			setOpen(false);
		}
	};
	const shortcut = robotElement("button", "Open terminal", "robot-secondary");
	shortcut.type = "button";
	shortcut.onclick = () => { monitor.close(); setOpen(true); };
	monitor.querySelector(".sensor-monitor-input").append(shortcut);
	return (awake, paused, assigned) => {
		if (!assigned && !drawer.inert) setOpen(false, false);
		const message = !awake ? "Activate the robot to send a line." : paused ? "Resume this input to send a line." : "Enter sends the line immediately.";
		if (hint.textContent !== message) hint.textContent = message;
	};
}

async function mountRobotSensors(container, store, agent, onDelivery, signal) {
	signal.throwIfAborted();
	const tiles = new Map(), membership = new Map(), saving = new Set();
	let definition = agent.data;
	const editor = mountRobotSensorEditor(container, store, () => agent, onDelivery, signal);
	const feedback = document.getElementById("robot-input-status");
	const backlog = document.getElementById("robot-input-backlog");
	const empty = robotElement("p", "Choose inputs under Manage robot inputs.", "robot-status");
	container.append(empty);
	function awaitingDelivery(row) {
		return sensorExpiry(row) > Date.now() && AutomationStorage.acceptsInput(definition, row.sensor, row) &&
			!row.agentReceipts?.some(receipt => receipt.instanceId === definition.instanceId);
	}
	function showBacklog() {
		const count = [...tiles.values()].reduce((sum, tile) => sum + tile.readings.filter(awaitingDelivery).length, 0);
		backlog.textContent = count + " retained reading" + (count === 1 ? "" : "s") + " awaiting delivery";
	}
	async function change(tag, action) {
		if (saving.has(tag)) return;
		saving.add(tag);
		membership.get(tag).disabled = true;
		if (tiles.has(tag)) tiles.get(tag).pause.disabled = true;
		try {
			const data = await store.setInput(agent, tag, action);
			update({ ...agent, data });
			feedback.textContent = "";
			onDelivery();
		} catch (error) { feedback.textContent = error.message || String(error); }
		finally {
			saving.delete(tag);
			membership.get(tag).checked = definition.sensors.includes(tag);
			membership.get(tag).disabled = false;
			if (tiles.has(tag)) tiles.get(tag).pause.disabled = false;
		}
	}
	for (const [tag, [name]] of robotSensors) {
		const label = robotElement("label"), box = robotElement("input");
		Object.assign(box, { type: "checkbox", value: tag });
		label.append(box, " " + name);
		document.getElementById("robot-input-choices").append(label);
		membership.set(tag, box);
		box.onchange = () => change(tag, box.checked ? "assign" : "remove");
	}
	function mount(tag) {
		const [title, icon] = robotSensors.get(tag);
		const card = document.getElementById("robot-sensor-tile").content.firstElementChild.cloneNode(true);
		card.dataset.sensor = tag;
		const find = selector => card.querySelector(selector);
		find("h3").textContent = title;
		const edit = find(".sensor-edit");
		edit.id = "robot-sensor-edit-" + tag;
		edit.title = "Edit " + title + " settings and prompts";
		edit.setAttribute("aria-label", edit.title);
		edit.onclick = () => editor.open(tag, definition);
		find(".sensor-dial").append(robotIcon(icon));
		const start = find(".sensor-switch"), activity = find(".sensor-indicator");
		const error = find(".sensor-fault"), controls = find(".sensor-tile-controls");
		const pause = find(".sensor-pause");
		pause.onclick = () => change(tag, definition.inputSubscriptions?.[tag]?.paused ? "resume" : "pause");
		if (tag === "continuation") {
			start.textContent = "Renew budget";
			start.hidden = true;
			start.disabled = false;
			start.onclick = async () => {
				start.disabled = true;
				try { await store.releaseContinuationBudget(agent); onDelivery(); }
				catch (failure) { feedback.textContent = failure.message || String(failure); }
				finally { start.disabled = false; }
			};
			find("dialog").remove();
			find(".sensor-stack-key").remove();
			container.append(card);
			return { card, pause, readings: [], showSchedule(enabled, data) {
				start.hidden = !(enabled && data.continuationBudget?.pauseId);
				const fault = enabled ? data.continuation?.error ?? "" : "";
				const label = fault ? "Needs attention" : enabled ? continuationSensor.status(data) : "Off";
				if (activity.textContent !== label) activity.textContent = label;
				if (error.textContent !== fault) error.textContent = fault;
			} };
		}
		const queue = new SensorDeliveryQueue(store.vfs, tag);
		find(".sensor-stack-scope").textContent = (tag === "microphone" ? "Pending transcripts for this robot." : "Retained readings from the workspace source.") +
			" Deleting a reading removes it from the shared stack.";
		const monitor = find("dialog"), stackKey = find(".sensor-stack-key");
		monitor.id = "sensor-monitor-" + tag;
		const monitorTitle = find("h4");
		monitorTitle.id = monitor.id + "-title";
		monitorTitle.textContent = title + " data stack";
		monitor.setAttribute("aria-labelledby", monitorTitle.id);
		stackKey.setAttribute("aria-controls", monitor.id);
		stackKey.addEventListener("click", () => monitor.showModal(), { signal });
		const inputPanel = find(".sensor-monitor-input");
		const capture = createSensorCapture(queue);
		const elements = {};
		if (tag === "dom") {
			elements.container = robotElement("div", "", "robot-observed-page");
			inputPanel.append(elements.container);
		}
		const updateTerminal = tag === "terminal" ? mountRobotTerminal(card, monitor, elements) : undefined;
		const delivery = find(".sensor-delivery"), next = find(".robot-sensor-readings");
		const dismiss = next.querySelector("button");
		next.querySelector("ul").setAttribute("aria-label", title + " readings, newest first");
		const count = stackKey.querySelector("strong"), last = find(".sensor-identity time");
		container.append(card);
		const activation = { toggle: start, activity, error, controls };
		const setActive = bindSensorActivation(key => activation[key], capture, title.toLowerCase(), request => {
			// Display pickers must start synchronously inside the user's gesture.
			request.throwIfAborted();
			const { settings } = definition.sensorConfig[tag];
			queue.retentionSeconds = settings.retentionSeconds;
			return startConfiguredSensor(capture, settings, elements);
		}, signal, false);
		const close = monitor.querySelector("form[method=dialog] button");
		const stack = { toggle: close, error: monitor.querySelector("[data-error]"), delivery, next, dismiss };
		let previousReadings, pulseTimer;
		signal.addEventListener("abort", () => clearTimeout(pulseTimer), { once: true });
		const tile = { card, pause, setActive, updateTerminal, surface: capture.surface, readings: [] };
		tile.refresh = mountSensorStack(key => stack[key], queue, title.toLowerCase(), signal, (rows, shared) => {
			tile.readings = shared;
			showBacklog();
			if (monitor.open && !rows.length && next.contains(document.activeElement)) close.focus();
			count.textContent = String(rows.length).padStart(2, "0");
			stackKey.setAttribute("aria-label", title + " data stack, " + rows.length + (rows.length === 1 ? " reading" : " readings"));
			const latest = rows.at(-1);
			if (latest && previousReadings && !previousReadings.has(latest.id) && activity.dataset.phase !== "idle") {
				card.classList.add("sensor-received");
				clearTimeout(pulseTimer);
				pulseTimer = setTimeout(() => card.classList.remove("sensor-received"), 1100);
			}
			previousReadings = new Set(rows.map(row => row.id));
			last.hidden = !latest;
			if (latest && last.dateTime !== latest.capturedAt) {
				last.dateTime = latest.capturedAt;
				const stamp = new Date(latest.capturedAt);
				last.textContent = "Last " + stamp.toLocaleTimeString([], { hour12: false });
				last.title = stamp.toLocaleString();
			}
		}, { id: definition.instanceId, accepts: row => AutomationStorage.acceptsInput(definition, tag, row),
			logUrl: log => "robot_build_automation.html?" + new URLSearchParams({ name: agent.name, log }) });
		const collect = async readings => {
			try {
				if (await store.collect(queue, signal, readings)) onDelivery();
			} catch (failure) {
				if (!signal.aborted) error.textContent = failure.message || String(failure);
			}
		};
		queue.addEventListener("deliver", event => void collect([event.detail]), { signal });
		tile.collect = collect;
		return tile;
	}

	function update(current, allowPicker = false) {
		agent = current;
		// A poll started before a click can finish after the subscription write.
		if ((current.data.inputRevision ?? 0) >= (definition.inputRevision ?? 0)) definition = current.data;
		editor.update(definition);
		let count = 0;
		const awake = AutomationStorage.awake(current.data);
		for (const [tag, box] of membership) {
			const assigned = definition.sensors.includes(tag);
			if (!saving.has(tag)) box.checked = assigned;
			if (assigned) count++;
			if (!tiles.has(tag)) {
				if (!assigned) continue;
				tiles.set(tag, mount(tag));
			}
			const tile = tiles.get(tag);
			tile.card.hidden = !assigned;
			if (!assigned && tile.card.querySelector("dialog")?.open) tile.card.querySelector("dialog").close();
			const paused = definition.inputSubscriptions?.[tag]?.paused === true;
			tile.pause.textContent = paused ? "Resume input" : "Pause input";
			tile.pause.setAttribute("aria-label", (paused ? "Resume " : "Pause ") + robotSensors.get(tag)[0] + " input for this robot");
			tile.card.querySelector(".sensor-input-state").textContent = paused ? "Input paused" : "Subscribed";
			const enabled = awake && assigned && !paused;
			tile.showSchedule?.(enabled, definition);
			tile.updateTerminal?.(awake, paused, assigned);
			if (tile.enabled !== enabled) {
				tile.enabled = enabled;
				tile.setActive?.(enabled, allowPicker);
				if (enabled && tile.surface) allowPicker = false;
				if (enabled) void tile.collect?.();
			} else if (tag === "terminal" && enabled && !tile.checkingTerminal) {
				// Retry a missed or failed handoff from the retained stack on the next dashboard refresh.
				if (tile.readings.some(awaitingDelivery)) {
					tile.checkingTerminal = true;
					void tile.collect().then(tile.refresh).finally(() => { tile.checkingTerminal = false; });
				}
			}
			const after = definition.inputSubscriptions?.[tag]?.after;
			if (tile.paused !== paused || tile.after !== after) {
				tile.paused = paused;
				tile.after = after;
				void tile.refresh?.();
			}
		}
		empty.hidden = count > 0;
		document.getElementById("robot-sensors-count").textContent = count + " assigned";
		showBacklog();
	}
	return { update, collect: () => Promise.all([...tiles.values()].filter(tile => tile.enabled).map(tile => tile.collect?.())) };
}
