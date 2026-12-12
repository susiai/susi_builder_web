"use strict";

async function loadRobotStarters(vfs, library) {
	const entries = await vfs.readDefaults(path => path === WorkspaceConfigStore.defaultPath ||
		/^\/Library\/Wireframe\/[^/]+\.obj$/i.test(path));
	const files = new Map(entries.map(({ path, value }) => [path, value]));
	const config = WorkspaceConfigStore.parse(files.get(WorkspaceConfigStore.defaultPath));
	const starters = robotArchetypes(await AgentDefinitions.open(library.store, config))
		.filter(({ source }) => !library.hasProfileName(source));
	if (!starters.length) throw new Error("No starter profiles are available with unused names. Open Robot Profiles to create one.");

	const models = new Map();
	for (const { wireframe } of starters) {
		if (!files.has(wireframe)) throw new Error("Missing starter wireframe: " + wireframe);
		models.set(wireframe, files.get(wireframe));
	}
	return { starters, models, records: config.agentDefinitions };
}

(async () => {
	const form = document.getElementById("robot-create-form");
	const fields = form.elements;
	const status = document.getElementById("robot-create-status");
	const previewStatus = document.getElementById("robot-preview-status");
	const vfs = await window.vfsReady;
	const storage = new AutomationStorage(vfs);
	window.addEventListener("pagehide", event => { if (!event.persisted) storage.channel?.close(); });
	const canvas = document.getElementById("robot-create-canvas");
	const render = mountWireframePreview(canvas, { rotationToggle: document.getElementById("robot-preview-rotation") });
	const library = await AgentDefinitions.openRobotLibrary(vfs);
	const profiles = robotArchetypes(library);
	const bundle = profiles.length ? null : await loadRobotStarters(vfs, library);
	const templates = bundle?.starters ?? profiles;
	const requested = new URLSearchParams(location.search).get("archetype");
	const profileLink = document.getElementById("robot-edit-archetype");
	if (bundle) {
		profileLink.parentElement.hidden = true;
		document.getElementById("robot-starter-info").hidden = false;
	}

	async function loadMesh(path) {
		try { return await readRobotWireframe(vfs, path); }
		catch (error) {
			if (error.code !== "ENOENT" || !bundle?.models.has(path)) throw error;
			return parseWireframeObj(bundle.models.get(path));
		}
	}
	let template, shownIcon, iconRequest = 0;
	const groups = {
		sensors: new Map([...robotSensors].map(([key, [title]]) => [key, title])),
		emitters: new Map([...emitterTools].map(([key, tool]) => [key, tool.title])),
		tools: robotToolChoices(library.config)
	};
	const blockIcons = {
		sensors: new Map([...robotSensors].map(([key, [, icon]]) => [key, icon])),
		emitters: new Map([...emitterTools].map(([key, tool]) => [key, tool.icon]))
	};

	function addChoices(id, name, choices) {
		const target = document.getElementById(id);
		for (const [value, title] of choices) {
			const label = robotElement("label");
			const checkbox = robotElement("input");
			Object.assign(checkbox, { type: "checkbox", name, value });
			if (blockIcons[name]) {
				label.className = "function-block";
				label.append(robotIcon(blockIcons[name].get(value)), checkbox, robotElement("span", title));
			} else {
				label.append(checkbox, " ", title);
			}
			target.append(label);
		}
	}
	for (const preset of templates) {
		for (const key of preset.tools ?? []) {
			if (!groups.tools.has(key)) groups.tools.set(key, key.replaceAll("_", " ") + " (previously assigned)");
		}
		for (const group of ["sensors", "emitters"]) {
			for (const key of preset[group]) {
				if (typeof key === "string" && !groups[group].has(key)) groups[group].set(key, key + " (unavailable)");
			}
		}
	}
	for (const [group, id] of Object.entries({ sensors: "sensor", emitters: "emitter", tools: "tool" })) {
		addChoices(`robot-${id}-options`, group, groups[group]);
	}

	await populateRobotWireframes(vfs, fields.wireframe, bundle ? [...bundle.models.keys()] : []);
	const hasWireframeChoices = fields.wireframe.options.length > 0;

	const drafts = new Map();
	const report = mountRobotCapabilityReport(document.getElementById("robot-capabilities"), vfs, saved => {
		const choices = robotToolChoices(saved);
		const selected = new FormData(form).getAll("tools");
		for (const key of new Set([...selected, ...[...drafts.values()].flatMap(draft => draft.getAll("tools")), ...templates.flatMap(preset => preset.tools ?? [])])) {
			if (!choices.has(key)) choices.set(key, key + " (previously assigned)");
		}
		if (JSON.stringify([...choices]) === JSON.stringify([...groups.tools])) return;
		groups.tools = choices;
		document.getElementById("robot-tool-options").replaceChildren();
		addChoices("robot-tool-options", "tools", choices);
		for (const box of form.querySelectorAll('input[name="tools"]')) box.checked = selected.includes(box.value);
	});
	const templateButtons = new Map();
	for (const preset of templates) {
		const button = robotElement("button", "", "robot-template");
		button.type = "button";
		button.setAttribute("aria-pressed", "false");
		button.append(robotIcon(preset.symbol), robotElement("strong", preset.name), robotElement("span", preset.useCase));
		button.onclick = () => selectTemplate(preset);
		templateButtons.set(preset.id, button);
		document.getElementById("robot-templates").append(button);
	}

	const previewedBlocks = new Map();
	function previewSelection() {
		const data = new FormData(form);
		document.getElementById("robot-preview-name").textContent = fields.name.value.trim() || template.name;
		document.getElementById("robot-preview-purpose").textContent = fields.useCase.value.trim();
		for (const group of Object.keys(blockIcons)) {
			const keys = data.getAll(group);
			const signature = keys.join(",");
			if (previewedBlocks.get(group) === signature) continue;
			previewedBlocks.set(group, signature);
			document.getElementById("robot-count-" + group).textContent = keys.length + " selected";
			const chips = keys.map(key => {
				const chip = robotElement("span", "", "block-chip");
				chip.append(robotIcon(blockIcons[group].get(key)), groups[group].get(key));
				return chip;
			});
			document.getElementById("robot-preview-" + group).replaceChildren(...(chips.length ? chips : ["None selected"]));
		}
		report.update(template.source, { sensors: [...data.getAll("sensors"), ...template.sensors.filter(tag => typeof tag !== "string")],
			tools: data.getAll("tools"), robot: { emitters: data.getAll("emitters") } });
		const path = fields.wireframe.value;
		if (shownIcon === path) return;
		shownIcon = path;
		const request = ++iconRequest;
		document.getElementById("robot-preview-file").textContent = path.split("/").pop();
		document.getElementById("robot-preview-geometry").textContent = "";
		previewStatus.textContent = "Loading wireframe…";
		loadMesh(path).then(mesh => {
			if (request !== iconRequest) return;
			render(mesh);
			document.getElementById("robot-preview-geometry").textContent = mesh.edges.length.toLocaleString() + " edges";
			previewStatus.textContent = "";
		}).catch(error => {
			if (request !== iconRequest) return;
			render(undefined);
			previewStatus.textContent = hasWireframeChoices ? error.message || String(error) :
				"Add an OBJ to /Library/Wireframe/ in File Explorer, then reload to choose it.";
		});
	}

	function selectTemplate(next) {
		if (next === template) return;
		if (template) drafts.set(template.id, new FormData(form));
		const draft = drafts.get(next.id);
		template = next;
		setRobotPageSelection({ archetype: next.id });
		document.getElementById("robot-current-template").textContent = next.name;
		fields.name.value = draft?.get("name") ?? next.name;
		for (const key of ["useCase", "systemPrompt", "mission", "knowledge"]) fields[key].value = draft?.get(key) ?? (key === "systemPrompt" ? AutomationStorage.initialInstructions(next[key]) : next[key]);
		for (const key of Object.keys(groups)) {
			const selected = draft?.getAll(key) ?? next[key] ?? [];
			for (const control of form.querySelectorAll(`input[name="${key}"]`)) control.checked = selected.includes(control.value);
		}
		for (const [key, value] of Object.entries(sensorHistoryPolicy(next))) fields[key].value = draft?.get(key) ?? value;
		selectRobotWireframe(fields.wireframe, draft?.get("wireframe") ?? next.wireframe);
		profileLink.href = "robot_profiles.html?archetype=" + encodeURIComponent(next.id);
		for (const [id, button] of templateButtons) button.setAttribute("aria-pressed", String(id === next.id));
		previewSelection();
	}

	const settings = document.getElementById("robot-settings");
	settings.hidden = false;
	settings.disabled = false;
	selectTemplate(templates.find(row => row.id === requested) ?? templates[0]);
	form.addEventListener("input", previewSelection);
	form.addEventListener("invalid", event => {
		const details = event.target.closest("details");
		if (details) details.open = true;
	}, true);
	const birth = document.getElementById("robot-birth");
	window.addEventListener("pageshow", event => {
		if (!event.persisted) return;
		birth.hidden = true;
		settings.disabled = false;
		status.textContent = "";
	});
	form.addEventListener("submit", async event => {
		event.preventDefault();
		if (settings.disabled) return;
		const data = new FormData(form);
		const trimmed = key => data.get(key).trim();
		settings.disabled = true;
		status.textContent = "Creating robot…";
		let instance;
		try {
			const name = trimmed("name");
			storage.root(name);
			const useCase = trimmed("useCase"), systemPrompt = data.get("systemPrompt");
			if (!useCase || !systemPrompt.trim()) throw new Error("Enter a purpose and instructions for the robot.");
			const wireframe = data.get("wireframe");
			await loadMesh(wireframe);
			const sensorHistory = sensorHistoryPolicy({ sensorHistory:
				Object.fromEntries(Object.keys(sensorHistoryDefaults).map(key => [key, Number(data.get(key))])) });
			instance = await storage.create(template.source, name, {
				kind: "automation", useCase, systemPrompt, mission: data.get("mission"), knowledge: data.get("knowledge"),
				sensors: [...data.getAll("sensors"), ...template.sensors.filter(tag => typeof tag !== "string")], tools: data.getAll("tools"), sensorHistory,
				robot: { ...template.robot, displayName: template.name, wireframe, emitters: data.getAll("emitters") }
			}, bundle);
		} catch (error) {
			status.textContent = error.message || String(error);
			settings.disabled = false;
			return;
		}
		try {
			if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
				const portrait = document.getElementById("robot-birth-portrait");
				portrait.width = canvas.width;
				portrait.height = canvas.height;
				portrait.getContext("2d")?.drawImage(canvas, 0, 0);
				document.getElementById("robot-birth-name").textContent = instance.name;
				birth.hidden = false;
				await new Promise(resolve => setTimeout(resolve, 750));
			}
		} finally {
			location.assign(robotUrl(instance.name));
		}
	});
	status.textContent = requested && !templates.some(row => row.id === requested)
		? "The requested archetype is unavailable. Choose a profile for this robot." : "";
})().catch(error => {
	document.getElementById("robot-create-status").textContent = error.message || String(error);
	document.getElementById("robot-profile-recovery").hidden = false;
});
