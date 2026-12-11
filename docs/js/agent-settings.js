"use strict";

const defaultConversationTools = ["get_datetime", "calculator", "webfetch", "read_attachments",
	"search_skills", "search_manual", "search_notebook", "search_archive"];
const defaultReviewTools = [...defaultConversationTools, "read_file", "list_files", "file_exists", "search_files",
	"browser_tabs", "browser_read"];

const agentProfileDefaults = [
	{ id: "builder", name: "builder", description: "Build and change the current web application.",
		instructions: "You are a web application developer. Inspect the project, make focused changes, and explain how " +
			"to check them. Use edit_file to edit existing files. Never claim that an unperformed check passed.",
		tools: [...defaultReviewTools, "edit_file", "write_file", "rename_file", "delete_file", "copy_file", "mkdir",
			"run_bash", "run_python", "run_javascript", "browser_click", "browser_fill", "read_range", "propose_cells"] },
	{ id: "planner", name: "planner", description: "Read project files to plan changes and review code.",
		instructions: "Inspect the project with read-only tools. For plans, give ordered steps and acceptance criteria. " +
			"For reviews, cite relevant paths, explain each issue's impact, and suggest verification steps. " +
			"Distinguish evidence from inference and proposed changes from completed work.",
		tools: defaultReviewTools },
	{ id: "chat", name: "chat", description: WorkspaceConfigStore.defaultChatProfile.useCase,
		instructions: WorkspaceConfigStore.defaultChatProfile.systemPrompt,
		tools: defaultConversationTools }
];

function normalizeAgentProfileId(id) {
	return id === "reviewer" || id === "browser" ? "planner" : id;
}

const chatToolScopes = {
	basic: ["get_datetime", "calculator", "webfetch", "ask_experts"],
	terminal: ["run_bash"],
	file: ["read_file", "edit_file", "write_file"],
	table: ["read_range", "propose_cells"]
};

function toolInScope(tool, scope) {
	if (scope === "conversation") return chatToolScopes.basic.includes(tool) || tool === "read_attachments" || WorkstationToolRegistry.isLibrarySearch(tool);
	if (scope === "coding") return WorkstationToolRegistry.isCodingTool(tool);
	if (scope) return chatToolScopes[scope].includes(tool);
	return WorkstationToolRegistry.isCodingTool(tool) || chatToolScopes.table.includes(tool);
}

// These were the choices offered by the original three-column Tools page.
function legacyProfileTool(id, tool) {
	if (id === "chat") return toolInScope(tool, "conversation");
	if (id === "planner") return WorkstationToolRegistry.isCodingTool(tool, { readOnly: true });
	return toolInScope(tool);
}

function robotMindTools() {
	return resolveAgentProfile("builder").tools.filter(WorkstationToolRegistry.isProjectTool);
}

function agentEnabledTools(profile, scope) {
	return new Set(scope ? profile.tools.filter(name => toolInScope(name, scope)) : profile.tools);
}

function profileToolNames(names) {
	const current = names.map(name => WorkstationToolRegistry.normalizeName(name));
	return [...new Set(current.filter(name => !WorkstationToolRegistry.sensorLabel(name)))];
}

function resolveAgentProfile(id = "builder", overrides = {}, legacyFlags = {}, connectors = []) {
	const base = agentProfileDefaults.find(profile => profile.id === id);
	if (!base) throw new Error("Unknown agent profile.");
	const saved = overrides[id] ?? {};
	const instructions = saved.systemPrompt ?? saved.instructions ?? base.instructions;
	const description = saved.useCase ?? saved.description ?? base.description;
	if (typeof instructions !== "string" || typeof description !== "string") throw new Error("Invalid profile text.");
	let tools = saved.tools;
	if (tools === undefined) {
		const capabilities = saved.capabilities;
		if (capabilities !== undefined && !Array.isArray(capabilities)) throw new Error("Invalid agent capabilities.");
		const initial = new Set(base.tools);
		tools = WorkstationToolRegistry.configurableTools().map(tool => tool.function.name).filter(name =>
			legacyFlags[name] ?? (initial.has(name) && (!capabilities || chatToolScopes.table.includes(name) ||
				WorkstationToolRegistry.defaultToolEnabled(name, { capabilities }))));
		tools.push(...connectors.filter(tool => tool.profiles?.includes(id)).map(tool => tool.alias));
	}
	if (!Array.isArray(tools) || tools.some(name => typeof name !== "string")) throw new Error("Invalid profile tools.");
	if (saved.sensors !== undefined && !Array.isArray(saved.sensors)) throw new Error("Profile sensors must be a list.");
	return { id, name: base.name, description, instructions: saved.systemPrompt ?? instructions
		.replace(/\b(?:vfs_)?apply_diff\b/g, "edit_file").replace(/\bread_attachment\b/g, "read_attachments").replace(/\brun_linux\b/g, "run_bash"),
		...(saved.sensors !== undefined && { sensors: structuredClone(saved.sensors) }),
		tools: profileToolNames(tools) };
}

function agentProfiles(config) {
	const agents = agentConfiguration(config);
	const saved = agents.profiles ?? {};
	if (!saved || typeof saved !== "object" || Array.isArray(saved)) throw new Error("Invalid agent profiles.");
	const flags = readToolAvailability(agents.toolAvailability, agents.toolAvailabilityVersion);
	const connectors = (config.mcpServers ?? []).flatMap(server => server.tools);
	return Object.fromEntries(agentProfileDefaults.map(({ id }) => [id, resolveAgentProfile(id, saved, flags[id], connectors)]));
}

// All three legacy columns and connector grants move together under the configuration store's lock.
function storeAgentProfiles(config, profiles) {
	const agents = config.agents ??= {};
	const records = agents.profiles ??= {};
	for (const { id, description, instructions, tools, sensors } of Object.values(profiles)) {
		const record = records[id] ??= {};
		Object.assign(record, { useCase: description, systemPrompt: instructions, tools });
		if (sensors !== undefined) record.sensors = sensors;
		for (const legacy of ["description", "instructions", "capabilities"]) delete record[legacy];
	}
	delete agents.toolAvailability;
	delete agents.toolAvailabilityVersion;
	for (const server of config.mcpServers ?? []) for (const tool of server.tools) delete tool.profiles;
}

async function readAgentProfiles(store) {
	store ??= new WorkspaceConfigStore(await window.vfsReady);
	return agentProfiles(await store.read());
}

// A custom profile owns an explicit tool list in configuration. Older prompt-only definitions
// start with no tools. The prefix preserves existing selections.
function customAgentProfile(definition) {
	const profile = { id: "user:" + definition.name, name: definition.name, kind: definition.kind,
		description: definition.useCase, instructions: definition.systemPrompt,
		...(definition.sensors !== undefined && { sensors: structuredClone(definition.sensors) }),
		tools: profileToolNames(definition.tools ?? []) };
	if (definition.kind === "automation") {
		const name = definition.name.slice(AgentDefinition.automationFolder.length);
		return { ...profile, id: "automation:" + name, name,
			mission: definition.mission, knowledge: definition.knowledge };
	}
	return profile;
}

async function listCustomAgentNames(vfs, config) {
	const library = await AgentDefinitions.open(new WorkspaceConfigStore(vfs), config);
	return [...library.names()].filter(name =>
		!AgentDefinition.isAutomation(name) && !library.isSystem(name)).sort();
}

const DEFAULT_AGENT_MAX_TOOL_CALLS = 100;

function agentConfiguration(config) {
	const agents = config.agents;
	if (agents === undefined) return {};
	if (!agents || typeof agents !== "object" || Array.isArray(agents)) {
		throw new Error("The agents configuration must be a JSON object.");
	}
	return agents;
}

function agentSettings(config) {
	const agents = agentConfiguration(config);
	return {
		maxToolCalls: agents.maxToolCalls === undefined ? DEFAULT_AGENT_MAX_TOOL_CALLS
			: validateAgentMaxToolCalls(agents.maxToolCalls),
		toolDescriptions: agentToolDescriptions(config)
	};
}

function normalizeToolAvailability(availability = {}) {
	if (!availability || typeof availability !== "object" || Array.isArray(availability)) {
		throw new Error("Tool availability must contain a list of tools for each profile.");
	}
	return Object.fromEntries(Object.entries(availability).map(([profile, flags]) => {
		if (!flags || typeof flags !== "object" || Array.isArray(flags) ||
			Object.values(flags).some(flag => typeof flag !== "boolean")) {
			throw new Error("Tool availability must contain checkbox values.");
		}
		// A current name takes precedence over an older alias in saved settings.
		return [profile, Object.fromEntries(Object.entries(flags).map(([tool, flag]) => {
			const name = WorkstationToolRegistry.normalizeName(tool);
			return [name, Object.hasOwn(flags, name) ? flags[name] : flag];
		}))];
	}));
}

function readToolAvailability(availability, version) {
	const saved = normalizeToolAvailability(availability);
	const flags = (source, permits) => Object.fromEntries(
		Object.entries(saved[source] ?? {}).filter(([name]) => permits(name)));
	const supported = (id, scope) => name => legacyProfileTool(id, name) && toolInScope(name, scope);
	const currentFlags = id => flags(id, version === 2 ? name => toolInScope(name) : supported(id));
	const current = {
		builder: {
			...flags("terminal-chat", supported("builder", "terminal")),
			...flags("file-chat", supported("builder", "file")),
			...flags("table-chat", supported("builder", "table")),
			...currentFlags("builder")
		},
		planner: { ...flags("reviewer", supported("planner")), ...currentFlags("planner") },
		// Older Basic Chat exports and workspace settings used Planner's conversational flags.
		chat: Object.hasOwn(saved, "chat") ? currentFlags("chat")
			: { ...flags("conversation", supported("chat", "basic")), ...flags("planner", supported("chat", "basic")) }
	};
	return Object.fromEntries(Object.entries(current).filter(([id, values]) =>
		Object.keys(values).length || (id === "chat" && Object.hasOwn(saved, "chat"))));
}

function agentToolDescriptions(config) {
	const descriptions = agentConfiguration(config).toolDescriptions;
	if (descriptions === undefined) return {};
	if (!descriptions || typeof descriptions !== "object" || Array.isArray(descriptions) ||
		Object.values(descriptions).some(description => typeof description !== "string")) {
		throw new Error("Tool descriptions must be a JSON object containing text values.");
	}
	return WorkstationToolRegistry.normalizeDescriptions(descriptions);
}

async function readAgentSettings(store) {
	store ??= new WorkspaceConfigStore(await window.vfsReady);
	return agentSettings(await store.read());
}

async function readAgentToolDescriptions() {
	return (await readAgentSettings()).toolDescriptions;
}

// App exports carry the Builder choices from the time they were created.
async function seedChatToolSettings(store, profileId) {
	if (typeof chatToolDefaults === "undefined" || (await store.read()).agents !== undefined) return;
	const seed = chatToolDefaults.profile;
	const flags = readToolAvailability(seed ? {} : chatToolDefaults, 2)[profileId];
	if (!seed && !flags) return;
	await store.update(config => {
		if (config.agents !== undefined) return;
		const profile = resolveAgentProfile(profileId, seed ? { [profileId]: seed } : {}, flags);
		return { ...config, agents: { profiles: { [profileId]: {
			useCase: profile.description, systemPrompt: profile.instructions, tools: profile.tools
		} } } };
	});
}

// Save edited settings together, checking loaded values while retaining unrelated configuration sections.
async function writeAgentSettings(changes, expected = {}, store) {
	const defaults = new Map(WorkstationToolRegistry.configurableTools()
		.map(tool => [tool.function.name, tool.function.description]));
	const edits = Object.entries(WorkstationToolRegistry.normalizeDescriptions(changes.toolDescriptions));
	const loaded = WorkstationToolRegistry.normalizeDescriptions(expected.toolDescriptions);
	const availability = Object.entries(normalizeToolAvailability(changes.toolAvailability));
	const limitChanged = Object.hasOwn(changes, 'maxToolCalls');
	if (limitChanged) validateAgentMaxToolCalls(changes.maxToolCalls);
	for (const [name, description] of edits) {
		if (!defaults.has(name) || typeof description !== "string") throw new Error("Invalid tool description.");
	}
	const profileEdit = changes.profile;
	if (!profileEdit && !edits.length && !limitChanged && !availability.length) return readAgentSettings(store);
	store ??= new WorkspaceConfigStore(await window.vfsReady);
	const saved = await store.update(config => {
		const settings = agentSettings(config);
		const descriptions = settings.toolDescriptions;
		if (limitChanged && Object.hasOwn(expected, 'maxToolCalls') &&
			settings.maxToolCalls !== expected.maxToolCalls && settings.maxToolCalls !== changes.maxToolCalls) {
			throw new Error('Maximum tool calls changed in another page. Reload this page to review the latest limit.');
		}
		for (const [name, description] of edits) {
			const current = descriptions[name] ?? defaults.get(name);
			if (Object.hasOwn(loaded, name) && current !== loaded[name] && current !== description) {
				throw new Error(`${name} changed in another page. Reload this page to review the latest description.`);
			}
			if (description === defaults.get(name)) delete descriptions[name];
			else descriptions[name] = description;
		}
		if (availability.length || profileEdit) {
			const profiles = agentProfiles(config);
			const connectors = new Set((config.mcpServers ?? []).flatMap(server => server.tools.map(tool => tool.alias)));
			for (const [id, flags] of availability) {
				if (!Object.hasOwn(profiles, id)) throw new Error("Unknown tool profile.");
				const selected = new Set(profiles[id].tools);
				const baseline = expected.toolAvailability?.[id] ?? {};
				for (const [name, enabled] of Object.entries(flags)) {
					if (!defaults.has(name) && !connectors.has(name)) throw new Error("Unknown profile tool: " + name);
					const current = selected.has(name);
					if (Object.hasOwn(baseline, name) && current !== baseline[name] && current !== enabled) {
						throw new Error(name + " changed in another page. Reload the profile before saving.");
					}
					if (enabled) selected.add(name);
					else selected.delete(name);
				}
				profiles[id].tools = [...selected];
			}
			if (profileEdit) {
				const current = profiles[profileEdit.id];
				if (!Object.hasOwn(profiles, profileEdit.id)) throw new Error("Unknown agent profile.");
				if (Object.hasOwn(profileEdit, "sensors")) {
					if (!Array.isArray(profileEdit.sensors)) throw new Error("Profile sensors must be a list.");
					const saved = JSON.stringify(current.sensors ?? []);
					if (saved !== JSON.stringify(expected.profile.sensors ?? []) && saved !== JSON.stringify(profileEdit.sensors)) {
						throw new Error("Sensor assignments changed in another page. Reload before saving.");
					}
					current.sensors = profileEdit.sensors;
				}
				for (const key of ["description", "instructions"]) {
					if (!Object.hasOwn(profileEdit, key)) continue;
					if (typeof profileEdit[key] !== "string") throw new Error("Enter a purpose and instructions.");
					if (current[key] !== expected.profile[key] && current[key] !== profileEdit[key]) {
						throw new Error("This profile changed in another page. Reload before saving.");
					}
					current[key] = profileEdit[key];
				}
			}
			storeAgentProfiles(config, profiles);
		}
		const agents = { ...config.agents, toolDescriptions: descriptions };
		if (limitChanged) agents.maxToolCalls = changes.maxToolCalls;
		return { ...config, agents };
	});
	return agentSettings(saved);
}

async function writeAgentToolDescriptions(changes, expected = {}) {
	return (await writeAgentSettings({ toolDescriptions: changes }, { toolDescriptions: expected })).toolDescriptions;
}
