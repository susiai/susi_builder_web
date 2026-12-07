"use strict";

const agentProfileDefaults = [
	{ id: "builder", name: "Builder", description: "Build and change the current web application.",
		instructions: "You are a web application developer. Inspect the project, make focused changes, and explain how " +
			"to check them. Use edit_file to edit existing files. Never claim that an unperformed check passed.",
		capabilities: ["files.write", "browser.read", "browser.interact"] },
	{ id: "planner", name: "Planner", description: "Read project files to plan changes and review code.",
		instructions: "Inspect the project with read-only tools. For plans, give ordered steps and acceptance criteria. " +
			"For reviews, cite relevant paths, explain each issue's impact, and suggest verification steps. " +
			"Distinguish evidence from inference and proposed changes from completed work.",
		capabilities: ["browser.read"] },
	{ id: "chat", name: "Chat", description: "Ask questions without granting access to project files.",
		instructions: "Answer the user’s questions directly. Use any provided attachments as source material.",
		capabilities: [] }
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

function agentToolSupported(profile, tool, scope) {
	if (scope && scope !== "coding" && !chatToolScopes[scope].includes(tool)) return false;
	if (profile.id === "chat") {
		return chatToolScopes.basic.includes(tool) || tool === "read_attachments" || WorkstationToolRegistry.isLibrarySearch(tool);
	}
	const tableTool = chatToolScopes.table.includes(tool);
	if (tableTool) return profile.id === "builder" && scope !== "coding";
	return WorkstationToolRegistry.isCodingTool(tool, { readOnly: profile.id === "planner" });
}

function agentToolEnabled(profile, tool, settings = {}, scope) {
	if (!agentToolSupported(profile, tool, scope)) return false;
	return settings.toolAvailability?.[profile.id]?.[tool] ?? (chatToolScopes.table.includes(tool) ||
		WorkstationToolRegistry.defaultToolEnabled(tool, profile));
}

function agentEnabledTools(profile, settings, scope) {
	return new Set(WorkstationToolRegistry.configurableTools().map(tool => tool.function.name)
		.filter(name => agentToolEnabled(profile, name, settings, scope)));
}

function resolveAgentProfile(id = "builder", overrides = {}) {
	const base = agentProfileDefaults.find(profile => profile.id === id);
	if (!base) throw new Error("Unknown agent profile.");
	const saved = overrides[id] || {};
	const capabilities = saved.capabilities ?? base.capabilities;
	if (!Array.isArray(capabilities) || capabilities.some(value =>
		!["files.write", "browser.read", "browser.interact", "mcp.tools"].includes(value))) throw new Error("Invalid agent capabilities.");
	if (saved.instructions !== undefined && typeof saved.instructions !== "string") throw new Error("Invalid instructions.");
	const instructions = (saved.instructions ?? base.instructions)
		.replace(/\b(?:vfs_)?apply_diff\b/g, "edit_file")
		.replace(/\bread_attachment\b/g, "read_attachments")
		.replace(/\brun_linux\b/g, "run_bash");
	// Older profile records included mcp.tools. Connector cards now own those grants.
	return { ...base, instructions, capabilities: capabilities.filter(capability =>
		capability !== "mcp.tools" && (id === "builder" || (id === "planner" && capability === "browser.read"))) };
}

function agentProfiles(config) {
	const saved = agentConfiguration(config).profiles ?? {};
	if (!saved || typeof saved !== "object" || Array.isArray(saved)) throw new Error("Invalid agent profiles.");
	return Object.fromEntries(agentProfileDefaults.map(profile => [profile.id, resolveAgentProfile(profile.id, saved)]));
}

async function readAgentProfiles(store) {
	store ??= new WorkspaceConfigStore(await window.vfsReady);
	return agentProfiles(await store.read());
}

async function writeAgentProfile(id, changes, expected) {
	resolveAgentProfile(id, { [id]: changes });
	const store = new WorkspaceConfigStore(await window.vfsReady);
	const saved = await store.update(config => {
		const agents = agentConfiguration(config);
		const current = resolveAgentProfile(id, agents.profiles);
		if (JSON.stringify(current) !== JSON.stringify(expected)) {
			throw new Error("This profile changed in another page. Reload Agents before saving.");
		}
		config.agents = { ...agents, profiles: { ...agents.profiles, [id]: changes } };
		return config;
	});
	return agentProfiles(saved)[id];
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
		toolDescriptions: agentToolDescriptions(config),
		toolAvailability: readToolAvailability(agents.toolAvailability)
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

function readToolAvailability(availability) {
	const saved = normalizeToolAvailability(availability);
	const flags = (source, permits) => Object.fromEntries(
		Object.entries(saved[source] ?? {}).filter(([name]) => permits(name)));
	const supported = (profile, scope) => name => agentToolSupported({ id: profile }, name, scope);
	const current = {
		builder: {
			...flags("terminal-chat", supported("builder", "terminal")),
			...flags("file-chat", supported("builder", "file")),
			...flags("table-chat", supported("builder", "table")),
			...flags("builder", supported("builder"))
		},
		planner: { ...flags("reviewer", supported("planner")), ...flags("planner", supported("planner")) },
		// Older Basic Chat exports and workspace settings used Planner's conversational flags.
		chat: Object.hasOwn(saved, "chat") ? flags("chat", supported("chat"))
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
	const flags = typeof chatToolDefaults === "undefined" ? undefined : readToolAvailability(chatToolDefaults)[profileId];
	if (!flags || !Object.keys(flags).length || (await store.read()).agents !== undefined) return;
	await store.update(config => config.agents === undefined
		? { ...config, agents: { toolAvailability: { [profileId]: flags } } }
		: undefined);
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
	if (!edits.length && !limitChanged && !availability.length) return readAgentSettings(store);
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
		// Record Chat's independent choices even when all of its tools use defaults.
		const toolAvailability = { chat: {}, ...settings.toolAvailability };
		const profiles = availability.length ? agentProfiles(config) : undefined;
		for (const [id, flags] of availability) {
			const profile = Object.hasOwn(profiles, id) ? profiles[id] : undefined;
			if (!profile) throw new Error("Unknown tool profile.");
			const saved = { ...toolAvailability[id] };
			const baseline = expected.toolAvailability?.[id];
			for (const [name, enabled] of Object.entries(flags)) {
				if (!agentToolSupported(profile, name)) throw new Error(`${name} is unavailable in ${profile.name}.`);
				if (name === "ask_experts" && enabled && !llmClient.hasExpertPanel(config)) {
					throw new Error(llmClient.expertPanelRequirement);
				}
				const current = agentToolEnabled(profile, name, settings);
				if (baseline && Object.hasOwn(baseline, name) && current !== baseline[name] && current !== enabled) {
					throw new Error(`${name} changed in another page. Reload Tools before saving.`);
				}
				if (enabled === agentToolEnabled(profile, name)) delete saved[name];
				else saved[name] = enabled;
			}
			if (id === "chat" || Object.keys(saved).length) toolAvailability[id] = saved;
			else delete toolAvailability[id];
		}
		const agents = { ...config.agents, toolDescriptions: descriptions };
		if (availability.length) agents.toolAvailability = toolAvailability;
		if (limitChanged) agents.maxToolCalls = changes.maxToolCalls;
		return { ...config, agents };
	});
	return agentSettings(saved);
}

async function writeAgentToolDescriptions(changes, expected = {}) {
	return (await writeAgentSettings({ toolDescriptions: changes }, { toolDescriptions: expected })).toolDescriptions;
}
