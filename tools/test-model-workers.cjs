"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const { test } = require("node:test");
const { pathToFileURL } = require("node:url");
let chromium;
try { ({ chromium } = require("playwright")); } catch (error) { if (error.code !== "MODULE_NOT_FOUND") throw error; }

test("worker edits persist and overlapping completions reserve the first idle model across tabs", { skip: !chromium }, async t => {
	const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ["--disable-gpu"] });
	t.after(() => browser.close());
	const context = await browser.newContext();
	const page = await context.newPage();
	const url = pathToFileURL(path.resolve(__dirname, "../docs/configuration_chat_models.html")).href;
	const endpoint = "http://localhost:11434";
	const requests = [];
	const release = Promise.withResolvers();
	await context.route(endpoint + "/**", async route => {
		const request = route.request();
		if (request.url().endsWith("/chat/completions")) {
			requests.push(request.postDataJSON().model);
			if (requests.length === 1) await release.promise;
			return route.fulfill({ json: { choices: [{ message: { role: "assistant", content: "OK" }, finish_reason: "stop" }] } });
		}
		return route.fulfill({ json: { data: [{ id: "local-api" }] } });
	});
	await page.goto(url);
	const rows = page.locator("#worker-models li");
	const expert = row => row.getByRole("checkbox", { name: "Expert", exact: true });
	await rows.first().waitFor();
	assert.equal(await rows.count(), 1);
	assert.equal(await expert(rows.first()).isChecked(), false);
	assert.match(await rows.first().innerText(), /Browser.*lfm3/);
	await page.locator('input[name="chatLocalPrimary"][value="qwen3.5-0.8b-webgpu"]').check();
	assert.equal(await rows.count(), 1);
	await page.getByRole("button", { name: "Add to worker", exact: true }).click();
	await rows.nth(1).waitFor();
	assert.match(await rows.first().innerText(), /qwen3.5/);
	await expert(rows.first()).check();
	await page.getByRole("radio", { name: "API endpoint", exact: true }).check();
	await page.getByRole("radio", { name: "local-api", exact: true }).check();
	await page.getByRole("button", { name: "Add to worker", exact: true }).click();
	await rows.nth(2).waitFor();
	assert.match(await rows.first().innerText(), /local-api/);
	assert.equal(await expert(rows.first()).isChecked(), false);
	await expert(rows.first()).check();
	await page.getByRole("button", { name: "Add to worker", exact: true }).click();
	assert.equal(await expert(rows.first()).isChecked(), true);
	await rows.first().locator('[data-action="down"]').click();
	await rows.nth(1).filter({ hasText: "local-api" }).waitFor();
	assert.equal(await expert(rows.nth(1)).isChecked(), true);
	await rows.nth(1).locator('[data-action="up"]').click();
	await rows.first().filter({ hasText: "local-api" }).waitFor();
	await page.reload();
	await rows.nth(2).waitFor();
	assert.equal(await expert(rows.first()).isChecked(), true);
	assert.equal(await expert(rows.nth(1)).isChecked(), true);
	assert.equal(await expert(rows.last()).isChecked(), false);
	await expert(rows.first()).uncheck();
	page.once("dialog", dialog => dialog.dismiss());
	await rows.last().locator('[data-action="remove"]').click();
	assert.equal(await rows.count(), 3);
	page.once("dialog", dialog => dialog.accept());
	await rows.last().locator('[data-action="remove"]').click();
	await rows.nth(2).waitFor({ state: "detached" });

	const other = await context.newPage();
	await other.goto(url);
	await other.locator("#worker-models li").first().waitFor();
	assert.equal(await expert(other.locator("#worker-models li").first()).isChecked(), false);
	const start = () => {
		window.reply = (async () => {
			const config = await readLLMConfig();
			const client = llmClient.create({ browserBackend: { async generate(options) {
				return { model: options.model, message: { role: "assistant", content: "Browser test reply" } };
			} } });
			return client.completeChat({ ...llmClient.requestOptions(config), messages: [{ role: "user", content: "Hello" }] });
		})();
	};
	await other.evaluate(start);
	await rows.first().locator("small").filter({ hasText: "busy" }).waitFor();
	await page.evaluate(start);
	assert.equal((await page.evaluate(() => window.reply)).message.model, "qwen3.5-0.8b-webgpu");
	release.resolve();
	assert.equal((await other.evaluate(() => window.reply)).message.model, "local-api");
	await rows.first().locator("small").filter({ hasText: "idle" }).waitFor();
	await page.evaluate(start);
	assert.equal((await page.evaluate(() => window.reply)).model, "local-api");
	assert.deepEqual(requests, ["local-api", "local-api"]);
});

test("Chat displays the answering model under each reply and keeps the labels after reopening", { skip: !chromium }, async t => {
	const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
	t.after(() => browser.close());
	const page = await browser.newPage();
	const docs = name => pathToFileURL(path.resolve(__dirname, "../docs", name)).href;
	const endpoint = "http://localhost:11434";
	const requests = [];
	await page.route(endpoint + "/**", route => {
		if (!route.request().url().endsWith("/chat/completions")) return route.fulfill({ json: { data: [] } });
		const body = route.request().postDataJSON();
		if (body.stream) requests.push(body);
		const first = body.model === "router-alias";
		const answer = first ? "First reply." : "Second reply.";
		const content = body.stream ? answer : "Two replies";
		return route.fulfill({ json: { ...(first && { model: "served-version" }),
			choices: [{ message: { role: "assistant", content }, finish_reason: "stop" }] } });
	});
	const configure = model => page.evaluate(async ({ model, endpoint }) => {
		const store = llmClient.createConfigStore(await window.vfsReady);
		await store.write({ chatProvider: "api", apihost: endpoint, model, workerEdit: { action: "add" } });
	}, { model, endpoint });
	await page.goto(docs("configuration_chat_models.html"));
	await configure("router-alias");
	await page.goto(docs("chat.html"));
	const send = async text => {
		await page.locator("#chat-input").fill(text);
		await page.locator("#chat-send").click();
	};
	const labels = page.locator(".chat-reply-model");
	await send("First question");
	await labels.filter({ hasText: "served-version" }).waitFor();
	await configure("second-model");
	await send("Second question");
	await labels.filter({ hasText: "second-model" }).waitFor();
	const answers = () => labels.evaluateAll(items => items.map(el => [el.previousElementSibling.textContent.trim(), el.textContent]));
	const expected = [["First reply.", "Model · served-version"], ["Second reply.", "Model · second-model"]];
	assert.deepEqual(await answers(), expected);
	assert.ok(requests.at(-1).messages.some(message => message.content === "First reply."));
	assert.ok(requests.at(-1).messages.every(message => !Object.hasOwn(message, "model")));
	await page.reload();
	await labels.nth(1).waitFor();
	assert.deepEqual(await answers(), expected);
});

test("reservations wait, release on failure and abort, and keep workers independent", async () => {
	const fs = require("node:fs");
	const vm = require("node:vm");
	const env = vm.createContext({ URL, performance, setTimeout, clearTimeout, AbortController, DOMException });
	vm.runInContext(fs.readFileSync(path.resolve(__dirname, "../docs/js/llm-client.js"), "utf8"), env);
	const { create, reserveModelFromWorker, busyModelKeys, modelKey } = env.llmClient;
	const model = { chatProvider: "browser", chatLocalPrimary: "test-model" };
	const worker = { name: "default", scope: "workspace", models: [model] };
	const other = { ...worker, name: "other" };
	const lease = await reserveModelFromWorker(worker);
	assert.equal(lease.worker, worker);
	assert.equal(lease.status, "busy");
	const separate = await reserveModelFromWorker(other);
	separate.release();
	const cancel = new AbortController();
	const waiting = reserveModelFromWorker(worker, cancel.signal);
	cancel.abort();
	await assert.rejects(waiting, { name: "AbortError" });
	assert.deepEqual(Array.from(await busyModelKeys(worker)), [modelKey(model)]);
	const client = create({ browserBackend: { async generate() { throw new Error("model failed"); } } });
	const next = reserveModelFromWorker(worker);
	await assert.rejects(client.completeChat({ reservation: lease, messages: [] }), /model failed/);
	assert.equal(lease.status, "idle");
	const resumed = await next;
	const aborted = new AbortController();
	aborted.abort();
	await assert.rejects(client.streamChat({ reservation: resumed, signal: aborted.signal }), { name: "AbortError" });
	assert.equal(resumed.status, "idle");
	assert.deepEqual(Array.from(await busyModelKeys(worker)), []);
	await assert.rejects(reserveModelFromWorker({ ...worker, models: [] }), /Add a model/);
});

test("API fallback uses the reserved endpoint's credentials and priority edits preserve other workers", async () => {
	const fs = require("node:fs");
	const vm = require("node:vm");
	const preferred = { chatProvider: "api", apihost: "https://first.example", model: "shared-id" };
	const secondary = { ...preferred, apihost: "https://second.example" };
	const spare = { models: [secondary] };
	let source = JSON.stringify({ ...preferred, defaultWorker: "team", workers: { team: { models: [preferred, secondary] }, spare } });
	const sent = [];
	const env = vm.createContext({ URL, performance, AbortController, setTimeout, clearTimeout, TextDecoder,
		async fetch(url, { headers }) {
			sent.push([new URL(url).origin, headers.Authorization]);
			return Response.json({ choices: [{ message: { role: "assistant", content: "OK" }, finish_reason: "stop" }] });
		} });
	for (const script of ["workspace-config-store", "llm-client"]) {
		vm.runInContext(fs.readFileSync(path.resolve(__dirname, "../docs/js/" + script + ".js"), "utf8"), env);
	}
	const { create, createConfigStore, requestOptions, reserveModelFromWorker, configuredWorker, modelKey } = env.llmClient;
	const store = createConfigStore({ getasync: async () => source, async update(_, edit) { return source = edit(source); } });
	const config = await store.read();
	const busy = await reserveModelFromWorker(configuredWorker(config));
	const client = create({ readApiKey: async host => host === secondary.apihost ? "secondary-key" : "first-key" });
	const options = { ...requestOptions(config), apiKey: "first-key", messages: [{ role: "user", content: "Hello" }] };
	try { await client.completeChat(options); } finally { busy.release(); }
	await client.completeChat(options);
	assert.deepEqual(sent, [[secondary.apihost, "Bearer secondary-key"], [preferred.apihost, "Bearer first-key"]]);
	await store.write({ workerEdit: { action: "down", key: modelKey(preferred) } });
	await client.completeChat(options);
	assert.equal(sent.at(-1)[0], secondary.apihost);
	assert.deepEqual(JSON.parse(source).workers.spare, spare);
});

for (const [chatPage, label] of [["chat", "Chat"], ["app_build_codingagent", "Coding Agent"]]) {
	test(label + " can start an Expert Panel with its profile switch off", { skip: !chromium }, t => exerciseExpertPanel(t, chatPage));
}

async function exerciseExpertPanel(t, chatPage) {
	const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
	t.after(() => browser.close());
	const page = await browser.newPage();
	const open = name => page.goto(pathToFileURL(path.resolve(__dirname, "../docs", name + ".html")).href);
	const endpoint = "http://localhost:11434";
	const profile = chatPage === "chat" ? "chat" : "builder";
	const panelSwitch = page.getByRole("checkbox", { name: "Enable ask_experts for " + profile });
	const add = model => page.evaluate(async ({ model, endpoint }) => {
		const store = llmClient.createConfigStore(await window.vfsReady);
		const config = await store.write({ chatProvider: "api", apihost: endpoint, model, workerEdit: { action: "add" } });
		if (model !== "coordinator") await store.write({ workerEdit: {
			action: "expert", expert: true, key: llmClient.modelKey(llmClient.configuredWorker(config).models[0]) } });
	}, { model, endpoint });
	const experts = [], rounds = [];
	const bothStarted = Promise.withResolvers();
	const finishFirst = Promise.withResolvers(), finishSecond = Promise.withResolvers();
	await page.route(endpoint + "/**", async route => {
		if (!route.request().url().endsWith("/chat/completions")) return route.fulfill({ json: { data: [] } });
		const body = route.request().postDataJSON();
		if (body.model !== "coordinator") {
			experts.push(body);
			if (experts.length === 2) bothStarted.resolve();
			await bothStarted.promise;
			await (body.model === "first" ? finishFirst : finishSecond).promise;
		} else if (body.stream) rounds.push(body);
		await route.fulfill({ json: { choices: [{ message: { role: "assistant", content: body.model + " answer" }, finish_reason: "stop" }] } });
	});
	await open("configuration_chat_models");
	await add("first");
	await open("configuration_tools");
	await page.waitForSelector("#agent-tool-list input:enabled");
	assert.equal(await panelSwitch.isDisabled(), true);
	assert.match(await panelSwitch.getAttribute("title"), /at least two/i);
	await open(chatPage);
	if (profile === "builder") {
		await page.getByRole("button", { name: "New project", exact: true }).click();
		await page.getByLabel("Project name").fill("panel-test");
		await page.getByRole("button", { name: "Create project" }).click();
	}
	await page.waitForSelector("#chat-input:enabled");
	const button = page.getByRole("button", { name: "Expert Panel", exact: true });
	assert.equal(await button.count(), 0);
	await add("second");
	await add("coordinator");
	await page.evaluate(async () => {
		const library = await AgentDefinitions.open(new WorkspaceConfigStore(await window.vfsReady));
		await library.save(await library.read("expert"), { systemPrompt: "Panel review." });
	});
	await open("configuration_tools");
	await page.waitForSelector("#agent-tool-list input:enabled");
	assert.equal(await panelSwitch.isEnabled(), true);
	assert.equal(await panelSwitch.isChecked(), false);
	await open(chatPage);
	await page.locator("#chat-input").fill("Compare these options.");
	await button.click();
	const progress = page.getByRole("region", { name: "Expert Panel progress" });
	await progress.getByText("0 of 2 finished").waitFor();
	assert.equal(await progress.getByText("Working…", { exact: true }).count(), 2);
	finishFirst.resolve();
	await progress.getByText("1 of 2 finished").waitFor();
	assert.match(await progress.locator("li").filter({ hasText: "first" }).innerText(), /Answered/);
	assert.match(await progress.locator("li").filter({ hasText: "second" }).innerText(), /Working/);
	finishSecond.resolve();
	await page.locator(".chat-reply-model").waitFor();
	assert.equal(await progress.count(), 0);
	assert.deepEqual(experts.map(body => body.model).sort(), ["first", "second"]);
	for (const expert of experts) {
		assert.equal(expert.tools, undefined);
		assert.match(expert.messages[0].content, /^Panel review\./);
		assert.deepEqual(expert.messages.filter(m => m.role === "user").map(m => m.content), ["Compare these options."]);
	}
	assert.equal(rounds.length, 1);
	const [request] = rounds;
	if (profile === "builder") {
		assert.ok(request.tools.some(tool => tool.function.name === "edit_file"));
		for (const expert of experts) assert.match(expert.messages[0].content, /Selected project: .*panel-test/);
	}
	assert.ok(request.tools.some(tool => tool.function.name === "ask_experts"));
	const [call] = request.messages.at(-2).tool_calls;
	assert.equal(call.function.name, "ask_experts");
	const result = request.messages.at(-1);
	assert.equal(result.tool_call_id, call.id);
	assert.deepEqual(JSON.parse(result.content).map(reply => reply.answer), ["second answer", "first answer"]);
	await page.locator("#chat-input").fill("Continue normally.");
	await page.locator("#chat-send").click();
	await page.locator(".chat-reply-model").nth(1).waitFor();
	assert.equal(experts.length, 2);
	assert.ok(!rounds[1].tools.some(tool => tool.function.name === "ask_experts"));
	await open("configuration_tools");
	await panelSwitch.check();
	await page.getByRole("button", { name: "Save settings" }).click();
	await page.waitForFunction(() => document.getElementById("agent-tools-status").textContent.startsWith("Settings saved"));
	await open("configuration_chat_models");
	const firstExpert = page.locator("#worker-models li").filter({ hasText: "first" }).getByRole("checkbox", { name: "Expert" });
	await firstExpert.uncheck();
	await page.waitForFunction(() => document.getElementById("chat-model-settings-status").textContent.includes("selection saved"));
	await open("configuration_tools");
	await page.waitForSelector("#agent-tool-list input:enabled");
	assert.equal(await panelSwitch.isChecked(), true);
	assert.equal(await panelSwitch.isDisabled(), true);
	await open(chatPage);
	await page.locator("#chat-input").fill("Just the coordinator.");
	assert.equal(await button.count(), 0);
	await page.locator("#chat-send").click();
	await page.locator(".chat-reply-model").nth(2).waitFor();
	assert.ok(!rounds[2].tools.some(tool => tool.function.name === "ask_experts"));
}
