"use strict";

const assert = require("node:assert/strict");
const { webcrypto } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");

function fixture(initial = {}) {
	const context = vm.createContext({ structuredClone, crypto: webcrypto });
	for (const name of ["llm-client.js", "tool-registry.js", "workstation-tools.js", "agent-runtime.js", "agent-settings.js", "workstation-state.js"]) {
		const file = path.join(__dirname, "../docs/js", name);
		vm.runInContext(fs.readFileSync(file, "utf8"), context, { filename: file });
	}
	let config = structuredClone(initial);
	const store = {
		read: async () => structuredClone(config),
		async update(transform) {
			config = transform(structuredClone(config)) ?? config;
			return structuredClone(config);
		}
	};
	return { ...context, store };
}

test("three profiles enforce conversation, read-only and editing scopes", async () => {
	const { agentSettings, agentEnabledTools, agentProfiles, WorkstationToolRegistry: Registry } = fixture();
	const settings = agentSettings({ agents: { toolAvailability: {
		builder: { run_bash: false, write_file: false, propose_cells: false },
		planner: { write_file: true, run_bash: true, run_python: true, browser_click: true, browser_fill: true },
		chat: { read_file: true, webfetch: false, get_datetime: false }
	} } });
	const profiles = agentProfiles({ agents: { profiles: {
		planner: { capabilities: ["files.write", "mcp.tools", "browser.read", "browser.interact"] },
		chat: { capabilities: ["files.write", "mcp.tools", "browser.read"] }
	} } });
	assert.deepEqual(Object.keys(profiles), ["builder", "planner", "chat"]);
	const { builder, planner, chat } = profiles;
	assert.deepEqual([...planner.capabilities], ["browser.read"]);
	assert.deepEqual([...chat.capabilities], []);
	const builderTools = agentEnabledTools(builder, settings, "coding");
	const plannerTools = agentEnabledTools(planner, settings, "coding");
	assert.ok(!builderTools.has("run_bash"));
	assert.ok(!builderTools.has("read_range"));
	assert.ok(plannerTools.has("read_file") && plannerTools.has("search_files") && plannerTools.has("browser_read"));
	for (const name of ["run_bash", "run_python", "edit_file", "write_file", "browser_click", "browser_fill", "propose_cells"]) {
		assert.ok(!plannerTools.has(name), name);
	}
	assert.deepEqual([...agentEnabledTools(chat, settings, "coding")], ["calculator", "read_attachments",
		"search_skills", "search_manual", "search_notebook", "search_archive"]);
	assert.deepEqual([...agentEnabledTools(chat, settings, "basic")], ["calculator"]);
	assert.deepEqual([...agentEnabledTools(builder, settings, "terminal")], []);
	assert.deepEqual([...agentEnabledTools(builder, settings, "file")], ["read_file", "edit_file"]);
	assert.deepEqual([...agentEnabledTools(builder, settings, "table")], ["read_range"]);
	assert.deepEqual([...agentEnabledTools(planner, settings, "table")], []);
	assert.deepEqual([...agentEnabledTools(chat, agentSettings({}), "basic")], ["get_datetime", "calculator", "webfetch"]);
	const tools = new Registry({ profile: builder, enabledTools: builderTools, runBash() {
		throw new Error("Disabled Bash handler was called");
	} });
	assert.equal(await tools.runTool({ function: { name: "run_bash", arguments: '{"command":"pwd"}' } }), "Unsupported tool: run_bash");
	const withoutRuntime = new Registry({ profile: builder, enabledTools: new Set(["run_bash", "browser_read"]) });
	assert.equal(withoutRuntime.listTools().length, 0);
});

test("Library search settings apply to both conversation pages and persist independently by profile", async () => {
	const { store, agentEnabledTools, agentProfiles, readAgentSettings, writeAgentSettings } = fixture();
	const profiles = agentProfiles({});
	const searches = ["search_skills", "search_manual", "search_notebook", "search_archive"];
	const off = Object.fromEntries(searches.map(name => [name, false]));
	const on = Object.fromEntries(searches.map(name => [name, true]));
	for (const id of ["chat", "planner", "builder"]) {
		await writeAgentSettings({ toolAvailability: { [id]: off } }, {}, store);
		const saved = await readAgentSettings(store);
		for (const profile of Object.values(profiles)) {
			const tools = agentEnabledTools(profile, saved, "coding");
			for (const name of searches) assert.equal(tools.has(name), profile.id !== id);
		}
		const chatTools = agentEnabledTools(profiles.chat, saved);
		for (const name of searches) assert.equal(chatTools.has(name), id !== "chat");
		await writeAgentSettings({ toolAvailability: { [id]: on } }, {}, store);
		const restored = agentEnabledTools(profiles[id], await readAgentSettings(store), "coding");
		for (const name of searches) assert.ok(restored.has(name));
	}
});

test("Builder and Planner have the default shared browser tools for their profile", async () => {
	const { store, agentEnabledTools, agentProfiles, readAgentSettings, writeAgentSettings, WorkstationToolRegistry: Registry } = fixture();
	const browserTools = registry => Array.from(registry.listTools(), tool => tool.function.name)
		.filter(name => name.startsWith("browser_"));
	const defaults = await readAgentSettings(store);
	const expected = {
		builder: ["browser_tabs", "browser_read", "browser_click", "browser_fill"],
		planner: ["browser_tabs", "browser_read"],
		chat: []
	};
	for (const profile of Object.values(agentProfiles({}))) {
		const enabledTools = agentEnabledTools(profile, defaults, "coding");
		assert.deepEqual(browserTools(new Registry({ profile, enabledTools, browser: {} })), expected[profile.id]);
		assert.deepEqual(browserTools(new Registry({ profile, enabledTools })), []);
	}
	const saved = await writeAgentSettings({ toolAvailability: { builder: { browser_fill: false } } }, {}, store);
	assert.ok(!agentEnabledTools(agentProfiles({}).builder, saved, "coding").has("browser_fill"));
});

test("saving availability changes only affected cells and detects a stale setting", async () => {
	const { store, writeAgentSettings, readAgentSettings } = fixture({ pages: { editor: true }, agents: {
		toolDescriptions: { calculator: "Custom calculation" }, maxToolCalls: 12,
		toolAvailability: { chat: { calculator: false }, planner: { calculator: false } }
	} });
	const expected = { toolAvailability: { chat: { calculator: false }, builder: { write_file: true } } };
	await writeAgentSettings({ toolAvailability: { chat: { calculator: true } } }, expected, store);
	await writeAgentSettings({ toolAvailability: { builder: { write_file: false } } }, expected, store);
	const actual = await readAgentSettings(store);
	assert.equal(actual.toolAvailability.planner.calculator, false);
	assert.deepEqual(structuredClone(actual.toolAvailability.chat), {});
	assert.equal(actual.toolAvailability.builder.write_file, false);
	assert.equal(actual.toolDescriptions.calculator, "Custom calculation");
	assert.equal(actual.maxToolCalls, 12);
	assert.equal((await store.read()).pages.editor, true);
	await assert.rejects(writeAgentSettings({ toolAvailability: { chat: { calculator: false } } }, expected, store), /changed in another page/);
	await assert.rejects(writeAgentSettings({ toolAvailability: { planner: { write_file: true } } }, {}, store), /unavailable/);
	await assert.rejects(writeAgentSettings({ toolAvailability: { chat: { read_file: true } } }, {}, store), /unavailable/);
	await assert.rejects(writeAgentSettings({ toolAvailability: { browser: { browser_click: true } } }, {}, store), /Unknown tool profile/);
});

test("legacy flags fill gaps in the retained profiles and persist under their new keys", async () => {
	const { store, writeAgentSettings, readAgentSettings } = fixture({ agents: {
		toolDescriptions: { ask_experts: "Use ask_experts for independent reviews." },
		toolAvailability: {
			builder: { run_linux: true, ask_experts: true },
			planner: { calculator: false, ask_experts: false },
			conversation: { calculator: true, webfetch: false, write_file: true },
			reviewer: { calculator: true, read_file: false, write_file: true },
			browser: { browser_click: true },
			"terminal-chat": { run_bash: false },
			"file-chat": { edit_file: false },
			"table-chat": { propose_cells: false }
		}
	} });
	const expected = {
		builder: { run_bash: true, edit_file: false, propose_cells: false, ask_experts: true },
		planner: { calculator: false, read_file: false, ask_experts: false },
		chat: { calculator: false, webfetch: false, ask_experts: false }
	};
	assert.deepEqual(structuredClone((await readAgentSettings(store)).toolAvailability), expected);
	await writeAgentSettings({ toolAvailability: { builder: { read_range: false } } }, {}, store);
	assert.deepEqual((await store.read()).agents.toolDescriptions, { ask_experts: "Use ask_experts for independent reviews." });
	assert.deepEqual((await store.read()).agents.toolAvailability, {
		...expected, builder: { ...expected.builder, read_range: false }
	});
});

test("legacy tasks remain readable and can launch with Planner", async () => {
	const { WorkspaceRunStore, normalizeAgentProfileId } = fixture();
	let source = JSON.stringify({ version: 1, runs: [], tasks: ["reviewer", "browser"].map(profile => ({
		id: profile, profile, title: "Review", prompt: "Read the project", project: "/example/", status: "queued"
	})) });
	const store = new WorkspaceRunStore({
		async getasync() { return source; },
		async update(_, transform) { source = transform(source); }
	}, undefined, { onChange() {} });
	const { tasks } = await store.read({ events: false });
	assert.deepEqual(Array.from(tasks, task => normalizeAgentProfileId(task.profile)), ["planner", "planner"]);
	await assert.rejects(store.start({ taskId: "browser", profile: "browser", project: "/example/", prompt: "Review" }), /Unknown agent profile/);
	const run = await store.start({ taskId: "browser", profile: "planner", project: "/example/", prompt: "Review" });
	assert.equal(run.profile, "planner");
});

test("ask_experts requires an explicit grant in each supported profile", async () => {
	const { store, agentEnabledTools, agentProfiles, writeAgentSettings, WorkstationToolRegistry: Registry } = fixture();
	const profiles = agentProfiles({});
	const name = "ask_experts";
	assert.ok(!new Registry().listTools().some(tool => tool.function.name === name));
	for (const profile of Object.values(profiles)) assert.ok(!agentEnabledTools(profile, {}).has(name));
	await assert.rejects(writeAgentSettings({ toolAvailability: { chat: { [name]: true } } }, {}, store), /at least two/);
	await store.update(config => ({ ...config, workers: { default: { models: ["one", "two"].map(model => ({ model, expert: true })) } } }));
	const saved = await writeAgentSettings({ toolAvailability: { chat: { [name]: true } } }, {}, store);
	const registry = new Registry({ enabledTools: agentEnabledTools(profiles.chat, saved, "basic") });
	const tool = registry.listTools().find(tool => tool.function.name === name);
	assert.deepEqual(Array.from(tool.function.parameters.required), ["prompt"]);
	assert.match(tool.function.description, /evaluate/i);
	assert.ok(!agentEnabledTools(profiles.planner, saved).has(name));
	await assert.rejects(registry.runTool({ function: { name, arguments: '{"prompt":" "}' } }), /nonempty prompt/);
});
