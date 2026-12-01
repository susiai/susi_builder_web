"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");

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
	for (const name of ["llm-client", "workspace-config-store", "system-prompt-settings", "page-settings", "tool-registry", "workstation-tools", "agent-settings",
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
			// The MCP settings page can change a grant while a model reply is running.
			const mcp = vm.runInContext("susiMcp", env);
			const [server] = await mcp.read(env.vfs);
			await mcp.select(env.vfs, server, [alias], false, "chat");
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

test("MCP discovery grants all profiles per new tool and preserves individual selections on refresh", async () => {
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
	assert.deepEqual(Array.from(listed.tools, tool => [...tool.profiles]), [profiles, profiles]);
	const [search, read] = listed.tools.map(tool => tool.alias);
	const session = mcp.forAgent(vfs, "planner", JSON.parse(files.get("/config.json")));
	await mcp.select(vfs, listed, [search], false, "planner");
	await mcp.select(vfs, listed, [read], false, "chat");
	await assert.rejects(session.call(search, {}, { signal }), /no longer enabled/);
	const stillAdvertised = await session.filterTools(session.tools);
	assert.ok(stillAdvertised.some(tool => tool.function.name === read));
	names.push("latest");
	const { servers: [refreshed] } = await mcp.discover(vfs, listed, signal);
	assert.deepEqual(Array.from(refreshed.tools, tool => [...tool.profiles]), [["builder", "chat"], ["builder", "planner"], profiles]);
	assert.deepEqual(Array.from(refreshed.tools.slice(0, 2), tool => tool.alias), [search, read]);
	const config = JSON.parse(files.get("/config.json"));
	for (const profile of profiles) {
		const aliases = mcp.forAgent(vfs, profile, config).tools.map(tool => tool.function.name);
		assert.equal(aliases.includes(search), profile !== "planner");
		assert.equal(aliases.includes(read), profile !== "chat");
		assert.ok(aliases.includes(refreshed.tools[2].alias));
		assert.ok(aliases.includes(config.mcpServers[1].tools[0].alias));
	}
	const listedAliases = refreshed.tools.map(tool => tool.alias);
	await mcp.select(vfs, refreshed, listedAliases, false);
	const { servers: [cleared] } = await mcp.discover(vfs, refreshed, signal);
	assert.ok(cleared.tools.every(tool => tool.profiles.length === 0));
	await mcp.select(vfs, cleared, [search], true, "planner");
	const [saved] = await mcp.read(vfs);
	assert.deepEqual(Array.from(saved.tools, tool => [...tool.profiles]), [["planner"], [], []]);
});

test("system prompt edits migrate legacy settings independently of inference configuration", async () => {
	const { files, env } = fixture();
	const configPath = "/config.json";
	files.set(configPath, JSON.stringify({ apihost: "invalid model host", systemprompt: "",
		chatTitlePrompt: "Name the chat.", studioFilePrompt: "Review <file>.", studioMarkedPrompt: "Edit <marked>." }));
	const settings = vm.runInContext("systemPromptSettings", env);
	const store = vm.runInContext("new WorkspaceConfigStore(vfs)", env);
	const initial = settings.resolve(await store.read());
	assert.equal(initial.chat, "");
	assert.equal(initial.chatTitle, "Name the chat.");
	assert.equal(initial.chatSummary, settings.defaults.chatSummary);
	await settings.save(store, { chatTitle: "Create a short title." }, initial);
	await settings.save(store, { studioFile: "Explain <file>." }, initial);
	await settings.save(store, { chatSummary: "Summarize the full conversation with examples." }, initial);
	await assert.rejects(settings.save(store, { chatTitle: "Stale edit." }, initial), /changed in another page/);
	await assert.rejects(settings.save(store, { chatSummary: "Stale summary edit." }, initial), /changed in another page/);
	assert.deepEqual(JSON.parse(files.get(configPath)), {
		apihost: "invalid model host",
		systemPrompts: { chat: "", chatTitle: "Create a short title.", studioFile: "Explain <file>.", studioMarked: "Edit <marked>.",
			chatSummary: "Summarize the full conversation with examples." }
	});
	const inference = vm.runInContext("llmClient.normalizeConfig({systemprompt: 'Legacy', systemPrompts: {chat: 'Custom'}})", env);
	assert.ok(!Object.hasOwn(inference, "systemprompt") && !Object.hasOwn(inference, "systemPrompts"));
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
	assert.deepEqual(saved, [...requests[1].messages, { role: "assistant", content: "Four." }]);
	const second = session();
	await second.open(key);
	assert.deepEqual(JSON.parse(timeline.exportJSON(second.turns)), saved);
	assert.ok(second.turns[0].attachments.some(f => f.text === document.text));
	assert.equal(await second.reply(second.addTurn({ prompt: "Continue" }), context), true);
	assert.deepEqual(requests[2].messages, [...saved, { role: "user", content: "Continue" }]);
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

test("a new workspace model takes precedence over earlier chat overrides", async () => {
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
	const initial = await timeline.readModelConfig();
	assert.equal(timeline.resolveChatModel(initial, key).model, "example");

	await timeline.saveChatModel(key, choice, initial);
	const unrelatedSave = await settings.write({ thinking: false });
	assert.equal(timeline.resolveChatModel(unrelatedSave, key).model, "other-model");
	const changedDefault = await settings.write({ model: "new-default" });
	assert.equal(timeline.chatModelChoice(changedDefault, key), null);
	assert.equal(timeline.resolveChatModel(changedDefault, key).model, "new-default");
	const previousDefault = await settings.write({ model: "example" });
	assert.equal(timeline.chatModelChoice(previousDefault, key), null);

	await timeline.saveChatModel(key, choice, previousDefault);
	const reopened = openTimeline();
	await reopened.initialize();
	assert.equal(reopened.resolveChatModel(await reopened.readModelConfig(), key).model, "other-model");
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
		const messages = Array.from(source.notebookContext(snapshot, { chatSummary: "Write an essay." }, {}));
		assert.deepEqual(messages.filter(m => m.role === "user").map(m => Array.isArray(m.content)
			? m.content[1].image_url.url : m.content), [image.imageUrl, image.imageUrl, "What changed?", "Write an essay."]);
		assert.ok(messages.includes(call) && messages.includes(result));
		assert.equal(messages.at(-2).content, "One gram");
		assert.equal(messages.at(-1).role, "user");
		assert.deepEqual(turns, original);
	}
});

test("Coding Agent projects follow Models unless they have their own model selection", async () => {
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
	assert.equal(reopened.resolveChatModel(latest, project).model, "other-model");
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
	assert.deepEqual(requests[1].messages.map(({ role }) => role), ["system", "user", "assistant", "user"]);
	assert.equal(requests[1].messages[2].content, "Four.");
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
			const stream = chunks.map(chunk => "data: " + JSON.stringify({ choices: [chunk] }) + "\n\n").join("");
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
	const followUp = reopened.addTurn({ prompt: "Continue." });
	assert.equal(await reopened.reply(followUp, { config, prepare() {} }), true, followUp.note);
	assert.ok(requests.at(-1).messages.some(message => message.content === "Result."));
	assert.ok(requests.at(-1).messages.every(message => !Object.hasOwn(message, "reasoningText")));
});
