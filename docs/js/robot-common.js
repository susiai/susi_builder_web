"use strict";

const robotSensors = new Map([...SensorCatalog.definitions].map(([tag, def]) => [tag, [def.title, def.icon, def.help]]));
const robotDefaultWireframe = "/Library/Wireframe/headroom.obj";
const robotExtraTools = ["get_datetime", "calculator", "search_skills", "search_manual", "search_notebook", "search_archive", "webfetch"];

// Keep the address bookmarkable without remounting an editor or interrupting a reply.
function setRobotPageSelection(params) {
	const url = new URL(location.href);
	for (const [key, value] of Object.entries(params)) {
		if (value == null) url.searchParams.delete(key);
		else url.searchParams.set(key, value);
	}
	if (url.href === location.href) return;
	try { history.replaceState(history.state, "", url); }
	catch (error) {
		if (error.name !== "SecurityError" || location.protocol !== "file:") throw error;
		location.replace(url.href);
	}
}

function robotToolChoices(config) {
	const choices = new Map(robotExtraTools.map(key => [key, key.replaceAll("_", " ")]));
	for (const server of config.mcpServers ?? []) {
		for (const tool of server.tools) choices.set(tool.alias, server.name + " · " + tool.name);
	}
	return choices;
}

function robotUrl(name) {
	return "robot.html?name=" + encodeURIComponent(name);
}

function robotElement(tag, text = "", className) {
	const node = document.createElement(tag);
	if (text) node.textContent = text;
	if (className) node.className = className;
	return node;
}

function robotIcon(name) {
	const img = robotElement("img", "", "robot-symbol");
	if (/^[\w-]+\.svg$/.test(name)) img.src = "icons/" + name;
	img.alt = "";
	return img;
}

function robotArchetypes(library) {
	return Object.entries(library.records(library.config))
		.filter(([source, record]) => AgentDefinition.isAutomation(source) && !library.isSystem(source))
		.map(([source, record]) => {
			const definition = new AgentDefinition(source, record);
			const id = AgentDefinition.localName(source);
			const body = definition.startingRobotBody(library.config);
			return { ...definition, source, id, name: body.displayName,
				symbol: definition.robot?.symbol || "device-computer.svg",
				wireframe: definition.robot?.wireframe || robotDefaultWireframe,
				emitters: body.emitters };
		});
}

async function populateRobotWireframes(vfs, select, starterPaths = []) {
	for (const [root, title] of [["/Library/Wireframe/", "Library presets"], ["/Wireframes/", "Saved copies"]]) {
		const group = robotElement("optgroup");
		group.label = title;
		const names = new Set(await vfs.ls(root));
		for (const path of starterPaths) {
			if (path.startsWith(root)) names.add(path.slice(root.length));
		}
		for (const name of [...names].filter(name => /\.obj$/i.test(name)).sort((a, b) => a.localeCompare(b))) {
			group.append(new Option(name.replace(/\.obj$/i, "").replaceAll("_", " "), root + name));
		}
		if (group.children.length) select.append(group);
	}
}

function selectRobotWireframe(select, path) {
	if (![...select.options].some(option => option.value === path)) {
		select.add(new Option(path + " (unavailable)", path));
	}
	select.value = path;
}

function robotWireframePath(agent) {
	const path = agent.data.robot?.wireframe ?? robotDefaultWireframe;
	return path === "wireframe.obj" ? "/Agents/" + agent.name + "/" + path : path;
}

async function readRobotWireframeFile(vfs, path, robotName) {
	const owned = robotName && !/[/\\]/.test(robotName) && path === "/Agents/" + robotName + "/wireframe.obj";
	if ((!owned && !/^\/(?:Library\/Wireframe|Wireframes)\/(?:[^/\\]+\/)*[^/\\]+\.obj$/i.test(path)) ||
		path.split("/").some(part => part === "." || part === "..")) {
		throw new Error("This robot needs a valid OBJ wireframe.");
	}
	return vfs.fileSystem.readFile(path);
}

async function readRobotWireframe(vfs, path, robotName) {
	const file = await readRobotWireframeFile(vfs, path, robotName);
	return decodeWireframeFile(file).mesh;
}

async function changeRobotWireframe(store, agent, path) {
	const file = await readRobotWireframeFile(store.vfs, path);
	decodeWireframeFile(file);
	const files = [{ action: "update", path, expectedFile: file, update: value => value }];
	let savedCopy;
	if (agent.data.robot?.wireframe === "wireframe.obj") {
		const owned = robotWireframePath(agent);
		let previous;
		try { previous = await store.fs.readFile(owned); }
		catch (error) { if (error.code !== "ENOENT") throw error; }
		if (previous) {
			// Keep edited and imported models selectable when switching back to a preset.
			const names = new Set(await store.vfs.ls("/Wireframes/"));
			let name = agent.name + ".obj";
			for (let n = 2; names.has(name); n++) name = agent.name + " (" + n + ").obj";
			savedCopy = "/Wireframes/" + name;
			files.push({ action: "update", path: owned, expectedFile: previous, update: value => value },
				{ action: "create", path: savedCopy, value: previous.bytes }, { action: "remove", path: owned });
		}
	}
	await store.fs.updateWithFiles(store.definitionPath(agent.name), source => {
		const data = AutomationStorage.readDefinition(source);
		if (data.instanceId !== agent.data.instanceId || data.robot?.wireframe !== agent.data.robot?.wireframe ||
			data.robot?.wireframeRevision !== agent.data.robot?.wireframeRevision) {
			throw new Error("The robot’s wireframe changed. Review the current selection and try again.");
		}
		data.robot ??= {};
		data.robot.wireframe = path;
		data.robot.wireframeRevision = (data.robot.wireframeRevision ?? 0) + 1;
		return JSON.stringify(data, null, 2);
	}, files);
	store.changed({ type: "robot-wireframe", id: agent.data.instanceId });
	return { data: await store.definition(agent), savedCopy };
}

function robotCapabilityNotes(data, selected, config, eventKinds = []) {
	const notes = [];
	for (const tag of data.sensors) if (!robotSensors.has(tag)) notes.push("Unrecognized sensor: " + tag + ".");
	for (const descriptor of data.legacySensorDescriptors ?? []) {
		if (typeof descriptor?.tag !== "string") notes.push("Preserved sensor descriptor: " + JSON.stringify(descriptor) + ".");
	}
	for (const kind of new Set([...selected, ...eventKinds])) {
		if (!emitterTools.has(kind)) notes.push("Unrecognized emitter: " + kind + ".");
	}
	const tools = robotToolChoices(config);
	for (const tool of data.tools ?? []) {
		if (!tools.has(tool) && !WorkstationToolRegistry.isProjectTool(tool)) notes.push("Check availability of tool " + tool + " in this workspace.");
	}
	return notes;
}
