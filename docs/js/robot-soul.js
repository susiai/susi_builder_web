"use strict";

async function extractRobotSoul(store, agent) {
	if ((await RobotEmitterStore.rows(store.vfs, emitterActivityPath)).some(row => row.instanceId === agent.data.instanceId)) {
		await RobotEmitterStore.migrate(store.vfs, agent);
	}
	await store.definition(agent);
	const entries = await store.vfs.readFolderTree(store.root(agent.name));
	const definition = entries.find(entry => entry.path === AutomationStorage.definitionFile);
	if (!definition) throw new Error("This robot is no longer available.");
	const data = AutomationStorage.readDefinition(definition.value);
	if (data.instanceId !== agent.data.instanceId) throw new Error("The robot changed. Select it again.");
	const journal = entries.find(entry => entry.path === RobotEmitterStore.journalFile);
	if (journal) soulActivity(journal.value, data.instanceId);
	const config = await new WorkspaceConfigStore(store.vfs).read();
	const settings = emitterSettings(config);
	const body = data.robot ??= {};
	body.emitters ??= robotEmitterSelection(data, settings);
	// Only portable labels and paths belong here. Connector credentials stay in the workspace.
	const dependencies = { ...data.soulDependencies };
	delete dependencies.defaultSound;
	if (body.emitters.includes("sound") && settings.sound.path) dependencies.defaultSound = settings.sound.path;
	const connectors = [];
	for (const server of config.mcpServers ?? []) {
		for (const tool of server.tools) if (data.tools?.includes(tool.alias)) connectors.push({ alias: tool.alias, server: server.name });
	}
	// Keep the source labels when re-exporting from a workspace that lacks the connector.
	for (const connector of dependencies.connectors ?? []) {
		if (data.tools?.includes(connector.alias) && !connectors.some(tool => tool.alias === connector.alias)) connectors.push(connector);
	}
	if (connectors.length) dependencies.connectors = connectors;
	else delete dependencies.connectors;
	if (Object.keys(dependencies).length) data.soulDependencies = dependencies;
	else delete data.soulDependencies;
	// Make a shared Library or legacy OBJ portable without changing the live robot.
	if (data.robot?.wireframe !== "wireframe.obj") {
		const file = await readRobotWireframeFile(store.vfs, robotWireframePath({ name: agent.name, data }), agent.name);
		if (entries.some(entry => entry.path === "wireframe.obj" || entry.path.startsWith("wireframe.obj/"))) {
			throw new Error("An unassigned wireframe.obj already exists in this robot’s folder. Rename it before extracting.");
		}
		parseWireframeObj(new TextDecoder("utf-8", { fatal: true }).decode(file.bytes));
		entries.push({ path: "wireframe.obj", value: file.bytes });
		(data.robot ??= {}).wireframe = "wireframe.obj";
	} else {
		const obj = entries.find(entry => entry.path === "wireframe.obj");
		if (typeof obj?.value !== "string") throw new Error("The robot needs a readable wireframe.obj.");
		parseWireframeObj(obj.value);
	}
	definition.value = JSON.stringify(data, null, 2);
	return store.vfs.archive.writeFolder(agent.name, entries, agent.name + "/");
}

function soulActivity(raw, owner) {
	const entries = JSON.parse(raw);
	if (!Array.isArray(entries)) throw new Error("Invalid emitter activity journal.");
	const ids = new Set();
	for (const entry of entries) {
		if (!entry || entry.instanceId !== owner || typeof entry.id !== "string" || !entry.id || ids.has(entry.id) ||
			typeof entry.kind !== "string" || !Number.isFinite(new Date(entry.createdAt).getTime()) || typeof entry.createdAt !== "number") {
			throw new Error("Invalid event or owner in emitter activity.");
		}
		ids.add(entry.id);
		if (emitterTools.has(entry.kind)) emitterPayload(entry.kind, entry, {});
		if (entry.kind === "question" && entry.answer !== undefined && !entry.options.includes(entry.answer)) {
			throw new Error("Invalid saved answer in emitter activity.");
		}
	}
	return entries;
}

function soulImportNotes(data, events, config) {
	const selected = robotEmitterSelection(data, emitterSettings(config));
	const notes = robotCapabilityNotes(data, selected, config, events.map(entry => entry.kind));
	if (selected.includes("speech") || data.sensors.includes("microphone")) notes.push("Speech uses this workspace’s Voice Models settings.");
	const paths = new Set(events.filter(entry => entry.kind === "sound" && entry.path).map(entry => entry.path));
	if (data.soulDependencies?.defaultSound) paths.add(data.soulDependencies.defaultSound);
	if (paths.size) notes.push("Workspace sound files: " + [...paths].join(", ") + ". Check the default sound in Emitter settings.");
	const required = new Map((data.soulDependencies?.connectors ?? []).map(tool => [tool.alias, tool.server]));
	for (const server of config.mcpServers ?? []) {
		for (const tool of server.tools) if (data.tools?.includes(tool.alias)) required.set(tool.alias, server.name);
	}
	for (const [alias, server] of required) if (data.tools?.includes(alias)) notes.push("Workspace connector required: " + server + " (" + alias + ").");
	return notes;
}

async function importRobotSoul(store, file, notes = []) {
	const filename = AutomationStorage.definitionFile;
	const archive = await store.vfs.archive.readFolder(file, filename, "definition.json");
	const { name } = archive;
	let { entries } = archive;
	const definition = entries.find(entry => entry.path === filename) ?? entries.find(entry => entry.path === "definition.json");
	if (!definition) throw new Error("This ZIP needs an agent.json from Soul extraction.");
	if (entries.some(entry => entry.path === "definition.json" && entry !== definition)) throw new Error("The ZIP contains two robot definitions.");
	definition.path = filename;
	let data;
	try { data = AutomationStorage.readDefinition(definition.value, { legacyArchive: true }); }
	catch (error) { throw new Error("The ZIP contains an invalid agent.json. " + error.message); }
	const journal = entries.find(entry => entry.path === RobotEmitterStore.journalFile);
	const events = journal ? soulActivity(journal.value, data.instanceId) : [];
	const importedNotes = soulImportNotes(data, events, await new WorkspaceConfigStore(store.vfs).read());

	if (data.robot?.wireframe === "wireframe.obj") {
		const mesh = entries.find(entry => entry.path === "wireframe.obj");
		if (typeof mesh?.value !== "string") throw new Error("The soul is missing a readable wireframe.obj.");
		parseWireframeObj(mesh.value);
	} else {
		await readRobotWireframe(store.vfs, robotWireframePath({ name, data }));
	}
	// The extracted instance may still be running in this workspace.
	data.instanceId = crypto.randomUUID();
	if (journal) journal.value = JSON.stringify(events.map(entry => ({ ...entry, instanceId: data.instanceId, imported: true })));
	data.awake = false;
	data.stopVersion = 0;
	if (!data.mindVersion) {
		data.systemPrompt = AutomationStorage.initialInstructions(data.systemPrompt);
		function preserve(path, numberedName) {
			const matches = name => entries.filter(entry => entry.path === name || entry.path.startsWith(name + "/"));
			const original = matches(path);
			if (!original.length) return;
			let suffix = 1, destination;
			do { destination = numberedName(suffix++); } while (matches(destination).length);
			for (const entry of original) entry.path = destination + entry.path.slice(path.length);
		}
		preserve("Mind", n => "Mind (" + n + ")");
		preserve("Knowledge/knowledge.md", n => "Knowledge/knowledge (" + n + ").md");
		for (const entry of entries) if (entry.path.startsWith("Knowledge/")) entry.path = "Mind/knowledge/" + entry.path.slice("Knowledge/".length);
		for (const entry of AutomationStorage.mindEntries(data)) {
			if (!entries.some(other => other.path === entry.path)) entries.push(entry);
		}
	} else if (data.mindVersion === 1) {
		const changes = AutomationStorage.mindPathChanges(entries.map(entry => entry.path));
		entries = entries.filter(entry => changes.get(entry.path) !== null);
		for (const entry of entries) {
			entry.path = changes.get(entry.path) ?? entry.path;
			if (entry.path === "Mind/instructions.md" && typeof entry.value === "string") {
				entry.value = AutomationStorage.updateMindInstructions(entry.value);
			}
		}
	}
	for (const [field, file] of Object.entries(AutomationStorage.mindFiles)) {
		const path = "Mind/" + file;
		const entry = entries.find(item => item.path === path || item.path === path + "/");
		if ((!entry && field === "systemPrompt") || (entry && (entry.path !== path || typeof entry.value !== "string"))) {
			throw new Error("The soul needs a readable " + path + ".");
		}
	}
	definition.value = AutomationStorage.manifest(data);
	for (const path of ["Log/", "History/", "Mind/workspace/", "Mind/knowledge/"]) {
		if (!entries.some(entry => entry.path === path)) entries.push({ path, value: "" });
	}
	const folder = await store.vfs.addFolderTree(name, entries, { parent: "/Agents/" });
	store.changed({ type: "robot-created", id: data.instanceId });
	notes.push(...importedNotes);
	return store.vfs.baseName(folder);
}

function bindSoulExtraction(button, store, getAgent, notice) {
	button.addEventListener("click", async () => {
		const agent = getAgent();
		button.disabled = true;
		try {
			const { name, blob } = await extractRobotSoul(store, agent);
			downloadVfsBlob(blob, name);
			notice("Extracted " + name + ".");
		} catch (error) { notice(error.message || String(error)); }
		finally { button.disabled = false; }
	});
}
