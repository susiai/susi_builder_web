"use strict";

(async () => {
	const el = id => document.getElementById(id);
	const rows = el("profile-rows"), purpose = el("profile-purpose"), prompt = el("profile-prompt");
	const kind = el("profile-create").elements.namedItem("kind"), mission = el("profile-mission"), knowledge = el("profile-knowledge");
	const selection = el("profile-selection"), search = el("tool-search");
	const toolList = el("tool-choices"), save = el("profile-save");
	const sensorList = el("profile-sensors"), sensorSources = [...robotSensors].map(([tag, [name]]) => [tag, name]);
	let shownSensors = [];
	const builtins = WorkstationToolRegistry.configurableTools().map(tool => tool.function);
	const mindTools = new Set(robotMindTools());
	const drafts = new Map();
	const profiles = new Map();
	const typeLabels = { automation: "Robot", builtin: "Workspace", coding: "Coding Agent", prompt: "Built-in" };
	let library, store, config, settings, original, baseline, defaults, active;
	let schemas = builtins;
	let busy = false, report;
	const scope = el("profile-scope");
	function filterProfiles() {
		for (const profile of profiles.values()) profile.row.hidden = scope.value === "robots" && profile.type !== "automation";
	}

	function notice(message, error = false) {
		el("profile-status").textContent = message;
		el("profile-status").toggleAttribute("data-error", error);
	}
	async function perform(action) {
		if (busy) return;
		busy = true;
		el("profile-library").disabled = el("profile-editor").disabled = true;
		try { await action(); }
		catch (error) { notice(error.message || String(error), true); }
		finally {
			busy = false;
			el("profile-library").disabled = !profiles.size;
			el("profile-editor").disabled = purpose.disabled = !baseline;
		}
	}
	function addProfile(key, name, type, useCase) {
		const custom = type === "coding" || type === "automation";
		const category = custom ? "custom" : type;
		const id = category + ":" + key;
		const row = el("profile-row").content.firstElementChild.cloneNode(true);
		const radio = row.querySelector("input"), summary = row.querySelector(".profile-summary");
		radio.id = "profile-choice-" + id;
		radio.value = id;
		const label = row.querySelector("label");
		label.htmlFor = radio.id;
		label.querySelector("strong").textContent = name;
		label.querySelector("small").textContent = typeLabels[type];
		summary.textContent = useCase;
		summary.id = radio.id + "-purpose";
		radio.setAttribute("aria-describedby", summary.id);
		const profile = { id, key, name, type, custom, row, radio, summary };
		if (custom) {
			const button = el("custom-profile-delete").content.firstElementChild.cloneNode(true);
			button.title = "Delete profile " + name;
			button.setAttribute("aria-label", button.title);
			button.onclick = () => deleteProfile(profile);
			row.querySelector(".profile-row-heading").append(button);
		}
		profiles.set(id, profile);
		rows.append(row);
	}
	function sortRows() {
		const typeOrder = Object.keys(typeLabels);
		const sorted = [...profiles.values()].sort((a, b) =>
			typeOrder.indexOf(a.type) - typeOrder.indexOf(b.type) || a.name.localeCompare(b.name));
		rows.append(...sorted.map(profile => profile.row));
	}
	function selectedTools() {
		return [...toolList.querySelectorAll("input")].filter(check => check.disabled ? check.defaultChecked : check.checked).map(check => check.value);
	}
	function drawSensors(tags) {
		shownSensors = tags;
		const choices = new Map(sensorSources);
		for (const tag of tags) {
			if (typeof tag === "string" && !choices.has(tag)) choices.set(tag, "Unavailable sensor");
		}
		sensorList.replaceChildren();
		for (const [tag, name] of choices) {
			const label = document.createElement("label");
			const check = document.createElement("input");
			check.type = "checkbox";
			check.value = tag;
			check.checked = tags.includes(tag);
			const code = document.createElement("code");
			code.textContent = tag;
			label.append(check, name, code);
			sensorList.append(label);
		}
	}
	function selectedSensors() {
		const selected = new Set([...sensorList.querySelectorAll("input:checked")].map(check => check.value));
		// Keep the saved order and any older structured recognition entries.
		return [...shownSensors.filter(tag => typeof tag !== "string" || selected.has(tag)),
			...[...selected].filter(tag => !shownSensors.includes(tag))];
	}
	function values() {
		const data = { useCase: purpose.value, systemPrompt: prompt.value };
		if (active.type !== "prompt") data.tools = selectedTools();
		if (active.type === "automation") {
			const checked = [...el("profile-emitters").querySelectorAll("input:checked")].map(box => box.value);
			const prior = baseline.robot.emitters;
			data.robot = { ...baseline.robot, wireframe: el("profile-wireframe").value,
				emitters: [...prior.filter(key => checked.includes(key)), ...checked.filter(key => !prior.includes(key))] };
			data.sensorHistory = Object.fromEntries(Object.keys(sensorHistoryDefaults).map(key => [key, el("profile-" + key).valueAsNumber]));
			Object.assign(data, { mission: mission.value, knowledge: knowledge.value, sensors: selectedSensors() });
		}
		if (active.id === "prompt:coding") data.selectedTextInstructions = selection.value;
		return data;
	}
	function changes(data) {
		return Object.fromEntries(Object.entries(data).filter(([key, value]) =>
			JSON.stringify(baseline[key]) !== JSON.stringify(value)));
	}
	function edited() {
		const data = values();
		el("robot-capabilities").hidden = active.type !== "automation";
		if (active.type === "automation") report.update(active.key, data);
		const changed = Object.keys(changes(data)).length > 0;
		save.disabled = !changed;
		el("profile-create-robot").hidden = changed || active.type !== "automation";
		const checkedCount = toolList.querySelectorAll("input:checked").length;
		el("tool-count").textContent = data.tools ? "(" + checkedCount + " enabled)" : "";
		const coding = active.id === "prompt:coding";
		const needsPrompt = ["prompt:chat-title", "prompt:chat-summary"].includes(active.id);
		prompt.setCustomValidity(coding && !prompt.value.includes("<file>") ? "Include <file> for the current path." :
			needsPrompt && !prompt.value.trim() ? "Enter instructions for this task." : "");
		selection.setCustomValidity(coding && !selection.value.includes("<marked>") ? "Include <marked> for selected text." : "");
		active.summary.textContent = data.useCase;
		notice(changed ? "Unsaved changes." : "");
	}
	function filterTools() {
		const query = search.value.trim().toLowerCase();
		for (const row of toolList.rows) row.hidden = !row.textContent.toLowerCase().includes(query);
	}
	function drawTools(tools) {
		toolList.replaceChildren();
		for (const schema of schemas) {
			const row = el("tool-row").content.firstElementChild.cloneNode(true);
			const check = row.querySelector("input");
			check.id = "profile-tool-" + schema.name;
			check.value = schema.name;
			check.defaultChecked = tools?.includes(schema.name) ?? false;
			const inherited = active.type === "automation" && mindTools.has(schema.name);
			const unavailable = active.type === "automation" && !inherited && !schema.name.startsWith("mcp_") && !toolInScope(schema.name, "conversation");
			check.disabled = inherited || (unavailable && !check.defaultChecked);
			check.checked = inherited || check.defaultChecked;
			if (inherited || unavailable) {
				const status = document.createElement("small");
				status.textContent = inherited ? "Always on" : "Unavailable";
				check.after(status);
			}
			check.hidden = !tools;
			row.querySelector("label").htmlFor = check.id;
			row.querySelector("code").textContent = schema.label ?? schema.name;
			const description = row.querySelector(".tool-description");
			description.textContent = settings.toolDescriptions[schema.name] ?? schema.description;
			description.title = description.textContent;
			description.id = check.id + "-description";
			check.setAttribute("aria-describedby", description.id);
			toolList.append(row);
		}
		filterTools();
	}
	function show(data) {
		const automation = active.type === "automation";
		el("profile-sensor-field").disabled = !automation;
		mission.disabled = knowledge.disabled = !automation;
		el("profile-body").hidden = !automation;
		for (const key of Object.keys(sensorHistoryDefaults)) {
			const field = el("profile-" + key);
			field.disabled = !automation;
			field.value = data.sensorHistory?.[key] ?? "";
		}
		if (automation) {
			const body = data.robot;
			selectRobotWireframe(el("profile-wireframe"), body.wireframe);
			el("profile-create-robot").href = "create_robot.html?archetype=" + encodeURIComponent(AgentDefinition.localName(active.key));
			el("profile-emitters").replaceChildren(...[...new Set([...emitterTools.keys(), ...body.emitters])].map(key => {
				const label = document.createElement("label");
				const box = document.createElement("input");
				Object.assign(box, { type: "checkbox", value: key, checked: body.emitters.includes(key) });
				label.append(box, emitterTools.get(key)?.title ?? key + " (unavailable)");
				return label;
			}));
		}
		for (const id of ["mission-help", "knowledge-help"]) el(id).hidden = !automation;
		mission.value = data.mission ?? "";
		knowledge.value = data.knowledge ?? "";
		drawSensors(automation ? data.sensors : []);
		purpose.value = data.useCase;
		prompt.value = data.systemPrompt;
		selection.value = data.selectedTextInstructions ?? "";
		selection.disabled = data.selectedTextInstructions === undefined;
		el("mind-tool-help").hidden = !automation;
		el("prompt-tool-help").hidden = active.type !== "prompt";
		drawTools(data.tools);
		el("profile-restore").hidden = !defaults;
		edited();
	}
	function builtinValues(profile) {
		return { useCase: profile.description, systemPrompt: profile.instructions,
			tools: schemas.filter(tool => profile.tools.includes(tool.name)).map(tool => tool.name) };
	}
	async function select(id) {
		active = profiles.get(id);
		if (active.type !== "automation") scope.value = "all";
		filterProfiles();
		active.radio.checked = true;
		const name = active.key;
		baseline = defaults = undefined;
		search.value = "";
		el("profile-title").textContent = active.name;
		el("selected-profile-type").textContent = typeLabels[active.type];
		el("purpose-field").open = false;
		config = await store.read();
		settings = agentSettings(config);
		schemas = builtins.concat((config.mcpServers ?? []).flatMap(server => server.tools.map(tool => ({
			name: tool.alias, label: server.name + " · " + tool.name, description: tool.description
		}))));
		if (active.type === "builtin") {
			original = agentProfiles(config)[name];
			baseline = builtinValues(original);
			defaults = builtinValues(resolveAgentProfile(name));
			defaults.tools.push(...baseline.tools.filter(tool => tool.startsWith("mcp_")));
		} else {
			original = await library.read(name);
			const { useCase, systemPrompt, selectedTextInstructions } = original;
			baseline = { useCase, systemPrompt };
			if (original.kind === "automation") {
				Object.assign(baseline, { mission: original.mission, knowledge: original.knowledge, sensors: original.sensors,
					sensorHistory: sensorHistoryPolicy(original), robot: { ...original.startingRobotBody(config),
						wireframe: original.robot?.wireframe || robotDefaultWireframe } });
			}
			if (selectedTextInstructions !== undefined) baseline.selectedTextInstructions = selectedTextInstructions;
			if (active.custom) {
				const profile = customAgentProfile(original);
				for (const tool of profile.tools) {
					if (!schemas.some(schema => schema.name === tool)) schemas = [...schemas, { name: tool, description: "Unavailable in this workspace." }];
				}
				baseline.tools = schemas.filter(tool => profile.tools.includes(tool.name)).map(tool => tool.name);
			}
			if (Object.hasOwn(library.defaults, name)) defaults = { ...baseline, ...library.defaults[name] };
		}
		kind.value = active.type === "automation" ? "automation" : "interactive";
		const draft = drafts.get(id);
		if (draft) {
			// Compare a restored draft against the version the user actually edited.
			original = draft.original;
			baseline = draft.baseline;
			schemas = draft.schemas;
		}
		show(draft?.data ?? baseline);
		const robot = active.type === "automation";
		setRobotPageSelection({ archetype: robot ? AgentDefinition.localName(active.key) : null, profile: robot ? null : active.id });
	}
	function rememberDraft() {
		if (baseline && !save.disabled) drafts.set(active.id, { original, baseline, schemas, data: values() });
		else if (active) drafts.delete(active.id);
	}
	scope.onchange = () => perform(async () => {
		if (scope.value === "robots" && active.type !== "automation") {
			const first = [...profiles.values()].find(profile => profile.type === "automation");
			if (first) { rememberDraft(); await select(first.id); }
			else { scope.value = "all"; notice("Create a Robot profile to start an archetype."); }
		}
		filterProfiles();
	});
	rows.onchange = async event => {
		const radio = event.target;
		if (radio.name !== "selected-profile" || busy) return;
		await perform(async () => {
			rememberDraft();
			await select(radio.value);
		});
		radio.focus({ preventScroll: true });
	};
	purpose.oninput = edited;
	search.oninput = filterTools;
	el("profile-form").oninput = event => {
		if (event.target === search) return;
		edited();
	};
	el("profile-restore").onclick = () => show(defaults);
	el("profile-form").onsubmit = event => {
		event.preventDefault();
		return perform(async () => {
			const data = values(), edits = changes(data);
			if (active.type === "builtin") {
				const id = original.id;
				const flags = names => Object.fromEntries(schemas.map(({ name }) => [name, names.includes(name)]));
				const prior = flags(baseline.tools);
				const editedFlags = Object.fromEntries(Object.entries(flags(data.tools)).filter(([name, value]) => value !== prior[name]));
				const patch = Object.keys(editedFlags).length ? { toolAvailability: { [id]: editedFlags } } : {};
				if (edits.useCase !== undefined || edits.systemPrompt !== undefined) {
					patch.profile = { id };
					if (edits.useCase !== undefined) patch.profile.description = data.useCase;
					if (edits.systemPrompt !== undefined) patch.profile.instructions = data.systemPrompt;
				}
				await writeAgentSettings(patch, { profile: original, toolAvailability: { [id]: prior } }, store);
			} else {
				await library.save(original, edits);
			}
			drafts.delete(active.id);
			await select(active.id);
			notice("Profile saved.");
		});
	};
	el("profile-create").onsubmit = event => {
		event.preventDefault();
		const copy = event.submitter === el("profile-copy");
		if (copy && !baseline) return;
		return perform(async () => {
			const name = el("profile-name").value;
			const automation = kind.value === "automation";
			const key = automation ? AgentDefinition.automationFolder + name : name;
			const data = copy ? values() : { useCase: "", systemPrompt: "", tools: [] };
			delete data.selectedTextInstructions;
			data.tools ??= [];
			if (automation) {
				data.mission ??= "";
				data.knowledge ??= "";
				data.sensors ??= [];
				data.robot = { emitters: [], wireframe: robotDefaultWireframe, ...data.robot, displayName: name };
			} else {
				delete data.mission;
				delete data.knowledge;
				delete data.sensors;
				delete data.robot;
				delete data.sensorHistory;
			}
			const definition = await library.create(key, { ...data, kind: automation ? "automation" : "coding" });
			rememberDraft();
			addProfile(key, name, definition.kind, data.useCase);
			sortRows();
			el("profile-name").value = "";
			await select("custom:" + key);
			notice(automation ? "Robot profile created." : "Profile created. Choose it in Coding Agent.");
		});
	};
	async function deleteProfile(profile) {
		if (busy || !profile.custom || !confirm(`Delete the ${typeLabels[profile.type]} profile “${profile.name}” from this workspace?`)) return;
		await perform(async () => {
			await library.remove(profile.key);
			drafts.delete(profile.id);
			profiles.delete(profile.id);
			profile.row.remove();
			if (active === profile) await select([...profiles.values()].find(item => item.type === "automation")?.id ?? "builtin:builder");
			notice(`Deleted profile “${profile.name}”.`);
		});
		if (!profile.row.isConnected) active.radio.focus({ preventScroll: true });
	}
	await perform(async () => {
		const vfs = await window.vfsReady;
		report = mountRobotCapabilityReport(el("robot-capabilities"), vfs);
		library = await AgentDefinitions.openRobotLibrary(vfs);
		store = library.store;
		await populateRobotWireframes(vfs, el("profile-wireframe"));
		for (const profile of Object.values(agentProfiles(library.config))) {
			addProfile(profile.id, profile.name, "builtin", profile.description);
		}
		for (const key of library.names()) {
			const saved = library.config.agentDefinitions?.[key] ?? library.defaults[key];
			const type = AgentDefinition.profileKind(key, saved) ?? "prompt";
			addProfile(key, saved?.robot?.displayName || AgentDefinition.localName(key), type, saved?.useCase ?? "Purpose unavailable.");
		}
		sortRows();
		const requested = new URLSearchParams(location.search).get("archetype");
		const robotId = "custom:" + AgentDefinition.automationFolder;
		const first = [...profiles.values()].find(profile => profile.type === "automation");
		const other = new URLSearchParams(location.search).get("profile");
		const preferred = !requested && profiles.has(other) ? other : robotId + (requested ?? "companion");
		await select(profiles.has(preferred) ? preferred : first?.id ?? "builtin:builder");
		if (requested && !profiles.has(preferred)) notice("This Robot profile is no longer in the library.");
	});
})();
