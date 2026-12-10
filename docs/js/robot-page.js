"use strict";

function mountRobotMind(form, store, signal) {
	const fields = [...form.querySelectorAll("textarea")];
	const save = form.querySelector('[type="submit"]');
	const discard = form.querySelector('[type="button"]');
	const status = form.querySelector('[role="status"]');
	const dirty = field => field.value !== field.defaultValue;
	let agent, busy = false;

	function controls() {
		save.disabled = discard.disabled = busy || !fields.some(dirty);
		for (const field of fields) field.readOnly = busy;
		// Older instances can have blank instructions and still receive a mission or knowledge edit.
		const instructions = form.elements.systemPrompt;
		instructions.required = Boolean(instructions.defaultValue) || dirty(instructions);
	}

	function show(next, reset = false) {
		agent = next;
		if (busy && !reset) return;
		for (const field of fields) {
			const text = (next.data[field.name] ?? "").replace(/\r\n?/g, "\n");
			if (!reset && dirty(field)) continue;
			if (field.defaultValue !== text) field.defaultValue = text;
			if (field.value !== text) field.value = text;
		}
		controls();
	}

	async function finish(saveEdits) {
		if (busy || signal.aborted) return;
		const target = agent;
		const changes = fields.filter(dirty).map(field => ({ field: field.name, before: field.defaultValue, value: field.value }));
		busy = true;
		controls();
		try {
			const data = saveEdits ? await store.saveRobotMind(target, changes) : await store.definition(target);
			show({ ...target, data }, true);
			status.removeAttribute("data-error");
			status.textContent = saveEdits ? "Saved for the next reply." : "Loaded the saved definition.";
		} catch (error) {
			status.toggleAttribute("data-error", true);
			status.textContent = error.message || String(error);
		} finally { busy = false; controls(); }
	}

	form.addEventListener("input", () => {
		status.textContent = "";
		controls();
	}, { signal });
	form.addEventListener("submit", event => {
		event.preventDefault();
		void finish(true);
	}, { signal });
	discard.addEventListener("click", () => void finish(false), { signal });
	return show;
}

(async () => {
	const byId = name => document.getElementById("robot-" + name);
	const vfs = await window.vfsReady;
	const store = new AutomationStorage(vfs);
	const lifetime = new AbortController();
	const { signal } = lifetime;
	let output;
	window.addEventListener("pagehide", () => {
		lifetime.abort();
		for (const source of [store, output]) {
			source?.channel?.close();
			if (source) source.channel = null;
		}
	}, { once: true });
	window.addEventListener("pageshow", event => { if (event.persisted) location.reload(); });
	vfs.addEventListener("reset", () => lifetime.abort(), { signal });
	const agents = await store.instances({ includeDamaged: true });
	const params = new URLSearchParams(location.search);
	const requestedName = params.get("name");
	const legacyId = params.get("id");
	if (requestedName === null && legacyId) {
		const previous = agents.find(agent => agent.data?.instanceId === legacyId);
		if (previous) {
			location.replace(robotUrl(previous.name));
			return;
		}
	}
	const active = agents.find(agent => agent.name === requestedName);
	const status = byId("open-status");
	status.textContent = "";
	if (!active || active.problem) {
		if (active?.problem) status.textContent = "Repair the definition for " + active.name + " to open this robot.";
		else if (requestedName || legacyId) status.textContent = "This robot is unavailable in this workspace.";
		const gallery = byId("library");
		gallery.hidden = false;
		await mountRobotGallery(store, gallery, { dialog: byId("delete-dialog"), empty: byId("empty"), signal, initial: agents,
			notice: message => { status.textContent = message; } });
		return;
	}
	const leaveDeletedRobot = () => {
		if (signal.aborted) return;
		lifetime.abort();
		location.replace("robot.html");
	};
	store.channel?.addEventListener("message", ({ data }) => {
		if (data?.type === "robot-deleted" && data.id === active.data.instanceId) leaveDeletedRobot();
	}, { signal });
	const body = byId("body");
	body.hidden = false;
	byId("gallery-link").hidden = false;
	byId("power-panel").hidden = false;
	const render = mountWireframePreview(byId("canvas"), { rotationToggle: byId("rotation") });
	byId("archetype").textContent = active.data.robot?.displayName || AgentDefinition.localName(active.data.source);
	const showMind = mountRobotMind(byId("mind"), store, signal);
	let sensors, appearance, appearanceRevision, meshRequest = 0;
	const modelPicker = byId("wireframe-choice");
	const modelNotice = byId("wireframe-notice");
	function showSelection() {
		modelPicker.querySelector("option[data-current]")?.remove();
		if (!Array.from(modelPicker.options).some(option => option.value === appearance)) {
			const option = new Option(appearance, appearance);
			option.dataset.current = "";
			modelPicker.prepend(option);
		}
		modelPicker.value = appearance;
	}
	async function loadModelChoices() {
		const options = document.createElement("select");
		await populateRobotWireframes(vfs, options);
		modelPicker.replaceChildren(...options.children);
		showSelection();
	}
	let displayedName = requestedName, updateTools;
	const paint = (agent, allowPicker = false) => {
		const { data } = agent;
		updateTools?.(agent);
		if (agent.name !== displayedName) {
			displayedName = agent.name;
			const address = robotUrl(agent.name);
			if (location.protocol === "file:") {
				location.replace(address);
				return;
			}
			history.replaceState(null, "", address);
		}
		if (byId("name").textContent !== agent.name) byId("name").textContent = agent.name;
		byId("purpose").textContent = data.useCase || "—";
		showMind(agent);
		const wireframe = robotWireframePath(agent);
		byId("edit-wireframe").href = "robot_build_wireframe.html?name=" + encodeURIComponent(agent.name);
		if (appearance !== wireframe || appearanceRevision !== data.robot?.wireframeRevision) {
			appearance = wireframe;
			appearanceRevision = data.robot?.wireframeRevision;
			showSelection();
			byId("mesh-file").textContent = typeof wireframe === "string" ? wireframe.split("/").pop() : "";
			byId("mesh-stats").textContent = "";
			render(undefined);
			const revision = ++meshRequest;
			readRobotWireframe(vfs, wireframe, agent.name).then(mesh => {
				if (revision !== meshRequest || signal.aborted) return;
				render(mesh);
				byId("mesh-stats").textContent = mesh.vertices.length.toLocaleString() + " vertices · " + mesh.edges.length.toLocaleString() + " edges";
				byId("icon-status").textContent = "";
			}).catch(error => {
				if (revision !== meshRequest || signal.aborted) return;
				byId("icon-status").textContent = "Could not load the robot wireframe. " + (error.message || error);
				render(undefined);
			});
		}
		sensors?.update(agent, allowPicker);
	};
	paint(active);
	output = new RobotEmitterStore(vfs);
	let workspaceConfig = await new WorkspaceConfigStore(vfs).read();
	const report = mountRobotCapabilityReport(byId("capabilities"), vfs);
	function openCapabilityLink() {
		if (location.hash === "#robot-capabilities") byId("capabilities").open = true;
	}
	openCapabilityLink();
	window.addEventListener("hashchange", openCapabilityLink, { signal });
	let defaults = emitterSettings(workspaceConfig);
	const enabled = robotEmitterSelection(active.data, defaults);
	const cards = new Map(), checkboxes = [];
	let current = active;
	loadModelChoices().then(() => { modelPicker.disabled = false; }).catch(error => {
		modelNotice.textContent = error.message || String(error);
	});
	modelPicker.addEventListener("change", async () => {
		const target = current;
		modelPicker.disabled = true;
		modelNotice.textContent = "";
		try {
			const { data, savedCopy } = await changeRobotWireframe(store, target, modelPicker.value);
			if (signal.aborted) return;
			current = { ...target, data };
			paint(current);
			if (savedCopy) {
				await loadModelChoices();
				modelNotice.textContent = "Previous model saved in " + savedCopy + ".";
			}
		} catch (error) {
			modelNotice.textContent = error.message || String(error);
		} finally {
			showSelection();
			modelPicker.disabled = false;
		}
	}, { signal });
	bindSoulExtraction(byId("extract"), store, () => current, message => { status.textContent = message; });
	function addChoice(group, name, title) {
		const label = robotElement("label");
		const input = robotElement("input");
		input.type = "checkbox";
		label.append(input, title);
		byId(group === "emitters" ? "emitter-choices" : "tool-choices").append(label);
		checkboxes.push({ group, name, input });
		input.onchange = () => setChoice(group, name, title, input.checked);
	}
	const savingTools = new Set();
	async function setChoice(group, name, title, enabled) {
		const key = group + "/" + name;
		if (savingTools.has(key)) return;
		savingTools.add(key);
		const agent = current;
		updateTools(current);
		try {
			const data = await store.setRobotTool(agent, group, name, enabled);
			current = { ...agent, data };
			byId("tools-status").textContent = title + (enabled ? " enabled" : " disabled") + " for the next reply.";
		} catch (error) { byId("tools-status").textContent = error.message || String(error); }
		finally { savingTools.delete(key); updateTools(current); }
	}

	for (const [kind, tool] of emitterTools) addChoice("emitters", kind, tool.title);
	for (const [name, title] of robotToolChoices(workspaceConfig)) addChoice("tools", name, title);
	updateTools = agent => {
		current = agent;
		byId("emitter-settings").href = "robot_configuration_emitter.html?name=" + encodeURIComponent(agent.name);
		const selected = robotEmitterSelection(agent.data, defaults);
		report.update(agent.data.source, agent.data);
		const notes = byId("capability-notes");
		notes.textContent = robotCapabilityNotes(agent.data, selected, workspaceConfig).join(" ");
		notes.hidden = !notes.textContent;
		for (const { group, name, input } of checkboxes) {
			input.disabled = savingTools.has(group + "/" + name);
			if (!input.disabled) input.checked = (group === "emitters" ? selected : agent.data.tools ?? []).includes(name);
		}
		for (const [kind, { card, availability, toggle }] of cards) {
			const on = selected.includes(kind);
			toggle.disabled = savingTools.has("emitters/" + kind);
			if (card.dataset.enabled === String(on)) continue;
			card.dataset.enabled = String(on);
			availability.textContent = on ? "Enabled" : "Disabled";
			toggle.textContent = on ? "Disable" : "Enable";
			toggle.setAttribute("aria-label", toggle.textContent + " " + emitterTools.get(kind).title);
		}
		const count = [...emitterTools.keys()].filter(kind => selected.includes(kind)).length + " enabled";
		if (byId("emitters-count").textContent !== count) byId("emitters-count").textContent = count;
	};
	const refreshDefaults = async () => {
		try {
			workspaceConfig = await new WorkspaceConfigStore(vfs).read();
			defaults = emitterSettings(workspaceConfig);
			const choices = robotToolChoices(workspaceConfig);
			for (const choice of [...checkboxes]) if (choice.group === "tools" && !choices.has(choice.name)) {
				choice.input.parentNode.remove();
				checkboxes.splice(checkboxes.indexOf(choice), 1);
			}
			for (const [key, title] of choices) if (!checkboxes.some(choice => choice.group === "tools" && choice.name === key)) addChoice("tools", key, title);
			if (!signal.aborted) updateTools(current);
		} catch (error) { byId("tools-status").textContent = error.message || String(error); }
	};
	window.addEventListener("focus", () => {
		void refreshDefaults();
	}, { signal });
	store.channel?.addEventListener("message", ({ data }) => {
		if (data?.type === "robot-wireframe" && data.path && data.path === appearance) {
			appearance = undefined;
			paint(current);
		}
		if (data?.type === "emitter-defaults") { report.refresh(); void refreshDefaults(); }
	}, { signal });
	const panels = new Map();
	byId("sensors-count").textContent = [...new Set(active.data.sensors)].filter(tag => robotSensors.has(tag)).length + " assigned";
	byId("emitters-count").textContent = [...emitterTools.keys()].filter(kind => enabled.includes(kind)).length + " enabled";
	const emitters = [...emitterTools].sort(([first], [second]) => Number(enabled.includes(second)) - Number(enabled.includes(first)));
	for (const [kind, tool] of emitters) {
		const card = robotElement("article", "", "robot-card robot-emitter-card");
		if (kind === "question") card.id = "robot-question-output";
		const title = robotElement("h3");
		title.append(robotIcon(tool.icon), tool.title);
		const availability = robotElement("p", enabled.includes(kind) ? "Enabled" : "Disabled", "robot-port-state");
		const toggle = robotElement("button", "", "emitter-secondary");
		toggle.type = "button";
		toggle.onclick = () => setChoice("emitters", kind, tool.title, card.dataset.enabled !== "true");
		const access = robotElement("div", "", "robot-emitter-access");
		access.append(availability, toggle);
		cards.set(kind, { card, availability, toggle });
		const list = robotElement("ul", "", "emitter-list");
		list.dataset.emitterList = "";
		list.setAttribute("aria-label", tool.title + " activity");
		const status = robotElement("p", "", "emitter-status");
		status.dataset.emitterStatus = "";
		status.setAttribute("role", "status");
		const stop = robotElement("button", "Stop audio", "emitter-secondary");
		stop.type = "button";
		stop.hidden = true;
		stop.dataset.emitterStop = "";
		card.append(title, access, status, stop, list);
		byId("emitters").append(card);
		panels.set(kind, mountEmitterActivity(card, output, { instanceId: active.data.instanceId, kind, signal,
			onPendingQuestion: kind === "question" ? entry => {
				const link = byId("pending-question");
				link.hidden = !entry;
				link.textContent = entry ? "Answer question · " + entry.text : "";
			} : undefined }));
	}
	updateTools(active);
	const runtime = new AutomationRuntime(store, output, entry => void panels.get(entry.kind)?.play(entry, true));
	let tick;
	sensors = await mountRobotSensors(byId("sensors"), store, active, () => tick?.(), signal);
	active.data = await store.definition(active);
	paint(active);
	tick = mountRobotAgent(active, store, runtime, paint, signal, leaveDeletedRobot);
	window.addEventListener("focus", sensors.collect, { signal });
})().catch(error => {
	document.getElementById("robot-open-status").textContent = error.message || String(error);
});
