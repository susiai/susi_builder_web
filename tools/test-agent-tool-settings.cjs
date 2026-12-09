"use strict";

const assert = require("node:assert/strict");
const { webcrypto } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");

function fixture(initial = {}) {
	const context = vm.createContext({ structuredClone, crypto: webcrypto });
	for (const name of ["workspace-config-store.js", "llm-client.js", "tool-registry.js", "workstation-tools.js", "agent-runtime.js", "agent-settings.js", "workstation-state.js"]) {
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

test("legacy configuration retains the effective choices from the original Tools page", async () => {
	const { agentEnabledTools, agentProfiles, WorkstationToolRegistry: Registry } = fixture();
	const profiles = agentProfiles({ agents: { toolAvailability: {
		builder: { run_bash: false, write_file: false, propose_cells: false },
		planner: { write_file: true, run_bash: true, run_python: true, browser_click: true, browser_fill: true },
		chat: { read_file: true, webfetch: false, get_datetime: false }
	}, profiles: {
		planner: { capabilities: ["files.write", "mcp.tools", "browser.read", "browser.interact"] },
		chat: { capabilities: ["files.write", "mcp.tools", "browser.read"] }
	} } });
	assert.deepEqual(Object.keys(profiles), ["builder", "planner", "chat"]);
	assert.deepEqual(Object.values(profiles).map(profile => profile.name), ["builder", "planner", "chat"]);
	const { builder, planner, chat } = profiles;
	const builderTools = agentEnabledTools(builder, "coding");
	const plannerTools = agentEnabledTools(planner, "coding");
	assert.ok(!builderTools.has("run_bash"));
	assert.ok(!builderTools.has("read_range"));
	assert.ok(plannerTools.has("read_file") && plannerTools.has("search_files") && plannerTools.has("browser_read"));
	for (const name of ["run_bash", "run_python", "edit_file", "write_file", "browser_click", "browser_fill", "propose_cells"]) {
		assert.ok(!plannerTools.has(name), name);
	}
	assert.deepEqual([...agentEnabledTools(chat, "coding")], ["calculator", "read_attachments",
		"search_skills", "search_manual", "search_notebook", "search_archive"]);
	assert.deepEqual([...agentEnabledTools(chat, "basic")], ["calculator"]);
	assert.deepEqual([...agentEnabledTools(builder, "terminal")], []);
	assert.deepEqual([...agentEnabledTools(builder, "file")], ["read_file", "edit_file"]);
	assert.deepEqual([...agentEnabledTools(builder, "table")], ["read_range"]);
	assert.deepEqual([...agentEnabledTools(planner, "table")], []);
	assert.deepEqual([...agentEnabledTools(agentProfiles({}).chat, "basic")], ["get_datetime", "calculator", "webfetch"]);
	const tools = new Registry({ profile: builder, enabledTools: builderTools, runBash() {
		throw new Error("Disabled Bash handler was called");
	} });
	assert.equal(await tools.runTool({ function: { name: "run_bash", arguments: '{"command":"pwd"}' } }), "Unsupported tool: run_bash");
	const withoutRuntime = new Registry({ profile: builder, enabledTools: new Set(["run_bash", "browser_read"]) });
	assert.equal(withoutRuntime.listTools().length, 0);
});

test("a newly selected Planner tool runs in Coding Agent and can be removed again", async () => {
	const { store, writeAgentSettings, agentProfiles, agentEnabledTools, WorkstationToolRegistry } = fixture();
	const writes = new Map();
	const registry = profile => new WorkstationToolRegistry({ profile, enabledTools: agentEnabledTools(profile, "coding"),
		vfs: { put(path, content) { writes.set(path, content); } } });
	const call = { function: { name: "write_file", arguments: JSON.stringify({ path: "review.md", content: "Review" }) } };
	const select = async enabled => {
		await writeAgentSettings({ toolAvailability: { planner: { write_file: enabled } } }, {}, store);
		return agentProfiles(await store.read()).planner;
	};
	assert.equal(await registry(await select(true)).runTool(call), "OK");
	assert.equal(writes.get("/review.md"), "Review");
	assert.equal(await registry(await select(false)).runTool(call), "Unsupported tool: write_file");
});

test("Library search settings apply to both conversation pages and persist independently by profile", async () => {
	const { store, agentEnabledTools, agentProfiles, writeAgentSettings } = fixture();
	const searches = ["search_skills", "search_manual", "search_notebook", "search_archive"];
	const off = Object.fromEntries(searches.map(name => [name, false]));
	const on = Object.fromEntries(searches.map(name => [name, true]));
	for (const id of ["chat", "planner", "builder"]) {
		await writeAgentSettings({ toolAvailability: { [id]: off } }, {}, store);
		const updated = agentProfiles(await store.read());
		for (const profile of Object.values(updated)) {
			const tools = agentEnabledTools(profile, "coding");
			for (const name of searches) assert.equal(tools.has(name), profile.id !== id);
		}
		const chatTools = agentEnabledTools(updated.chat);
		for (const name of searches) assert.equal(chatTools.has(name), id !== "chat");
		await writeAgentSettings({ toolAvailability: { [id]: on } }, {}, store);
		const restored = agentEnabledTools(agentProfiles(await store.read())[id], "coding");
		for (const name of searches) assert.ok(restored.has(name));
	}
});

test("Builder and Planner have the default shared browser tools for their profile", async () => {
	const { store, agentEnabledTools, agentProfiles, writeAgentSettings, WorkstationToolRegistry: Registry } = fixture();
	const browserTools = registry => Array.from(registry.listTools(), tool => tool.function.name)
		.filter(name => name.startsWith("browser_"));
	const expected = {
		builder: ["browser_tabs", "browser_read", "browser_click", "browser_fill"],
		planner: ["browser_tabs", "browser_read"],
		chat: []
	};
	for (const profile of Object.values(agentProfiles({}))) {
		const enabledTools = agentEnabledTools(profile, "coding");
		assert.deepEqual(browserTools(new Registry({ profile, enabledTools, browser: {} })), expected[profile.id]);
		assert.deepEqual(browserTools(new Registry({ profile, enabledTools })), []);
	}
	await writeAgentSettings({ toolAvailability: { builder: { browser_fill: false } } }, {}, store);
	assert.ok(!agentEnabledTools(agentProfiles(await store.read()).builder, "coding").has("browser_fill"));
});

test("saving availability changes only affected cells and detects a stale setting", async () => {
	const { store, writeAgentSettings, readAgentSettings, agentProfiles } = fixture({ pages: { editor: true }, agents: {
		toolDescriptions: { calculator: "Custom calculation" }, maxToolCalls: 12,
		toolAvailability: { chat: { calculator: false }, planner: { calculator: false } }
	} });
	const expected = { toolAvailability: { chat: { calculator: false }, builder: { write_file: true } } };
	await writeAgentSettings({ toolAvailability: { chat: { calculator: true } } }, expected, store);
	await writeAgentSettings({ toolAvailability: { builder: { write_file: false } } }, expected, store);
	const actual = await readAgentSettings(store);
	const migrated = agentProfiles(await store.read());
	assert.ok(!migrated.planner.tools.includes("calculator"));
	assert.ok(migrated.chat.tools.includes("calculator"));
	assert.ok(!migrated.builder.tools.includes("write_file"));
	assert.equal(actual.toolDescriptions.calculator, "Custom calculation");
	assert.equal(actual.maxToolCalls, 12);
	assert.equal((await store.read()).pages.editor, true);
	await assert.rejects(writeAgentSettings({ toolAvailability: { chat: { calculator: false } } }, expected, store), /changed in another page/);
	const grants = { planner: { write_file: true }, chat: { read_file: true, propose_cells: true } };
	await writeAgentSettings({ toolAvailability: grants }, {}, store);
	const reopened = agentProfiles(await store.read());
	assert.ok(reopened.planner.tools.includes("write_file"));
	assert.ok(reopened.chat.tools.includes("read_file"));
	assert.ok(reopened.chat.tools.includes("propose_cells"));
	await assert.rejects(writeAgentSettings({ toolAvailability: { chat: { unknown: true } } }, {}, store), /Unknown profile tool/);
	await assert.rejects(writeAgentSettings({ toolAvailability: { browser: { browser_click: true } } }, {}, store), /Unknown tool profile/);
});

test("legacy flags fill gaps in the retained profiles and persist under their new keys", async () => {
	const { store, writeAgentSettings, agentProfiles } = fixture({ agents: {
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
	const before = agentProfiles(await store.read());
	for (const [id, flags] of Object.entries(expected)) for (const [name, enabled] of Object.entries(flags)) {
		assert.equal(before[id].tools.includes(name), enabled, id + " " + name);
	}
	await writeAgentSettings({ toolAvailability: { builder: { read_range: false } } }, {}, store);
	const { agents } = await store.read();
	assert.deepEqual(agents.toolDescriptions, { ask_experts: "Use ask_experts for independent reviews." });
	assert.equal(agents.toolAvailability, undefined);
	for (const [id, profile] of Object.entries(before)) {
		assert.deepEqual(agents.profiles[id].tools, Array.from(profile.tools).filter(name => id !== "builder" || name !== "read_range"));
		assert.equal(agents.profiles[id].systemPrompt, profile.instructions);
		assert.equal(agents.profiles[id].useCase, profile.description);
	}
});

test("version two grants and connector selections survive migration on an instructions-only save", async () => {
	const alias = "mcp_reference_lookup";
	const { store, agentProfiles, writeAgentSettings } = fixture({
		agents: { toolAvailabilityVersion: 2, toolAvailability: { chat: { write_file: true }, planner: { browser_fill: true } } },
		mcpServers: [{ tools: [{ alias, profiles: ["chat"] }] }]
	});
	const before = agentProfiles(await store.read());
	await writeAgentSettings({ profile: { id: "planner", instructions: "Review the report." } }, { profile: before.planner }, store);
	const config = await store.read();
	assert.equal(config.agents.toolAvailabilityVersion, undefined);
	assert.equal(config.mcpServers[0].tools[0].profiles, undefined);
	for (const [id, original] of Object.entries(before)) assert.deepEqual(config.agents.profiles[id].tools, [...original.tools]);
	assert.ok(config.agents.profiles.chat.tools.includes(alias));
	assert.ok(!config.agents.profiles.builder.tools.includes(alias));
	assert.ok(config.agents.profiles.chat.tools.includes("write_file"));
	assert.ok(config.agents.profiles.planner.tools.includes("browser_fill"));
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
	for (const profile of Object.values(profiles)) assert.ok(!agentEnabledTools(profile).has(name));
	await writeAgentSettings({ toolAvailability: { chat: { [name]: true } } }, {}, store);
	const registry = new Registry({ enabledTools: agentEnabledTools(agentProfiles(await store.read()).chat, "basic") });
	const tool = registry.listTools().find(tool => tool.function.name === name);
	assert.deepEqual(Array.from(tool.function.parameters.required), ["prompt"]);
	assert.match(tool.function.description, /evaluate/i);
	assert.ok(!agentEnabledTools(agentProfiles(await store.read()).planner).has(name));
	await assert.rejects(registry.runTool({ function: { name, arguments: '{"prompt":" "}' } }), /nonempty prompt/);
});

test("custom profiles use their explicit tool list across former access scopes", () => {
	const { customAgentProfile, agentEnabledTools } = fixture();
	const legacy = { name: "reviewer", useCase: "Review documentation", systemPrompt: "Cite the affected files." };
	assert.deepEqual([...agentEnabledTools(customAgentProfile(legacy), "coding")], []);
	const profile = customAgentProfile({ ...legacy, access: "planner", tools: ["read_file", "edit_file", "run_bash"] });
	assert.equal(profile.id, "user:reviewer");
	assert.equal(profile.instructions, legacy.systemPrompt);
	assert.deepEqual([...agentEnabledTools(profile, "coding")].sort(), ["edit_file", "read_file", "run_bash"]);
});

test("profile instructions and tool edits commit together and respect concurrent changes", async () => {
	const { store, agentProfiles, writeAgentSettings } = fixture();
	const original = agentProfiles({}).planner;
	const expected = { profile: original, toolAvailability: { planner: { read_file: true } } };
	await writeAgentSettings({ profile: { id: "planner", instructions: "Review this project's docs." },
		toolAvailability: { planner: { read_file: false } } }, expected, store);
	await assert.rejects(writeAgentSettings({ profile: { id: "planner", instructions: "Replace the instructions." },
		toolAvailability: { planner: { calculator: false } } }, expected, store), /changed in another page/);
	await writeAgentSettings({ profile: { id: "planner", description: "Documentation review" } }, expected, store);
	const config = await store.read();
	assert.ok(!config.agents.profiles.planner.tools.includes("read_file"));
	assert.ok(config.agents.profiles.planner.tools.includes("calculator"));
	const saved = agentProfiles(config).planner;
	assert.equal(saved.instructions, "Review this project's docs.");
	assert.equal(saved.description, "Documentation review");
});

test("each reply gets its own mutable agent within the profile's initial tool grants", async () => {
	const { runAgentLoop } = fixture();
	const profile = { id: "planner", description: "Review files", instructions: "Review the project.", tools: ["adapt", "read_file"] };
	const instances = [], rounds = [], results = [];
	const tool = name => ({ type: "function", function: { name } });
	const tools = ["adapt", "read_file", "write_file"].map(tool);
	async function reply() {
		let first = true;
		const client = {
			selectModel: () => ({ options: {} }),
			async streamChat(options) {
				rounds.push([options.messages[0].content, Array.from(options.tools, item => item.function.name)]);
				if (first) {
					first = false;
					return { message: { role: "assistant", tool_calls: ["adapt", "read_file", "write_file"].map(name =>
						({ id: name, function: { name, arguments: "{}" } })) } };
				}
				return { message: { role: "assistant", content: "Done." } };
			}
		};
		const registry = { async runTool(call, { agent }) {
			assert.equal(call.function.name, "adapt");
			instances.push(agent);
			assert.equal(agent.profileId, "planner");
			agent.instructions = "Summarize the review.";
			agent.tools.delete("read_file");
			agent.tools.add("write_file");
			return "Updated";
		} };
		await runAgentLoop({ client, registry, tools, config: {}, profile, messages: [], maxToolCalls: 5,
			signal: new AbortController().signal, onToolResult(call, result) { results.push(result.content); } });
	}
	await reply();
	await reply();
	assert.notEqual(instances[0], instances[1]);
	assert.equal(profile.instructions, "Review the project.");
	const expected = [["Review the project.", ["adapt", "read_file"]], ["Summarize the review.", ["adapt"]]];
	assert.deepEqual(rounds, [...expected, ...expected]);
	assert.deepEqual(results.slice(0, 3), ["Updated", "Tool not permitted for this agent profile.", "Tool not permitted for this agent profile."]);
});
