"use strict";

function mountToolSettings({ store, profileId, toolScope, demo = false } = {}) {
	const form = document.getElementById("agent-tools-form");
	const list = document.getElementById("agent-tool-list");
	const columns = document.getElementById("agent-tool-columns");
	const status = document.getElementById("agent-tools-status");
	const save = document.getElementById("agent-tools-save");
	const maxToolCalls = document.getElementById("agent-max-tool-calls");
	const profiles = agentProfileDefaults.filter(profile => !profileId || profile.id === profileId);
	const supportsTool = (profile, name) => agentToolSupported(profile, name, toolScope) &&
		(!profileId || name !== "run_bash") && (!window.susi?.workspace || !name.startsWith("browser_"));
	const fields = new Map();
	let baseline;
	let savedProfiles = {};
	let saving = false;
	let panelAvailable = false;
	let readRequest = 0;

	document.getElementById("agent-tools-actions").colSpan = profiles.length + 2;
	list.style.setProperty("--tool-profile-count", profiles.length);
	for (const profile of profiles) {
		const heading = document.createElement("th");
		heading.scope = "col";
		heading.setAttribute("role", "columnheader");
		heading.textContent = profile.name;
		columns.append(heading);
	}
	for (const { function: tool } of WorkstationToolRegistry.configurableTools()) {
		if (!profiles.some(profile => supportsTool(profile, tool.name))) continue;
		const row = document.createElement("tr");
		row.setAttribute("role", "row");
		const nameCell = document.createElement("th");
		nameCell.scope = "row";
		nameCell.setAttribute("role", "rowheader");
		const name = document.createElement("code");
		name.textContent = tool.name;
		nameCell.append(name);
		const description = document.createElement("td");
		description.setAttribute("role", "cell");
		const field = document.createElement("textarea");
		field.id = "tool-description-" + tool.name;
		field.setAttribute("aria-label", "Description for " + tool.name);
		field.rows = 2;
		field.defaultValue = tool.description;
		field.readOnly = true;
		description.append(field);
		row.append(nameCell, description);
		const checks = new Map();
		for (const profile of profiles) {
			const cell = document.createElement("td");
			cell.setAttribute("role", "cell");
			const label = document.createElement("span");
			label.className = "agent-tool-profile-label";
			label.setAttribute("aria-hidden", "true");
			label.textContent = profile.name;
			cell.append(label);
			if (supportsTool(profile, tool.name)) {
				const check = document.createElement("input");
				check.type = "checkbox";
				check.setAttribute("aria-label", "Enable " + tool.name + " for " + profile.name);
				check.disabled = true;
				checks.set(profile.id, check);
				cell.append(check);
			} else {
				const dash = document.createElement("span");
				dash.setAttribute("aria-label", "Unavailable in " + profile.name);
				dash.textContent = "—";
				cell.append(dash);
			}
			row.append(cell);
		}
		fields.set(tool.name, { field, checks });
		list.append(row);
	}

	function setStatus(text, error = false) {
		status.textContent = text;
		status.toggleAttribute("data-error", error);
	}

	function readFields() {
		const toolDescriptions = {};
		const toolAvailability = Object.fromEntries(profiles.map(profile => [profile.id, {}]));
		for (const [name, { field, checks }] of fields) {
			toolDescriptions[name] = field.value;
			for (const [id, check] of checks) toolAvailability[id][name] = check.checked;
		}
		return { toolDescriptions, toolAvailability, maxToolCalls: maxToolCalls.valueAsNumber };
	}

	function editedSettings() {
		const changes = {};
		if (!baseline) return changes;
		const current = readFields();
		const diff = (next, previous) => Object.fromEntries(Object.entries(next).filter(([name, value]) => value !== previous[name]));
		const descriptions = diff(current.toolDescriptions, baseline.toolDescriptions);
		const availability = Object.fromEntries(profiles.map(({ id }) =>
			[id, diff(current.toolAvailability[id], baseline.toolAvailability[id])])
			.filter(([, flags]) => Object.keys(flags).length));
		if (Object.keys(descriptions).length) changes.toolDescriptions = descriptions;
		if (Object.keys(availability).length) changes.toolAvailability = availability;
		if (current.maxToolCalls !== baseline.maxToolCalls) changes.maxToolCalls = current.maxToolCalls;
		return changes;
	}

	function updateControls() {
		const locked = demo || !baseline || saving;
		save.disabled = locked || !Object.keys(editedSettings()).length;
		form.setAttribute("aria-busy", String(saving));
		maxToolCalls.readOnly = locked;
		for (const [name, { field, checks }] of fields) {
			field.readOnly = locked;
			const unavailable = name === "ask_experts" && !panelAvailable;
			for (const check of checks.values()) {
				check.disabled = locked || unavailable;
				if (unavailable) {
					check.title = check.parentElement.title = llmClient.expertPanelRequirement;
				} else {
					check.removeAttribute("title");
					check.parentElement.removeAttribute("title");
				}
			}
		}
	}

	function showSettings(settings) {
		for (const [name, { field, checks }] of fields) {
			field.value = settings.toolDescriptions[name] ?? field.defaultValue;
			for (const profile of profiles) {
				const check = checks.get(profile.id);
				if (check) check.checked = agentToolEnabled(savedProfiles[profile.id] ?? profile, name, settings);
			}
		}
		maxToolCalls.value = settings.maxToolCalls;
		baseline = readFields();
		updateControls();
	}

	async function refreshSettings() {
		if (saving) return;
		const request = ++readRequest;
		try {
			store ??= new WorkspaceConfigStore(await window.vfsReady);
			const config = await store.read();
			if (request !== readRequest || saving) return;
			panelAvailable = llmClient.hasExpertPanel(config);
			// A team may have shrunk while this tab had an unsaved grant.
			if (!panelAvailable && baseline) {
				for (const [id, check] of fields.get("ask_experts")?.checks ?? []) {
					check.checked = baseline.toolAvailability[id].ask_experts;
				}
			}
			if (Object.keys(editedSettings()).length) { updateControls(); return; }
			savedProfiles = agentProfiles(config);
			showSettings(agentSettings(config));
			setStatus(fields.size + " tool definitions.");
		} catch (error) {
			if (request === readRequest) setStatus("Could not load settings. " + (error.message || error), true);
		}
	}

	form.addEventListener("input", () => {
		readRequest += 1;
		updateControls();
		setStatus(Object.keys(editedSettings()).length ? "Unsaved changes." : fields.size + " tool definitions.");
	});
	form.addEventListener("submit", async event => {
		event.preventDefault();
		if (demo || !baseline || saving) return;
		saving = true;
		readRequest += 1;
		updateControls();
		setStatus("Saving settings…");
		try {
			const settings = await writeAgentSettings(editedSettings(), baseline, store);
			savedProfiles = await readAgentProfiles(store);
			showSettings(settings);
			setStatus("Settings saved. New replies will use them.");
		} catch (error) {
			setStatus("Could not save settings. " + (error.message || error), true);
		} finally {
			saving = false;
			updateControls();
		}
	});
	if (demo) {
		showSettings(agentSettings({}));
		setStatus("Create the app to change its tool settings.");
	} else {
		window.addEventListener("focus", refreshSettings);
		document.addEventListener("visibilitychange", () => { if (!document.hidden) refreshSettings(); });
		void refreshSettings();
	}
}

if (document.getElementById("agent-tools-form") && !document.body.dataset.toolProfile) mountToolSettings();
