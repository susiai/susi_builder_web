"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const { test } = require("node:test");
const { pathToFileURL } = require("node:url");
let chromium;
try { ({ chromium } = require("playwright")); } catch (error) { if (error.code !== "MODULE_NOT_FOUND") throw error; }

test("robot tool grants reach inference, emitter calls reach the dashboard and question answers return", { skip: !chromium }, async t => {
	const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
		args: ["--disable-gpu", "--single-process", "--no-zygote", "--autoplay-policy=no-user-gesture-required"] });
	t.after(() => browser.close());
	const page = await browser.newPage();
	const errors = [], rounds = [];
	page.on("pageerror", error => errors.push(error.message));
	await page.addInitScript(() => {
		const engine = new EventTarget();
		engine.getVoices = () => [];
		engine.speak = speech => { window.spoken = speech.text; queueMicrotask(() => speech.onend()); };
		Object.defineProperty(window, "speechSynthesis", { value: engine });
		Object.defineProperty(window, "SpeechSynthesisUtterance", { value: class { constructor(text) { this.text = text; } } });
	});
	const endpoint = "http://localhost:11434";
	const calls = [
		["emit_sound", {}], ["emit_notification", { text: "Robot notice" }], ["emit_action_log", { text: "Robot log" }],
		["emit_speech", { text: "Speaking" }], ["calculator", { formula: "7*6" }], ["get_datetime", {}],
		["search_skills", { query: "music" }], ["search_manual", { query: "robots" }], ["search_notebook", { query: "robots" }],
		["search_archive", { query: "robots" }], ["webfetch", { url: "https://robot-test.example/status" }],
		["mcp_demo_ping", {}], ["emit_question", { text: "Continue the check?", options: ["Continue", "Wait"] }]
	];
	await page.route("https://robot-test.example/status", route => route.fulfill({ contentType: "text/plain", body: "System online",
		headers: { "Access-Control-Allow-Origin": "*" } }));
	await page.route("https://robot-test.example/mcp", route => {
		const body = route.request().postDataJSON();
		return route.fulfill({ json: { jsonrpc: "2.0", id: body.id, result: { content: [{ type: "text", text: "pong" }] } } });
	});
	await page.route(endpoint + "/**", route => {
		const body = route.request().postDataJSON();
		if (!body?.messages) return route.fulfill({ json: { data: [{ id: "robot-test" }] } });
		rounds.push(body);
		const ask = body.messages.at(-1).content === "Check outputs";
		const tool_calls = ask ? calls.map(([name, args], index) => ({ id: "test_" + index, type: "function",
			function: { name, arguments: JSON.stringify(args) } })) : undefined;
		return route.fulfill({ json: { choices: [{ finish_reason: ask ? "tool_calls" : "stop",
			message: { role: "assistant", content: ask ? "" : "Check finished", tool_calls } }] } });
	});
	const url = pathToFileURL(path.resolve(__dirname, "../docs/robot.html")).href;
	await page.goto(url);
	await page.evaluate(async endpoint => {
		const vfs = await vfsReady, store = new AutomationStorage(vfs);
		await store.createInstance("Automation/Tester", { useCase: "Testing", systemPrompt: "Use tools.", mission: "", knowledge: "",
			sensors: [], tools: ["get_datetime", "webfetch", "search_skills", "search_manual", "search_notebook", "search_archive"], robot: { emitters: ["speech"] } }, "Tester");
		await llmClient.createConfigStore(vfs).write({ chatProvider: "api", apihost: endpoint, model: "robot-test", workerEdit: { action: "add" } });
		await new WorkspaceConfigStore(vfs).update(config => {
			const worker = config.workers[config.defaultWorker];
			worker.models = worker.models.filter(item => item.model === "robot-test");
			config.mcpServers = [{ id: "c".repeat(32), name: "Demo", url: "https://robot-test.example/mcp", version: "2026-07-28",
				tools: [{ name: "ping", alias: "mcp_demo_ping", description: "Ping", inputSchema: { type: "object" } }] }];
			return config;
		});
		store.channel?.close();
	}, endpoint);
	await page.goto(url + "?name=Tester");
	await page.getByText("Manage robot tools", { exact: true }).click();
	for (const width of [1280, 360]) {
		await page.setViewportSize({ width, height: 900 });
		const boxes = await page.locator("#robot-emitter-choices label").evaluateAll(labels =>
			labels.map(label => label.getBoundingClientRect().toJSON()));
		assert.ok(boxes.every(box => box.left >= 0 && box.right <= width));
		if (width === 360) assert.ok(boxes.every(box => box.left === boxes[0].left && box.right === boxes[0].right));
	}
	for (const label of ["Sound Emitter", "Notification Emitter", "Action Log", "Question Alert", "calculator", "Demo · ping"]) {
		await page.getByRole("checkbox", { name: label, exact: true }).check();
		await page.locator("#robot-tools-status").getByText(label + " enabled for the next reply.", { exact: true }).waitFor();
	}
	await page.getByRole("button", { name: "Activate Robot" }).click();
	async function ask(text) {
		await page.getByRole("textbox", { name: "Send a message", exact: true }).fill(text);
		await page.locator("#robot-message-send").click();
	}
	await ask("Check outputs");
	await page.getByRole("link", { name: "Answer question · Continue the check?" }).click();
	await page.locator("#robot-question-output").getByRole("button", { name: "Continue", exact: true }).click();
	await page.locator("#robot-latest-reply").getByText("Check finished").waitFor();
	const tools = rounds[0].tools.map(tool => tool.function.name);
	assert.deepEqual((await page.locator(".capability-body code").textContent()).split(", ").sort(), [...tools].sort());
	for (const [name] of calls) assert.ok(tools.includes(name), name);
	assert.ok(tools.includes("read_emitter_answer"));
	const results = rounds.at(-1).messages.filter(message => message.role === "tool");
	assert.equal(results.length, calls.length);
	assert.ok(results.every(item => !item.content.startsWith("Tool failed:")), JSON.stringify(results));
	assert.match(results.find(result => result.tool_call_id === "test_10").content, /System online/);
	assert.equal(results.find(result => result.tool_call_id === "test_11").content, "pong");
	assert.equal(results.find(result => result.tool_call_id === "test_4").content, "42");
	assert.equal(JSON.parse(results.at(-1).content).answer, "Continue");
	await page.locator(".robot-emitter-card").filter({ has: page.getByRole("heading", { name: "Sound Emitter" }) }).getByText("Audio finished.").waitFor();
	assert.equal(await page.evaluate(() => window.spoken), "Speaking");
	await page.getByText("Robot notice", { exact: true }).waitFor();
	await page.getByText("Robot log", { exact: true }).waitFor();
	await page.locator("#robot-console summary").filter({ hasText: /^Tool calls$/ }).click();
	await page.locator("#robot-tool-log").getByText("calculator · 42", { exact: true }).waitFor();
	await page.getByRole("checkbox", { name: "Question Alert" }).uncheck();
	await page.locator("#robot-tools-status").getByText("Question Alert disabled for the next reply.").waitFor();
	await page.reload();
	await Promise.all([
		page.waitForRequest(request => request.url().startsWith(endpoint) &&
			request.postDataJSON()?.messages?.at(-1).content === "Check permissions"),
		ask("Check permissions")
	]);
	await page.waitForFunction(() => document.getElementById("robot-message-input").value === "" && !document.getElementById("robot-message-input").disabled);
	const next = rounds.at(-1).tools.map(tool => tool.function.name);
	assert.ok(next.includes("emit_sound"));
	assert.ok(!next.includes("emit_question") && !next.includes("read_emitter_answer"));
	assert.deepEqual(errors, []);
});

test("emitter cards and Emitter settings change the same named robot across tabs", { skip: !chromium }, async t => {
	const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
		args: ["--disable-gpu", "--single-process", "--no-zygote"] });
	t.after(() => browser.close());
	const context = await browser.newContext();
	const dashboard = await context.newPage(), settings = await context.newPage();
	const url = pathToFileURL(path.resolve(__dirname, "../docs/robot.html")).href;
	await dashboard.goto(url);
	await dashboard.evaluate(async () => {
		const store = new AutomationStorage(await vfsReady);
		for (const name of ["First & Last", "Second", "Legacy"]) {
			await store.createInstance("Automation/Test", { useCase: "", systemPrompt: "", mission: "", knowledge: "",
				sensors: [], tools: [], ...(name !== "Legacy" && { robot: { emitters: ["speech", "question"] } }) }, name);
		}
		store.channel?.close();
	});
	await dashboard.goto(url + "?name=First%20%26%20Last");
	const count = dashboard.locator("#robot-emitters-count");
	await count.getByText("2 enabled", { exact: true }).waitFor();
	const sound = dashboard.locator(".robot-emitter-card").filter({ has: dashboard.getByRole("heading", { name: "Sound Emitter" }) });
	await sound.getByRole("button", { name: "Enable Sound Emitter" }).click();
	await count.getByText("3 enabled").waitFor();
	await settings.goto(await dashboard.getByRole("link", { name: "Emitter settings", exact: true }).evaluate(link => link.href));
	await settings.getByLabel("Tool", { exact: true }).selectOption("sound");
	const enabled = settings.getByRole("checkbox", { name: "Enable for First & Last", exact: true });
	assert.ok(await enabled.isChecked());
	assert.ok(await settings.locator("#emitter-default-access").isHidden());
	await enabled.uncheck();
	await count.getByText("2 enabled").waitFor();
	await sound.getByRole("button", { name: "Enable Sound Emitter" }).waitFor();
	await sound.getByRole("button", { name: "Enable Sound Emitter" }).click();
	await settings.waitForFunction(() => document.getElementById("emitter-robot-enabled").checked);
	await settings.getByLabel("Apply emitter access to").selectOption({ label: "Second" });
	assert.equal(await settings.getByRole("checkbox", { name: "Enable for Second" }).isChecked(), false);
	await dashboard.reload();
	await count.getByText("3 enabled").waitFor();
	for (const width of [1280, 360]) {
		await dashboard.setViewportSize({ width, height: 900 });
		const button = await sound.getByRole("button", { name: "Disable Sound Emitter" }).boundingBox();
		const card = await sound.boundingBox();
		assert.ok(button.x >= card.x && button.x + button.width <= card.x + card.width + 1);
	}
	await dashboard.goto(url + "?name=Legacy");
	await settings.getByLabel("Apply emitter access to").selectOption({ label: "Workspace defaults" });
	await settings.locator("#emitter-enabled").check();
	await settings.getByRole("button", { name: "Save workspace settings" }).click();
	await count.getByText("1 enabled").waitFor();
	await dashboard.goto(url + "?name=Second");
	await count.getByText("2 enabled").waitFor();
	await sound.getByRole("button", { name: "Enable Sound Emitter" }).waitFor();
});
