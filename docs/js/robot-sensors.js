"use strict";

async function mountRobotSensors(container, store, agent, onDelivery, signal) {
	let settings = await pageSettings.read("sensors");
	signal.throwIfAborted();
	window.addEventListener("focus", () => {
		pageSettings.read("sensors").then(value => { settings = value; }).catch(() => {});
	}, { signal });
	const tiles = new Map(), membership = new Map(), saving = new Set();
	let definition = agent.data;
	const feedback = document.getElementById("robot-input-status");
	const backlog = document.getElementById("robot-input-backlog");
	const empty = robotElement("p", "Choose inputs under Manage robot inputs.", "robot-status");
	container.append(empty);
	function showBacklog() {
		const count = [...tiles.values()].reduce((sum, tile) => sum + tile.readings.filter(row =>
			sensorGraceEnd(row) > Date.now() && AutomationStorage.acceptsInput(definition, row.sensor, row) &&
			!row.agentReceipts?.some(receipt => receipt.instanceId === definition.instanceId)).length, 0);
		backlog.textContent = count + " retained reading" + (count === 1 ? "" : "s") + " awaiting delivery or review";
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
		const queue = new SensorDeliveryQueue(store.vfs, tag);
		const card = document.getElementById("robot-sensor-tile").content.firstElementChild.cloneNode(true);
		card.dataset.sensor = tag;
		const find = selector => card.querySelector(selector);
		find("h3").textContent = title;
		find(".sensor-dial").append(robotIcon(icon));
		const start = find(".sensor-switch"), activity = find(".sensor-indicator");
		const error = find(".sensor-fault"), controls = find(".sensor-tile-controls");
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
		if (tag === "terminal") {
			const form = robotElement("form");
			const input = robotElement("input");
			Object.assign(input, { id: "robot-terminal-input", disabled: true, required: true, type: "text" });
			const label = robotElement("label", "Terminal input");
			label.htmlFor = input.id;
			const send = robotElement("button", "Send line");
			Object.assign(send, { type: "submit", disabled: true });
			const row = robotElement("div", "", "robot-action-row");
			row.append(input, send);
			form.append(label, row);
			inputPanel.append(form);
			Object.assign(elements, { form, input, send });
		}
		const delivery = find(".sensor-delivery"), next = find(".robot-sensor-readings");
		const dismiss = next.querySelector("button");
		next.querySelector("ul").setAttribute("aria-label", title + " readings, newest first");
		const count = stackKey.querySelector("strong"), last = find(".sensor-identity time");
		container.append(card);
		const activation = { toggle: start, activity, error, controls };
		const setActive = bindSensorActivation(key => activation[key], capture, title.toLowerCase(), async request => {
			// A standby tab can take over long after it last had focus. Display
			// pickers must start within the click, using the settings loaded on focus.
			if (!capture.surface) settings = await pageSettings.read("sensors");
			request.throwIfAborted();
			return startConfiguredSensor(capture, settings, elements);
		}, signal, false);
		const pause = find(".sensor-pause");
		pause.onclick = () => change(tag, definition.inputSubscriptions?.[tag]?.paused ? "resume" : "pause");
		const close = monitor.querySelector("form[method=dialog] button");
		const stack = { toggle: close, error: monitor.querySelector("[data-error]"), delivery, next, dismiss };
		let previousReadings, pulseTimer;
		signal.addEventListener("abort", () => clearTimeout(pulseTimer), { once: true });
		const tile = { card, pause, setActive, surface: capture.surface, readings: [] };
		tile.refresh = mountSensorStack(key => stack[key], queue, title.toLowerCase(), signal, (rows, shared) => {
			tile.readings = shared;
			showBacklog();
			if (monitor.open && !rows.length && next.contains(document.activeElement)) close.focus();
			count.textContent = String(rows.length).padStart(2, "0");
			stackKey.setAttribute("aria-label", title + " data stack, " + rows.length + (rows.length === 1 ? " reading" : " readings"));
			const latest = rows.at(-1);
			if (latest?.reviewUntil > Date.now() && previousReadings && !previousReadings.has(latest.id) && activity.dataset.phase !== "idle") {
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
		}, tag === "microphone" ? definition.instanceId : undefined, row => AutomationStorage.acceptsInput(definition, tag, row));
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
			if (!assigned && tile.card.querySelector("dialog").open) tile.card.querySelector("dialog").close();
			const paused = definition.inputSubscriptions?.[tag]?.paused === true;
			tile.pause.textContent = paused ? "Resume input" : "Pause input";
			tile.pause.setAttribute("aria-label", (paused ? "Resume " : "Pause ") + robotSensors.get(tag)[0] + " input for this robot");
			tile.card.querySelector(".sensor-input-state").textContent = paused ? "Input paused" : "Subscribed";
			const enabled = awake && assigned && !paused;
			if (tile.enabled !== enabled) {
				tile.enabled = enabled;
				tile.setActive(enabled, allowPicker);
				if (enabled && tile.surface) allowPicker = false;
				if (enabled) void tile.collect();
			}
			const after = definition.inputSubscriptions?.[tag]?.after;
			if (tile.paused !== paused || tile.after !== after) {
				tile.paused = paused;
				tile.after = after;
				void tile.refresh();
			}
		}
		empty.hidden = count > 0;
		document.getElementById("robot-sensors-count").textContent = count + " assigned";
		showBacklog();
	}
	return { update, collect: () => Promise.all([...tiles.values()].filter(tile => tile.enabled).map(tile => tile.collect())) };
}
