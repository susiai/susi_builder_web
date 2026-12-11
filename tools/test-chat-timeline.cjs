"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");

function definitions(files) {
	return JSON.parse(files.get("/config.json") ?? "{}").agentDefinitions ?? {};
}

function putDefinition(files, name, data) {
	const config = JSON.parse(files.get("/config.json") ?? "{}");
	config.agentDefinitions = { ...config.agentDefinitions, [name]: data };
	files.set("/config.json", JSON.stringify(config));
}

function fixture({ titleResponse, browserBackend, completeChat } = {}) {
	const files = new Map(), requests = [];
	const vfs = {
		async mkdir(directory) { assert.equal(directory, "/Chat/"); },
		async put(key, text, { exclusive }) {
			assert.equal(exclusive, true);
			if (files.has(key)) throw Object.assign(new Error("Already exists"), { code: "EEXIST" });
			files.set(key, text);
		},
		async ls(directory) { return [...files.keys()].filter(k => k.startsWith(directory)).map(k => k.slice(directory.length)); },
		async getasync(key) { return files.get(key); },
		async rm(key) { files.delete(key); },
		async update(key, edit) {
			const value = edit(files.get(key));
			files.set(key, value);
			return value;
		}
	};
	const env = vm.createContext({ structuredClone, TextDecoder, performance, setTimeout, clearTimeout, URL, crypto, Headers, AbortController, AbortSignal,
		newVfsGeneration: () => crypto.randomUUID().replaceAll("-", ""),
		DOMException, isWorkspaceRecovering: () => false, readLLMApiKey: () => "", llmLocal: browserBackend, vfs,
		window: { vfsReady: Promise.resolve(vfs) },
		async fetch(url, request) {
			if (url === "https://model.invalid/v1/models") {
				return Response.json({ data: [{ id: "example" }, { id: "other-model" }] });
			}
			requests.push(JSON.parse(request.body));
			if (completeChat) return completeChat(url, requests.at(-1));
			assert.equal(url, "https://model.invalid/v1/chat/completions");
			if (titleResponse && !requests.at(-1).stream) {
				const content = await titleResponse(requests.at(-1));
				return Response.json({ choices: [{ message: { role: "assistant", content }, finish_reason: "stop" }] });
			}
			const call = { id: "calc", type: "function", function: { name: "calculator", arguments: '{"formula":"2+2"}' } };
			const message = requests.length === 1 ? { role: "assistant", content: "", tool_calls: [call] }
				: { role: "assistant", content: "Four." };
			return Response.json({ choices: [{ message, finish_reason: message.tool_calls ? "tool_calls" : "stop" }] });
		} });
	function loadScript(name) {
		const file = path.join(__dirname, "../docs/js", name);
		vm.runInContext(fs.readFileSync(file, "utf8"), env, { filename: file });
	}
	env.loadBuilderScript = loadScript;
	for (const name of ["llm-client", "workspace-config-store", "agent-defaults", "agent-definitions", "page-settings", "tool-registry", "sensor-definitions", "workstation-tools", "agent-settings",
		"agent-runtime", "chat-session", "conversation-store", "chat-services", "chat-timeline"]) loadScript(name + ".js");
	const openTimeline = () => vm.runInContext("createChatTimeline(vfs)", env);
	const timeline = openTimeline();
	const Session = vm.runInContext("ChatSession", env);
	function session(editor = openTimeline()) {
		return new Session({ store: editor.store, runReply: editor.runReply });
	}
	return { files, timeline, requests, session, openTimeline, env };
}

test("Chat advertises and calls an enabled MCP tool and observes profile revocation before the next round", async () => {
	const endpoint = "https://news.invalid/mcp", alias = "mcp_news_headlines_123";
	const archive = "mcp_news_archive_456";
	const advertised = [], calls = [];
	const { files, timeline, session, env } = fixture({ async completeChat(url, body) {
		if (url === endpoint) {
			assert.equal(body.method, "tools/call");
			calls.push(body.params.name);
			// A profile can change while a model reply is running.
			await env.writeAgentSettings({ toolAvailability: { chat: { [alias]: false } } });
			return Response.json({ jsonrpc: "2.0", id: body.id, result: { content: [{ type: "text", text: "Today's headlines" }] } });
		}
		advertised.push(body.tools.map(tool => tool.function.name));
		const message = advertised.length === 1 ? { role: "assistant", content: "", tool_calls: [
			{ id: "news", type: "function", function: { name: alias, arguments: "{}" } }] } :
			{ role: "assistant", content: "Today's headlines" };
		return Response.json({ choices: [{ message, finish_reason: message.tool_calls ? "tool_calls" : "stop" }] });
	} });
	files.set("/config.json", JSON.stringify({ mcpServers: [{ id: "a".repeat(32), name: "News", url: endpoint,
		version: "2026-07-28", tools: [
			{ name: "headlines", alias, description: "Read news", profiles: ["chat"], inputSchema: { type: "object" } },
			{ name: "archive", alias: archive, description: "Search the archive", profiles: ["chat"], inputSchema: { type: "object" } }
		] }] }));
	const editor = session();
	await editor.open(await timeline.create());
	const turn = editor.addTurn({ prompt: "Read the news." });
	assert.equal(await editor.reply(turn, { config: { chatProvider: "api", apihost: "https://model.invalid", model: "example" }, prepare() {} }), true, turn.note);
	assert.deepEqual(advertised.map(names => names.includes(alias)), [true, false]);
	assert.deepEqual(advertised.map(names => names.includes(archive)), [true, true]);
	assert.deepEqual(calls, ["headlines"]);
	assert.equal(turn.messages.find(message => message.role === "tool").content, "Today's headlines");
});

test("profiles assign discovered MCP tools and retain selections across discovery and live revocation", async () => {
	const names = ["search", "read"];
	const { env, files } = fixture({ completeChat(url, body) {
		const result = body.method === "server/discover" ? { supportedVersions: ["2026-07-28"], capabilities: { tools: {} } } :
			{ tools: names.map(name => ({ name, inputSchema: { type: "object" } })) };
		return Response.json({ jsonrpc: "2.0", id: body.id, result });
	} });
	env.loadBuilderScript("mcp.js");
	const mcp = vm.runInContext("susiMcp", env), vfs = env.vfs;
	const { signal } = new AbortController();
	const [first] = await mcp.saveServer(vfs, "First", "https://first.invalid/mcp");
	const [, second] = await mcp.saveServer(vfs, "Second", "https://second.invalid/mcp");
	await mcp.discover(vfs, second, signal);
	const { servers: [listed] } = await mcp.discover(vfs, first, signal);
	const profiles = ["builder", "planner", "chat"];
	const assigned = (config, alias) => profiles.filter(id => env.agentProfiles(config)[id].tools.includes(alias));
	assert.deepEqual(Array.from(listed.tools, tool => assigned(JSON.parse(files.get("/config.json")), tool.alias)), [profiles, profiles]);
	assert.ok(listed.tools.every(tool => !Object.hasOwn(tool, "profiles")));
	const [search, read] = listed.tools.map(tool => tool.alias);
	const session = mcp.forAgent(vfs, "planner", JSON.parse(files.get("/config.json")));
	await env.writeAgentSettings({ toolAvailability: { planner: { [search]: false }, chat: { [read]: false } } });
	await assert.rejects(session.call(search, {}, { signal }), /no longer enabled/);
	const stillAdvertised = await session.filterTools(session.tools);
	assert.ok(stillAdvertised.some(tool => tool.function.name === read));
	names.push("latest");
	const { servers: [refreshed] } = await mcp.discover(vfs, listed, signal);
	assert.deepEqual(Array.from(refreshed.tools, tool => assigned(JSON.parse(files.get("/config.json")), tool.alias)), [["builder", "chat"], ["builder", "planner"], profiles]);
	assert.deepEqual(Array.from(refreshed.tools.slice(0, 2), tool => tool.alias), [search, read]);
	const config = JSON.parse(files.get("/config.json"));
	for (const profile of profiles) {
		const aliases = mcp.forAgent(vfs, profile, config).tools.map(tool => tool.function.name);
		assert.equal(aliases.includes(search), profile !== "planner");
		assert.equal(aliases.includes(read), profile !== "chat");
		assert.ok(aliases.includes(refreshed.tools[2].alias));
		assert.ok(aliases.includes(config.mcpServers[1].tools[0].alias));
	}
	const data = { useCase: "Find references", systemPrompt: "Read the sources.", tools: [search] };
	putDefinition(files, "researcher", data);
	const profile = env.customAgentProfile({ ...data, name: "researcher" });
	const registry = await vm.runInContext("WorkstationToolRegistry", env).forProfile({
		libraryVfs: vfs, profile, enabledTools: env.agentEnabledTools(profile, "coding")
	}, config, signal);
	assert.deepEqual(Array.from(registry.listTools(), item => item.function.name), [search]);
	putDefinition(files, "researcher", { ...data, tools: [] });
	assert.equal((await registry.mcp.filterTools(registry.listTools())).length, 0);
	await assert.rejects(registry.mcp.call(search, {}, { signal }), /no longer enabled/);

});

test("file, table and terminal replies receive Builder instructions and only their page's selected tools", async () => {
	const { env, files } = fixture();
	const config = { agents: { profiles: { builder: { useCase: "Review", systemPrompt: "Include a short review.",
		tools: ["read_file", "read_range", "run_bash"] } } } };
	files.set("/config.json", JSON.stringify(config));
	for (const script of ["studio-file-chat", "table-chat", "console-chat"]) env.loadBuilderScript(script + ".js");
	env.loadBuilderScripts = async () => {};
	const requests = [];
	const client = { selectModel: () => ({ options: {} }), async streamChat(request) {
		requests.push(request);
		return { message: { role: "assistant", content: "Reviewed." } };
	} };
	const profile = env.agentProfiles(config).builder;
	const options = { client, config: {}, profile, toolSettings: env.agentSettings(config), signal: new AbortController().signal,
		instruction: "Review this." };
	await env.StudioFileChat.run({ ...options, path: "/report.txt", source: "Text", definition: { systemPrompt: "Inspect <file>." } });
	const table = new env.TableChat({ activeSheet: { name: "Report", format: "csv", rows: [], columns: [] } });
	await table.ask({ ...options, documentName: "report.csv" });
	const ConsoleChat = vm.runInContext("ConsoleChat", env);
	const terminal = new ConsoleChat(client, { parse: () => [], renderer: { render: () => "" } });
	await terminal.suggest({}, "Review this.", { signal: options.signal, runBash() {} });
	await terminal.suggest({}, "Review this.", { signal: options.signal });
	assert.deepEqual(requests.map(request => Array.from(request.tools, tool => tool.function.name)),
		[["read_file"], ["read_range"], ["run_bash"], []]);
	for (const request of requests) assert.match(request.messages[0].content, /Include a short review/);
	assert.match(requests[0].messages[0].content, /Inspect \/report.txt/);
});

test("system prompt reads preserve old settings and edits target the chosen definition", async () => {
	const { files, env } = fixture();
	const configPath = "/config.json";
	files.set(configPath, JSON.stringify({ apihost: "invalid model host", systemprompt: "",
		chatTitlePrompt: "Name the chat.", studioFilePrompt: "Review <file>.", studioMarkedPrompt: "Edit <marked>." }));
	const library = await vm.runInContext("AgentDefinitions.open(new WorkspaceConfigStore(vfs))", env);
	const chat = await library.read("chat");
	assert.equal(chat.systemPrompt, "");
	const title = await library.read("chat-title");
	assert.equal(title.systemPrompt, "Name the chat.");
	const coding = await library.read("coding");
	assert.equal(coding.selectedTextInstructions, "Edit <marked>.");
	await library.save(title, { systemPrompt: "Create a short title." });
	await library.save(coding, { systemPrompt: "Explain <file>." });
	await library.save(coding, { selectedTextInstructions: "Review <marked>." });
	await assert.rejects(library.save(title, { systemPrompt: "Stale edit." }), /changed in another page/);
	assert.equal((await library.read("coding")).systemPrompt, "Explain <file>.");
	assert.equal((await library.read("coding")).selectedTextInstructions, "Review <marked>.");
	assert.equal(definitions(files)["chat-title"].systemPrompt, "Create a short title.");
	assert.equal(JSON.parse(files.get(configPath)).apihost, "invalid model host");
	const inference = vm.runInContext("llmClient.normalizeConfig({systemprompt: 'Legacy', systemPrompts: {chat: 'Custom'}})", env);
	assert.ok(!Object.hasOwn(inference, "systemprompt") && !Object.hasOwn(inference, "systemPrompts"));
});

test("Chat owns the former reply text and each selected profile supplies its own system message", async () => {
	const { files, env, requests } = fixture({ completeChat() {
		return Response.json({ choices: [{ message: { role: "assistant", content: "Done." }, finish_reason: "stop" }] });
	} });
	const store = new env.WorkspaceConfigStore(env.vfs);
	const shipped = JSON.parse(fs.readFileSync(path.join(__dirname, "../vfs-preload/config.json"), "utf8"));
	const text = "You are not a very talkative chatbot, rather grumpy and terse. Unless asked otherwise, respond with just one sentence.";
	assert.equal(env.agentProfiles(shipped).chat.instructions, text);
	assert.equal(env.resolveAgentProfile("chat").instructions, text);
	assert.ok(!Object.hasOwn(shipped.agentDefinitions, "chat"));
	files.set("/config.json", JSON.stringify({ agents: { profiles: { chat: { systemPrompt: "Obsolete", tools: ["calculator"] } } },
		agentDefinitions: { chat: { systemPrompt: "Speak briefly." }, Research: { useCase: "", systemPrompt: "Cite sources." } } }));
	const library = await vm.runInContext("AgentDefinitions.open(new WorkspaceConfigStore(vfs))", env);
	assert.ok(!library.names().has("chat"));
	const saved = JSON.parse(files.get("/config.json"));
	assert.deepEqual(saved.agents.profiles.chat, { systemPrompt: "Obsolete", tools: ["calculator"] });
	assert.equal(saved.agentDefinitions.chat.systemPrompt, "Speak briefly.");
	await library.save(await library.read("chat"), { systemPrompt: "Chat only." });
	const config = { chatProvider: "api", apihost: "https://model.invalid", model: "example" };
	for (const id of ["chat", "builder", "planner", "user:Research"]) {
		const profiles = await vm.runInContext("AgentDefinitions.open(new WorkspaceConfigStore(vfs))", env);
		const profile = await profiles.readProfile(id);
		await env.runAgent({ client: env.llmClient.create(), config, profile, tools: [], messages: [{ role: "user", content: "Hello" }],
			maxToolCalls: 1, signal: new AbortController().signal });
		const system = requests.at(-1).messages.filter(message => message.role === "system");
		assert.deepEqual(system, [{ role: "system", content: profile.instructions }]);
		assert.equal(system[0].content.includes("Chat only."), id === "chat");
	}
	assert.equal((await store.read()).agents.profiles.chat.systemPrompt, "Chat only.");
});

test("the definition library lists configured and user definitions and creates configuration records without overwriting", async () => {
	const { files, env } = fixture();
	const data = { useCase: "Review", systemPrompt: "Check sources." };
	files.set("/config.json", JSON.stringify({ agentDefinitions: { reviewer: data } }));
	putDefinition(files, "expert", data);
	putDefinition(files, "my-expert", data);
	files.set("/Agents/nested/other.json", JSON.stringify(data));
	const library = await vm.runInContext("AgentDefinitions.open(new WorkspaceConfigStore(vfs))", env);
	const names = () => library.names();
	assert.ok(names().has("expert") && names().has("reviewer") && names().has("my-expert"));
	assert.ok(!names().has("Expert") && !names().has("nested/other"));
	const previous = new Map(files);
	for (const name of ["expert", "my-expert", "reviewer"]) {
		await assert.rejects(library.create(name), /already exists/);
	}
	await assert.rejects(library.create("../outside"), /Unknown agent definition/);
	assert.deepEqual(files, previous);
	const created = await library.create("research-expert");
	assert.equal(created.name, "research-expert");
	assert.deepEqual(definitions(files)["research-expert"], { kind: "coding", useCase: "", systemPrompt: "" });
	assert.deepEqual(definitions(files).reviewer, data);
	assert.equal(definitions(files).expert.kind, undefined);
	assert.ok(names().has(created.name));
	await library.save(created, data);
	assert.equal((await library.read(created.name)).systemPrompt, data.systemPrompt);
	assert.deepEqual(await env.vfs.ls("/Agents/"), ["nested/other.json"]);
});

test("profile names are unique across types, capitalization and concurrent library sessions", async () => {
	const { files, env } = fixture();
	const open = () => vm.runInContext("AgentDefinitions.open(new WorkspaceConfigStore(vfs))", env);
	const [first, second] = await Promise.all([open(), open()]);
	const automation = { useCase: "", systemPrompt: "", mission: "", knowledge: "", sensors: [] };
	files.set("/config.json", JSON.stringify({ agentDefinitions: { Mentor: { useCase: "", systemPrompt: "" } } }));
	for (const name of ["builder", "PLANNER", "Chat", "expert", "coding", "mentor"]) {
		await assert.rejects(first.create(name), /already exists/);
		await assert.rejects(second.create("Automation/" + name, automation), /already exists/);
	}
	const attempts = await Promise.allSettled([first.create("Review"), second.create("Automation/review", automation)]);
	assert.deepEqual(attempts.map(attempt => attempt.status).sort(), ["fulfilled", "rejected"]);
	assert.match(attempts.find(attempt => attempt.status === "rejected").reason.message, /already exists/);
	const winner = attempts.find(attempt => attempt.status === "fulfilled").value.name;
	await assert.rejects(first.create("REVIEW"), /already exists/);
	await assert.rejects(second.create("Automation/REVIEW", automation), /already exists/);
	await first.remove(winner);
	await second.create("Automation/Review", automation);
	await assert.rejects(first.create("review"), /already exists/);
	assert.ok(definitions(files)["Automation/Review"]);
});

test("Automation profiles persist their starting state and give each instance independent working data", async () => {
	const { files, env } = fixture();
	const library = await vm.runInContext("AgentDefinitions.open(new WorkspaceConfigStore(vfs))", env);
	const data = { useCase: "Maintain the manual", systemPrompt: "Keep a review log.",
		access: "planner", tools: ["read_file"], mission: "Find outdated examples.",
		knowledge: "Start with the configuration chapters.", sensors: [] };
	const key = "Automation/manual-review";
	await library.create("interactive-review");
	await library.create(key, data);
	const saved = await library.read(key);
	const edited = await library.save(saved, { mission: "Review changed examples." });
	await assert.rejects(library.save(saved, { mission: "Conflicting target." }), /changed in another page/);
	await assert.rejects(library.save(edited, { knowledge: 42 }), /Invalid knowledge/);
	await assert.rejects(library.save(edited, { sensors: "undefined" }), /sensors must be a list/);
	await assert.rejects(library.create("Automation/../chat", data), /Unknown agent definition/);
	assert.ok(library.names().has(key));
	assert.deepEqual(Array.from(await env.listCustomAgentNames(env.vfs)), ["interactive-review"]);
	const profile = env.customAgentProfile(await library.read(key));
	const instance = () => env.createAgentInstance(profile, profile.tools);
	const first = instance(), second = instance();
	assert.equal(first.profileId, "automation:manual-review");
	first.mission = "Check the export examples first.";
	first.knowledge += "\nFound an outdated export example.";
	first.sensors.push("instance-local");
	assert.equal(second.mission, "Review changed examples.");
	assert.equal(second.knowledge, data.knowledge);
	assert.deepEqual(Array.from(second.sensors), []);
	assert.deepEqual(Array.from(profile.sensors), []);
	assert.deepEqual(definitions(files)[key], { ...data, kind: "automation", mission: second.mission });
	await library.remove(key);
	assert.ok(!definitions(files)[key] && definitions(files)["interactive-review"]);
});

test("the library protects system definitions and persistently removes only the chosen user definition", async () => {
	const { files, env } = fixture();
	const data = { useCase: "Research", systemPrompt: "Check sources." };
	const config = { agentDefinitions: { chat: data, supervisor: { ...data, system: true }, reviewer: data, unopened: data } };
	files.set("/config.json", JSON.stringify(config));
	const open = () => vm.runInContext("AgentDefinitions.open(new WorkspaceConfigStore(vfs))", env);
	const library = await open();
	for (const name of ["chat", "expert", "supervisor"]) {
		assert.ok(library.isSystem(name));
		await library.read(name);
		await assert.rejects(library.remove(name), /system definition/);
		assert.ok(!files.has("/Agents/" + name + ".json"));
	}
	await library.remove("unopened");
	assert.equal((await open()).names().has("unopened"), false);
	const reviewer = await library.read("reviewer");
	const otherTab = await open();
	await library.create("other");
	assert.equal(library.isSystem("reviewer"), false);
	await library.remove("reviewer");
	assert.equal(Object.hasOwn(definitions(files), "reviewer"), false);
	assert.equal((await open()).names().has("reviewer"), false);
	await assert.rejects(otherTab.read("reviewer"), /Missing/);
	await assert.rejects(library.save(reviewer, { systemPrompt: "Stale edit" }));
	assert.equal(Object.hasOwn(definitions(files), "reviewer"), false);
	assert.ok(Object.hasOwn(definitions(files), "other"));
	await library.remove("other");
	assert.deepEqual(definitions(files), { chat: data, supervisor: config.agentDefinitions.supervisor });
	assert.equal(JSON.parse(files.get("/config.json")).agents, undefined);
	assert.equal(Object.hasOwn(definitions(files), "other"), false);
	await assert.rejects(library.remove("../config"), /Unknown agent definition/);
	const changed = JSON.parse(files.get("/config.json"));
	changed.agentDefinitions.promoted = { ...data, system: true };
	files.set("/config.json", JSON.stringify(changed));
	await assert.rejects(library.remove("promoted"), /system definition/);
	assert.ok(definitions(files).promoted.system);
});

test("follow-ups use current agent settings and retain the requests sent on earlier turns", async () => {
	const { files, requests, session, timeline } = fixture({ completeChat() {
		return Response.json({ choices: [{ message: { role: "assistant", content: "Done." }, finish_reason: "stop" }] });
	} });
	const defaults = JSON.parse(fs.readFileSync(path.join(__dirname, "../vfs-preload/config.json"), "utf8")).agents.profiles.chat;
	putDefinition(files, "chat", { ...defaults, systemPrompt: "First system.", userPromptInstructions: "Retired template: <prompt>" });
	const key = await timeline.create();
	const editor = session();
	await editor.open(key);
	const context = { config: { chatProvider: "api", apihost: "https://model.invalid", model: "example" }, prepare() {} };
	assert.equal(await editor.reply(editor.addTurn({ prompt: "$&" }), context), true);
	assert.equal(requests[0].messages[1].content, "$&");
	const next = session();
	await next.open(key);
	assert.equal(next.turns[0].prompt, "$&");
	const config = JSON.parse(files.get("/config.json"));
	config.agentDefinitions.chat.systemPrompt = "Second system.";
	files.set("/config.json", JSON.stringify(config));
	assert.equal(await next.reply(next.addTurn({ prompt: "new text" }), context), true);
	assert.match(requests[1].messages[0].content, /^Second system\./);
	assert.deepEqual(requests[1].messages.filter(message => message.role === "user"),
		[{ role: "user", content: "$&" }, { role: "user", content: "new text" }]);
});

test("Chat keeps its profile when a busy worker falls back to an Expert model", async () => {
	const { files, requests, session, timeline, env } = fixture({ completeChat() {
		return Response.json({ choices: [{ message: { role: "assistant", content: "Done." }, finish_reason: "stop" }] });
	} });
	const primary = { chatProvider: "api", apihost: "https://model.invalid", model: "primary" };
	const secondary = { ...primary, model: "secondary", expert: true };
	files.set("/config.json", JSON.stringify({ ...primary, workers: { default: { models: [primary, secondary] } } }));
	putDefinition(files, "chat", { useCase: "Chat", systemPrompt: "Regular reply." });
	putDefinition(files, "expert", { useCase: "Expert", systemPrompt: "Weigh the evidence." });
	const config = await timeline.readModelConfig();
	const context = { config, prepare() {} };
	const key = await timeline.create();
	const editor = session();
	await editor.open(key);
	const busy = await env.llmClient.reserveModelFromWorker(env.llmClient.configuredWorker(config));
	try {
		const turn = editor.addTurn({ prompt: "proposal" });
		assert.equal(await editor.reply(turn, context), true, turn.note);
		assert.equal(requests[0].model, "secondary");
		assert.equal(requests[0].messages[0].content, "Regular reply.");
		assert.equal(requests[0].messages[1].content, "proposal");
	} finally { busy.release(); }
	const next = session();
	await next.open(key);
	assert.equal(next.turns[0].prompt, "proposal");
	assert.equal(await next.reply(next.addTurn({ prompt: "continue" }), context), true);
	assert.equal(requests[1].model, "primary");
	assert.match(requests[1].messages[0].content, /^Regular reply\./);
	assert.deepEqual(requests[1].messages.filter(message => message.role === "user").map(message => message.content),
		["proposal", "continue"]);
});

test("timestamp files preserve the exact completion messages through tools, attachments and reopening", async () => {
	const { files, timeline, requests, session } = fixture();
	await timeline.initialize();
	const { paths: [key] } = await timeline.listEntries();
	const file = "/Chat/" + key + ".json";
	assert.match(key, /^\d{4}(?:-\d{2}){5}$/);
	files.set("/config.json", JSON.stringify({ systemPrompts: { chat: "Be helpful." } }));
	const config = { chatProvider: "api", apihost: "https://model.invalid", model: "example" };
	const context = { config, prepare() {} };
	const first = session();
	await first.open(key);
	const imageUrl = "data:image/png;base64,QUJD";
	const document = { name: "note.txt", mimeType: "text/plain", text: "Count to four." };
	const turn = first.addTurn({ prompt: "Calculate", attachments: [document, { name: "example.png", mimeType: "image/png", imageUrl }] });
	assert.equal(await first.reply(turn, context), true, turn.note);
	assert.deepEqual(requests[0].tools.map(t => t.function.name).sort(), ["calculator", "get_datetime", "read_attachments",
		"search_archive", "search_manual", "search_notebook", "search_skills", "webfetch"]);
	assert.deepEqual(requests[0].messages.map(m => m.role), ["system", "user", "assistant", "tool"]);
	assert.match(requests[0].messages[0].content, /^Be helpful\./);
	assert.equal(requests[0].messages[1].content.at(-1).image_url.url, imageUrl);
	assert.deepEqual(JSON.parse(requests[0].messages[3].content), [document]);
	const saved = JSON.parse(files.get(file));
	const history = [...requests[1].messages, { role: "assistant", content: "Four." }];
	const expected = structuredClone(history);
	expected[4].model = config.model; // Model-requested tool call, after the seeded attachment exchange.
	expected[6].model = config.model;
	assert.deepEqual(saved, expected);
	const second = session();
	await second.open(key);
	assert.deepEqual(JSON.parse(timeline.exportJSON(second.turns)), saved);
	assert.ok(second.turns[0].attachments.some(f => f.text === document.text));
	assert.equal(await second.reply(second.addTurn({ prompt: "Continue" }), context), true);
	assert.deepEqual(requests[2].messages, [...history, { role: "user", content: "Continue" }]);
	// A stale editor must never replace messages written in the other tab.
	first.addTurn({ prompt: "Stale draft" });
	await first.persist();
	assert.equal(first.history.conflict, true);
	assert.equal(JSON.parse(files.get(file)).at(-2).content, "Continue");
});

test("a background title uses only the opening exchange and merges with concurrent turns", async () => {
	const pending = Promise.withResolvers();
	const { timeline, files, requests, session } = fixture({ titleResponse: () => pending.promise });
	const key = await timeline.create(), file = "/Chat/" + key + ".json";
	files.set("/config.json", JSON.stringify({ systemPrompts: { chatTitle: "Name the topic." } }));
	const config = { chatProvider: "api", apihost: "https://model.invalid", model: "example" };
	const context = { config, prepare() {} };
	const editor = session(timeline);
	await editor.open(key);
	const opening = editor.addTurn({ prompt: "What is two plus two?" });
	assert.equal(await editor.reply(opening, context), true);
	const job = timeline.generateTitle(key, opening, config);
	await new Promise(setImmediate);
	const request = requests.at(-1);
	assert.deepEqual(request.messages, [{ role: "system", content: "Name the topic." },
		{ role: "user", content: "Question: What is two plus two?\n\nAnswer: Four." }]);
	assert.ok(!request.stream && !request.tools);
	assert.equal(timeline.entryTitle(key), key);
	assert.equal(await editor.reply(editor.addTurn({ prompt: "Continue." }), context), true);
	const before = JSON.parse(files.get(file));
	pending.resolve("  Addition of two small numbers explained  ");
	const title = await job;
	assert.equal(title, "Addition of two small numbers");
	before[0].title = title;
	assert.deepEqual(JSON.parse(files.get(file)), before);
	assert.equal(timeline.entryTitle(key), title);
	assert.deepEqual(JSON.parse(timeline.exportJSON(editor.turns, key)), before);
	assert.equal(await editor.reply(editor.addTurn({ prompt: "Again." }), context), true);
	assert.equal(editor.history.unsaved, false);
	assert.equal(requests.at(-1).messages[0].title, undefined);
	assert.equal(JSON.parse(files.get(file))[0].title, title);
	const again = session();
	await again.open(key);
	assert.equal(again.turns.length, 3);
	assert.equal(again.turns[0].systemMessage.title, undefined);
});

test("a delayed title cannot overwrite a retried first exchange", async () => {
	const pending = Promise.withResolvers();
	const { timeline, files, session } = fixture({ titleResponse: () => pending.promise });
	const key = await timeline.create();
	const config = { chatProvider: "api", apihost: "https://model.invalid", model: "example" };
	const context = { config, prepare() {} };
	const editor = session(timeline);
	await editor.open(key);
	const turn = editor.addTurn({ prompt: "First question" });
	assert.equal(await editor.reply(turn, context), true);
	const job = timeline.generateTitle(key, turn, config);
	assert.ok(editor.retryTurn(turn, { prompt: "Different question" }));
	assert.equal(await editor.reply(turn, context), true);
	pending.resolve("Old question");
	assert.equal(await job, undefined);
	assert.equal(JSON.parse(files.get("/Chat/" + key + ".json"))[0].title, undefined);
});

test("a manual rename survives a delayed generated title and subsequent messages", async () => {
	const pending = Promise.withResolvers();
	const { timeline, files, requests, session } = fixture({ titleResponse: () => pending.promise });
	const key = await timeline.create();
	const file = "/Chat/" + key + ".json";
	const config = { chatProvider: "api", apihost: "https://model.invalid", model: "example" };
	const context = { config, prepare() {} };
	const editor = session();
	await editor.open(key);
	const turn = editor.addTurn({ prompt: "First question" });
	assert.equal(await editor.reply(turn, context), true);
	const original = JSON.parse(files.get(file));
	const job = timeline.generateTitle(key, turn, config);
	const customTitle = "My own title with more than five words";
	await timeline.rename(key, "  " + customTitle + "  ");
	pending.resolve("Generated title");
	assert.equal(await job, customTitle);
	original[0].title = customTitle;
	assert.deepEqual(JSON.parse(files.get(file)), original);
	assert.equal(await editor.reply(editor.addTurn({ prompt: "Continue" }), context), true);
	assert.equal(requests.at(-1).messages[0].title, undefined);
	assert.equal(JSON.parse(files.get(file))[0].title, customTitle);
});

test("a renamed empty chat opens empty and keeps its name when its first prompt is saved", async () => {
	const { timeline, files, session } = fixture();
	const key = await timeline.create();
	await timeline.rename(key, "Reading list");
	const editor = session();
	await editor.open(key);
	assert.equal(editor.turns.length, 0);
	assert.equal(editor.history.readError, undefined);
	editor.addTurn({ prompt: "Suggest a book." });
	await editor.persist();
	assert.deepEqual(JSON.parse(files.get("/Chat/" + key + ".json")),
		[{ role: "user", content: "Suggest a book.", title: "Reading list" }]);
	await editor.open(key);
	assert.equal(editor.turns[0].prompt, "Suggest a book.");
});

test("deleting a chat removes only its file and a stale editor cannot recreate it", async () => {
	const { timeline, files, session } = fixture();
	const key = await timeline.create();
	const other = "/Chat/2020-01-01-00-00-00.json";
	files.set(other, "[]");
	await timeline.rename(key, "Delete this chat");
	const editor = session();
	await editor.open(key);
	await timeline.remove(key);
	assert.equal(timeline.entryTitle(key), key);
	assert.deepEqual(Array.from(files.keys()), [other]);
	editor.addTurn({ prompt: "Stale draft" });
	await editor.persist();
	assert.equal(editor.history.conflict, true);
	assert.deepEqual(Array.from(files.keys()), [other]);
});

test("history search matches all terms across the title and visible messages of one saved chat", async () => {
	const { timeline, files, session } = fixture();
	const key = "2020-01-01-00-00-00", other = "2020-01-01-00-00-01";
	files.set("/Chat/" + key + ".json", JSON.stringify([
		{ role: "system", content: "internal instructions", title: "Winter trips" },
		{ role: "user", content: [{ type: "text", text: "Can we visit MÜNCHEN?" }] },
		{ role: "assistant", content: "Take the overnight train." },
		{ role: "tool", tool_call_id: "call", content: "private tool output" }
	]));
	files.set("/Chat/" + other + ".json", JSON.stringify([{ role: "user", content: "München in winter" }]));
	await timeline.listEntries();
	assert.match(timeline.matchHistory(key, ["train", "münchen", "winter"]), /MÜNCHEN/);
	assert.equal(timeline.matchHistory(other, ["train", "münchen", "winter"]), undefined);
	assert.equal(timeline.matchHistory(key, ["winter", "trips"]), "");
	assert.equal(timeline.matchHistory(key, ["instructions"]), undefined);
	assert.equal(timeline.matchHistory(key, ["tool", "output"]), undefined);
	const editor = session(timeline);
	await editor.open(key);
	editor.addTurn({ prompt: "Check the timetable." });
	await editor.persist();
	assert.match(timeline.matchHistory(key, ["train", "timetable"]), /overnight train/);
	await timeline.remove(key);
	assert.equal(timeline.matchHistory(key, ["train"]), undefined);
});

test("a JSON export imports as a separate chat and can continue the same history", async () => {
	const { timeline, files, requests, session } = fixture();
	const original = "2020-01-01-00-00-00";
	const originalPath = "/Chat/" + original + ".json";
	const messages = [
		{ role: "system", content: "Be helpful.", title: "Travel plans" },
		{ role: "user", content: [{ type: "text", text: "Where should I go?" },
			{ type: "image_url", image_url: { url: "data:image/png;base64,QUJD" } }] },
		{ role: "assistant", content: "", tool_calls: [
			{ id: "old-call", type: "function", function: { name: "read_attachments", arguments: "{}" } }
		] },
		{ role: "tool", tool_call_id: "old-call",
			content: JSON.stringify([{ name: "trip.txt", mimeType: "text/plain", text: "I like train journeys." }]) },
		{ role: "assistant", content: "Take an overnight train." }
	];
	files.set(originalPath, JSON.stringify(messages));
	const editor = session(timeline);
	await editor.open(original);
	const exported = timeline.exportJSON(editor.turns, original);
	const key = await timeline.importJSON(exported, original + ".json");
	assert.notEqual(key, original);
	assert.match(key, /^\d{4}(?:-\d{2}){5}$/);
	const importedPath = "/Chat/" + key + ".json";
	assert.deepEqual(JSON.parse(files.get(importedPath)), messages);
	await timeline.listEntries();
	assert.equal(timeline.entryTitle(key), "Travel plans");
	await editor.open(key);
	assert.equal(editor.turns[0].attachments.length, 2);
	const turn = editor.addTurn({ prompt: "Which route?" });
	const config = { chatProvider: "api", apihost: "https://model.invalid", model: "example" };
	assert.equal(await editor.reply(turn, { config, prepare() {} }), true);
	assert.deepEqual(requests[0].messages.slice(1, -1), messages.slice(1));
	assert.deepEqual(JSON.parse(files.get(originalPath)), messages);
	assert.equal(requests[0].messages[0].title, undefined);
});

test("invalid JSON imports leave the timeline untouched", async () => {
	const { timeline, files } = fixture();
	for (const value of ["broken JSON", "[]", '{"messages":[]}', '[{"role":"user","content":42}]']) {
		await assert.rejects(timeline.importJSON(value, "chat.json"), /valid JSON export/);
	}
	assert.equal(files.size, 0);
});

test("a model override survives reopening and applies only to its chat and configured endpoint", async () => {
	const { timeline, requests, session, openTimeline } = fixture();
	const key = await timeline.create();
	const defaults = { chatProvider: "api", apihost: "https://model.invalid", model: "example" };
	const alternatives = await timeline.listChatApiModels(defaults, new AbortController().signal);
	assert.deepEqual(Array.from(alternatives), ["example", "other-model"]);
	await timeline.saveChatModel(key, { provider: "api", host: defaults.apihost, id: alternatives[1] });
	const reopened = openTimeline();
	await reopened.initialize();
	const selected = reopened.resolveChatModel(defaults, key);
	assert.equal(selected.model, "other-model");
	assert.equal(reopened.resolveChatModel(defaults, "another-chat"), defaults);
	const movedEndpoint = { ...defaults, apihost: "https://different.invalid" };
	assert.equal(reopened.resolveChatModel(movedEndpoint, key), movedEndpoint);
	const editor = session(reopened);
	await editor.open(key);
	const context = { config: selected, prepare() {} };
	assert.equal(await editor.reply(editor.addTurn({ prompt: "Try this model." }), context), true);
	assert.ok(requests.every(request => request.model === "other-model"));
	await reopened.saveChatModel(key, null);
	assert.equal(reopened.resolveChatModel(defaults, key), defaults);
});

test("chat follows worker priority with existing saved conversation choices", async () => {
	const { env, files, timeline, openTimeline } = fixture();
	const key = await timeline.create();
	const apihost = "https://model.invalid";
	const choice = { provider: "api", host: apihost, id: "other-model" };
	const settings = vm.runInContext("llmClient.createConfigStore(vfs)", env);
	files.set("/config.json", JSON.stringify({
		chatProvider: "api", apihost, model: "example",
		pages: { chatTimelineModels: { [key]: choice } }
	}));
	await timeline.initialize();
	const source = files.get("/config.json");
	const initial = await timeline.readModelConfig();
	assert.equal(files.get("/config.json"), source);
	assert.equal(timeline.resolveChatModel(initial, key).model, "example");

	await timeline.saveChatModel(key, choice, initial);
	const unrelatedSave = await settings.write({ thinking: false });
	assert.equal(timeline.resolveChatModel(unrelatedSave, key).model, "example");
	const changedDefault = await settings.write({ model: "new-default" });
	assert.equal(timeline.chatModelChoice(changedDefault, key), null);
	assert.equal(timeline.resolveChatModel(changedDefault, key).model, "new-default");
	const previousDefault = await settings.write({ model: "example" });
	assert.equal(timeline.chatModelChoice(previousDefault, key), null);

	await timeline.saveChatModel(key, choice, previousDefault);
	const reopened = openTimeline();
	await reopened.initialize();
	assert.equal(reopened.resolveChatModel(await reopened.readModelConfig(), key).model, "example");
});

function codingAgentFixture(env) {
	Object.assign(env, {
		location: { search: "" }, URLSearchParams,
		createBrowserClient() { return {}; },
		ProjectCatalog: class {},
		WorkspaceRunStore: class {}
	});
	vm.runInContext(fs.readFileSync(path.join(__dirname, "../docs/js/coding-agent-workspace.js"), "utf8"), env);
	return () => vm.runInContext("createCodingAgentWorkspace({})", env);
}

test("notebook requests append one summary prompt and retain earlier images, tool results and stopped replies", () => {
	const { env, timeline } = fixture();
	const coding = codingAgentFixture(env)();
	const image = { name: "sample.png", mimeType: "image/png", imageUrl: "data:image/png;base64,QUJD" };
	const call = { role: "assistant", content: "", tool_calls: [{ id: "c", type: "function",
		function: { name: "calculator", arguments: '{"formula":"6*7"}' } }] };
	const result = { role: "tool", tool_call_id: "c", content: "42" };
	const turns = [
		{ prompt: "First sample", attachments: [image], messages: [call, result, { role: "assistant", content: "42 grams" }] },
		{ prompt: "Second sample", attachments: [image], messages: [{ role: "assistant", content: "41 grams" }] },
		{ prompt: "What changed?", messages: [], draft: "One gram" }
	];
	const original = structuredClone(turns);
	const snapshot = { turns, config: { chatProvider: "api" }, project: "/Apps/Samples/", profile: "builder" };
	for (const source of [coding, timeline]) {
		const definition = vm.runInContext('new AgentDefinition("chat-summary", { ...defaultAgentDefinitions["chat-summary"], systemPrompt: "Write an essay." })', env);
		const messages = Array.from(source.notebookContext(snapshot, definition, {}));
		assert.equal(messages[0].content, "Write an essay.");
		assert.deepEqual(messages.filter(m => m.role === "user").map(m => Array.isArray(m.content)
			? m.content[1].image_url.url : m.content), [image.imageUrl, image.imageUrl, "What changed?", "Write the notebook entry for this conversation."]);
		assert.ok(messages.includes(call) && messages.includes(result));
		assert.equal(messages.at(-2).content, "One gram");
		assert.equal(messages.at(-1).role, "user");
		assert.deepEqual(turns, original);
	}
});

test("Coding Agent projects follow worker priority even with a legacy project selection", async () => {
	const { env, timeline, files } = fixture();
	const openAgent = codingAgentFixture(env);
	const settings = vm.runInContext("llmClient.createConfigStore(vfs)", env);
	const project = "/Projects/Weather/";
	const otherProject = "/Projects/Notes/";
	const apihost = "https://model.invalid";
	const agent = openAgent();
	await agent.initialize();
	await timeline.initialize();
	await settings.write({ chatProvider: "api", apihost, model: "example" });
	const initial = await agent.readModelConfig();
	assert.equal(agent.resolveChatModel(initial, project).model, "example");

	const alternatives = await agent.listChatApiModels(initial, new AbortController().signal);
	assert.deepEqual(Array.from(alternatives), ["example", "other-model"]);
	await agent.saveChatModel(project, { provider: "api", host: apihost, id: "other-model" });
	await settings.write({ model: "new-default" });
	const reopened = openAgent();
	await reopened.initialize();
	const latest = await reopened.readModelConfig();
	assert.equal(reopened.resolveChatModel(latest, project).model, "new-default");
	assert.equal(reopened.resolveChatModel(latest, otherProject).model, "new-default");
	assert.equal(timeline.resolveChatModel(latest, project).model, "new-default");
	assert.equal(reopened.resolveChatModel({ ...latest, apihost: "https://other.invalid" }, project).model, "new-default");

	await reopened.saveChatModel(project, null);
	assert.equal(reopened.resolveChatModel(latest, project).model, "new-default");
	assert.deepEqual(JSON.parse(files.get("/config.json")).pages.codingAgentModels, {});
});

test("selecting a browser model keeps the configured WASM fallback", async () => {
	const browserBackend = {
		models: [
			{ id: "primary", label: "Primary", device: "webgpu" },
			{ id: "fallback", label: "Fallback", device: "wasm" }
		],
		localConfig: config => ({ chatLocalFallback: config.chatLocalFallback })
	};
	const { timeline } = fixture({ browserBackend });
	const key = await timeline.create();
	const [model] = timeline.browserChatModels();
	assert.equal(timeline.browserChatModels().length, 1);
	await timeline.saveChatModel(key, model.choice);
	const defaults = { chatProvider: "api", model: "example", chatLocalFallback: "fallback" };
	const selected = timeline.resolveChatModel(defaults, key);
	assert.equal(selected.chatProvider, "browser");
	assert.equal(selected.chatLocalPrimary, "primary");
	assert.equal(selected.chatLocalFallback, "fallback");
	assert.equal(defaults.chatProvider, "api");
});

test("the shared browser worker finishes the title before generating a queued reply", async () => {
	const pending = Promise.withResolvers(), calls = [];
	const browserBackend = {
		async generate({ stream, messages, cacheConversation }) {
			assert.equal(cacheConversation, stream ? undefined : false);
			calls.push(messages.at(-1).content);
			const content = stream ? "Reply" : await pending.promise;
			return { message: { role: "assistant", content }, finishReason: "stop" };
		}
	};
	const { timeline, session } = fixture({ browserBackend });
	const key = await timeline.create();
	const editor = session(timeline);
	await editor.open(key);
	const config = { chatProvider: "browser", chatLocalPrimary: "local" };
	const context = { config, prepare() {} };
	const first = editor.addTurn({ prompt: "First" });
	assert.equal(await editor.reply(first, context), true, first.note);
	const title = timeline.generateTitle(key, first, config);
	const second = editor.addTurn({ prompt: "Second" });
	const reply = editor.reply(second, context);
	await new Promise(setImmediate);
	assert.deepEqual(calls, ["First", "Question: First\n\nAnswer: Reply"]);
	pending.resolve("Local chat");
	assert.equal(await title, "Local chat");
	assert.equal(await reply, true, second.note);
	assert.equal(calls.at(-1), "Second");
});

test("simultaneous new chats reserve distinct seconds and list newest first", async () => {
	const { timeline, files } = fixture();
	const keys = await Promise.all([timeline.create(), timeline.create()]);
	assert.notEqual(keys[0], keys[1]);
	files.set("/Chat/unrelated.json", "{}");
	files.set("/Chat/archive/2026-01-02-03-04-05.json", "[]");
	assert.deepEqual(Array.from((await timeline.listEntries()).paths), keys.sort().reverse());
	for (const key of keys) assert.equal(files.get("/Chat/" + key + ".json"), "[]");
});

test("retrying an edited prompt sends explicit object schemas for every Chat tool", async () => {
	const { timeline, requests, session } = fixture();
	const chat = session();
	await chat.open(await timeline.create());
	const context = { config: { chatProvider: "api", apihost: "https://model.invalid", model: "example" }, prepare() {} };
	const turn = chat.addTurn({ prompt: "Calculate the sum." });
	assert.equal(await chat.reply(turn, context), true, turn.note);
	assert.ok(chat.retryTurn(turn, { prompt: "What time is it?" }));
	assert.equal(await chat.reply(turn, context), true, turn.note);
	const { messages, tools } = requests.at(-1);
	assert.deepEqual(messages.map(message => message.role), ["system", "user"]);
	assert.equal(messages.at(-1).content, "What time is it?");
	assert.deepEqual(tools.find(tool => tool.function.name === "get_datetime").function.parameters,
		{ type: "object", properties: {}, additionalProperties: false });
	for (const { function: fn } of tools) {
		assert.equal(fn.parameters.type, "object", fn.name);
		assert.equal(Object.prototype.toString.call(fn.parameters.properties), "[object Object]", fn.name);
	}
});

test("OpenAI GPT-6.2 Sol chats with reasoning on Chat Completions when tool settings and history are present", async () => {
	const { files, timeline, requests, session, env } = fixture({
		completeChat(url, payload) {
			assert.equal(url, "https://api.openai.com/v1/chat/completions");
			assert.equal(payload.tools, undefined);
			assert.equal(payload.tool_choice, undefined);
			if (payload.reasoning_effort === "none") {
				return Response.json({ error: { message: "Unsupported value: 'reasoning_effort' does not support 'none' with this model. Supported values are: 'low', 'high'." } }, { status: 400 });
			}
			assert.equal(payload.reasoning_effort, "low");
			return Response.json({ choices: [{ message: { role: "assistant", content: "Reply." }, finish_reason: "stop" }] });
		}
	});
	const key = await timeline.create();
	files.set("/Chat/" + key + ".json", JSON.stringify([
		{ role: "user", content: "Calculate 2 + 2." },
		{ role: "assistant", content: "", tool_calls: [{ id: "calc", type: "function", function: { name: "calculator", arguments: "{}" } }] },
		{ role: "tool", tool_call_id: "calc", content: "4" },
		{ role: "assistant", content: "", tool_calls: [{ id: "experts", type: "function",
			function: { name: "ask_experts", arguments: '{"prompt":"Check the calculation."}' } }] },
		{ role: "tool", tool_call_id: "experts", content: '[{"model":"checker","answer":"Confirmed."}]' },
		{ role: "assistant", content: "Four." }
	]));
	const configStore = vm.runInContext("llmClient.createConfigStore(vfs)", env);
	const target = { chatProvider: "api", apihost: "https://api.openai.com", model: "gpt-6.2-sol" };
	const settings = env.llmClient.reasoningSetting(target, "none");
	const config = await configStore.write({ ...target, ...settings, toolAvailability: { chat: { calculator: true } } });
	const chat = session();
	await chat.open(key);
	const turn = chat.addTurn({ prompt: "Explain the previous answer." });
	assert.equal(await chat.reply(turn, { config, prepare() {} }), true, turn.note);
	assert.deepEqual(requests.map(payload => payload.reasoning_effort), ["none", "low"]);
	assert.deepEqual(requests[1].messages.map(({ role }) => role), ["system", "user", "user", "assistant", "user"]);
	assert.match(requests[1].messages[2].content, /ask_experts.*\n.*Confirmed\./);
	assert.equal(requests[1].messages[3].content, "Four.");
	assert.ok(JSON.parse(files.get("/Chat/" + key + ".json")).some(message => message.role === "tool"));
	assert.equal(env.llmClient.modelReasoning(await configStore.read()), "low");
});

test("Ollama reasoning streams separately and is saved for display without entering the next prompt", async () => {
	const { timeline, requests, session, env } = fixture({
		completeChat(url, payload) {
			assert.equal(url, "http://localhost:11434/v1/chat/completions");
			assert.equal(payload.reasoning_effort, "low");
			const chunks = [
				{ delta: { reasoning: "First, " } },
				{ delta: { reasoning: "check the inputs." } },
				{ delta: { content: "Result." }, finish_reason: "stop" }
			];
			const stream = chunks.map(chunk => "data: " + JSON.stringify({ model: "served-model-v2", choices: [chunk] }) + "\n\n").join("");
			return new Response(stream + "data: [DONE]\n\n", { headers: { "Content-Type": "text/event-stream" } });
		}
	});
	const key = await timeline.create();
	const chat = session();
	await chat.open(key);
	const config = { chatProvider: "api", apihost: "http://localhost:11434", model: "local-model", thinking: true };
	const reasoning = [], answer = [];
	const turn = chat.addTurn({ prompt: "Check the inputs." });
	assert.equal(await chat.reply(turn, { config, prepare() {} }, {
		onReasoning: chunk => reasoning.push(chunk), onToken: draft => answer.push(draft)
	}), true, turn.note);
	assert.deepEqual(reasoning, ["First, ", "check the inputs."]);
	assert.deepEqual(answer, ["Result."]);
	const reopened = session();
	await reopened.open(key);
	const store = env.ConversationStore;
	assert.equal(store.reasoningText(reopened.turns[0]), "First, check the inputs.");
	assert.equal(store.replyMarkdown(reopened.turns[0]), "Result.");
	assert.equal(reopened.turns[0].messages.at(-1).model, "served-model-v2");
	const followUp = reopened.addTurn({ prompt: "Continue." });
	assert.equal(await reopened.reply(followUp, { config, prepare() {} }), true, followUp.note);
	assert.ok(requests.at(-1).messages.some(message => message.content === "Result."));
	assert.ok(requests.at(-1).messages.every(message => !Object.hasOwn(message, "reasoningText") && !Object.hasOwn(message, "model")));
});

test("ask_experts gathers idle experts concurrently and returns their independent answers to the caller", { timeout: 5000 }, async () => {
	const prompt = "What trade-offs do you see?";
	const browserStarted = Promise.withResolvers(), apiStarted = Promise.withResolvers();
	const answer = content => ({ role: "assistant", content });
	const response = (message, model) => Response.json({ model, choices: [{ message,
		finish_reason: message.tool_calls ? "tool_calls" : "stop" }] });
	const calc = { id: "calc", type: "function", function: { name: "calculator", arguments: '{"formula":"2+2"}' } };
	const consult = { id: "expert_panel", type: "function", function: { name: "ask_experts", arguments: JSON.stringify({ prompt }) } };
	let browserHistory, apiHistory, panelResult;
	const progress = [];
	const { env, timeline, session, files, requests } = fixture({
		browserBackend: {
			localConfig: ({ chatLocalPrimary }) => ({ chatLocalPrimary }),
			async generate({ messages, tools, onProgress }) {
				onProgress({ loaded: 3, total: 4 });
				onProgress({ ready: true });
				browserHistory = structuredClone(messages);
				assert.equal(tools, undefined);
				browserStarted.resolve();
				await apiStarted.promise;
				return { model: "local-fallback", message: answer("Browser opinion") };
			}
		},
		async completeChat(url, body) {
			if (body.model === "coordinator") {
				if (!body.messages.some(message => message.tool_call_id === "expert_panel")) {
					assert.ok(body.tools.some(tool => tool.function.name === "ask_experts"));
					return response({ ...answer("I will ask the team."), tool_calls: [calc, consult] });
				}
				panelResult = JSON.parse(body.messages.at(-1).content);
				return response(answer("Evaluation from the caller."));
			}
			assert.equal(body.tools, undefined);
			if (body.model === "failed-expert") return new Response("Offline", { status: 503 });
			assert.equal(body.model, "api-expert");
			apiHistory = body.messages;
			apiStarted.resolve();
			await browserStarted.promise;
			return response(answer("API opinion"), "api-served-version");
		}
	});
	const api = model => ({ chatProvider: "api", model, apihost: "https://model.invalid" });
	const models = [api("coordinator"), { ...api("api-expert"), expert: true }, { ...api("held"), expert: true },
		{ chatProvider: "browser", chatLocalPrimary: "local", expert: true }, { ...api("failed-expert"), expert: true }];
	files.set("/config.json", JSON.stringify({ ...models[0], defaultWorker: "team", workers: { team: { models } },
		agents: { toolAvailability: { chat: { ask_experts: true } } } }));
	putDefinition(files, "chat", { useCase: "chat", systemPrompt: "Coordinator only." });
	putDefinition(files, "expert", { useCase: "expert", systemPrompt: "Independent review." });
	const config = await timeline.readModelConfig();
	const worker = env.llmClient.configuredWorker(config);
	const held = await env.llmClient.reserveModelFromWorker({ ...worker, reload: undefined, models: [models[2]] });
	try {
		const editor = session(timeline);
		await editor.open(await timeline.create());
		const turn = editor.addTurn({ prompt: "Compare the approaches." });
		assert.equal(await editor.reply(turn, { config, prepare() {}, onPanelProgress: state => progress.push(structuredClone(state)) }), true, turn.note);
		assert.ok(progress.some(state => state[2].state === "downloading" && state[2].percent === 75));
		assert.deepEqual(progress.at(-1).map(expert => expert.state), ["answered", "skipped", "answered", "failed"]);
		assert.deepEqual(apiHistory, browserHistory);
		assert.equal(apiHistory[0].role, "system");
		assert.match(apiHistory[0].content, /^Independent review\./);
		assert.doesNotMatch(apiHistory[0].content, /Coordinator only/);
		assert.match(requests.filter(body => body.model === "coordinator").at(-1).messages[0].content, /^Coordinator only\./);
		assert.deepEqual(apiHistory.slice(1), [{ role: "user", content: turn.prompt },
			{ role: "assistant", content: "I will ask the team.", tool_calls: [calc] },
			{ role: "tool", tool_call_id: "calc", content: "4" }, { role: "user", content: prompt } ]);
		assert.deepEqual(panelResult, [{ model: "api-served-version", answer: "API opinion" },
			{ model: "local-fallback", answer: "Browser opinion" }, { model: "failed-expert", error: "HTTP 503" }]);
		assert.equal(turn.messages.at(-1).content, "Evaluation from the caller.");
		assert.equal(requests.filter(body => body.model === "coordinator").length, 2);
		assert.ok(requests.every(body => body.model !== "held"));
		assert.deepEqual(Array.from(await env.llmClient.busyModelKeys(worker)), [env.llmClient.modelKey(models[2])]);
		// Recheck the team size before dispatch, even if an earlier turn had enough experts.
		models.forEach(model => { model.expert = model.model === "held"; });
		files.set("/config.json", JSON.stringify({ ...models[0], defaultWorker: "team", workers: { team: { models } } }));
		await assert.rejects(env.llmClient.create().consultExperts({ config, messages: apiHistory, signal: new AbortController().signal }), /at least two/);
	} finally { held.release(); }
});

test("the Expert Panel button applies the saved Expert definition to each consultation exactly once", async () => {
	const { files, requests, session, timeline } = fixture({ completeChat() {
		return Response.json({ choices: [{ message: { role: "assistant", content: "Assessment." }, finish_reason: "stop" }] });
	} });
	const models = ["coordinator", "one", "two"].map(model => ({ chatProvider: "api", apihost: "https://model.invalid",
		model, expert: model !== "coordinator" }));
	files.set("/config.json", JSON.stringify({ ...models[0], workers: { default: { models } } }));
	putDefinition(files, "chat", { useCase: "chat", systemPrompt: "Summarize." });
	putDefinition(files, "expert", { useCase: "expert", systemPrompt: "Assess independently." });
	const editor = session();
	await editor.open(await timeline.create());
	const turn = editor.addTurn({ prompt: "the plan" });
	const config = await timeline.readModelConfig();
	assert.equal(await editor.reply(turn, { config, expertPanel: true, prepare() {} }), true, turn.note);
	assert.deepEqual(requests.map(request => request.model).sort(), ["coordinator", "one", "two"]);
	for (const request of requests) {
		const expert = request.model !== "coordinator";
		assert.match(request.messages[0].content, expert ? /^Assess independently\./ : /^Summarize\./);
		if (expert) assert.equal(request.tools, undefined);
		assert.deepEqual(request.messages.filter(message => message.role === "user").map(message => message.content),
			[turn.prompt]);
	}
});

test("stopping an expert panel aborts each active completion and frees its slot", { timeout: 5000 }, async () => {
	const started = Promise.withResolvers();
	const running = new Set();
	const { env, timeline, files } = fixture({ browserBackend: {
		localConfig: ({ chatLocalPrimary }) => ({ chatLocalPrimary }),
		async generate({ signal, model }) {
			running.add(model);
			if (running.size === 2) started.resolve();
			try { await new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true })); }
			finally { running.delete(model); }
		}
	} });
	const models = ["one", "two"].map(chatLocalPrimary => ({ chatProvider: "browser", chatLocalPrimary, expert: true }));
	files.set("/config.json", JSON.stringify({ ...models[0], defaultWorker: "team", workers: { team: { models } } }));
	const config = await timeline.readModelConfig();
	const worker = env.llmClient.configuredWorker(config);
	const stop = new AbortController();
	const consult = env.llmClient.create().consultExperts({ config, signal: stop.signal, messages: [{ role: "user", content: "Question" }] });
	await started.promise;
	assert.equal((await env.llmClient.busyModelKeys(worker)).length, 2);
	stop.abort();
	await assert.rejects(consult, { name: "AbortError" });
	assert.equal(running.size, 0);
	assert.equal((await env.llmClient.busyModelKeys(worker)).length, 0);
});
