"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const { test } = require("node:test");
const { pathToFileURL } = require("node:url");
let chromium;
try { ({ chromium } = require("playwright")); } catch (error) { if (error.code !== "MODULE_NOT_FOUND") throw error; }

async function waitFor(check, timeout = 8000) {
	const deadline = Date.now() + timeout;
	while (!(await check())) {
		if (Date.now() > deadline) assert.fail("Timed out waiting for the saved conversation.");
		await new Promise(resolve => setTimeout(resolve, 40));
	}
}

test("persistent Automation chats, instance memory and durable sensor fan-out", { skip: !chromium, timeout: 120000 }, async t => {
	const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
		args: ["--disable-gpu", "--single-process", "--no-zygote"] });
	t.after(() => browser.close());
	const context = await browser.newContext();
	const url = file => pathToFileURL(path.resolve(__dirname, "../docs", file + ".html")).href;
	const endpoint = "http://localhost:11434";
	const sensorReplies = [], errors = [];
	const delayed = Promise.withResolvers(), requested = Promise.withResolvers();
	context.on("page", page => page.on("pageerror", error => errors.push(error.message)));
	await context.route(endpoint + "/**", async route => {
		const body = route.request().postDataJSON();
		if (!body?.messages) return route.fulfill({ json: { data: [{ id: "example" }] } });
		const last = body.messages.at(-1), names = body.tools.map(t => t.function.name);
		assert.ok(names.includes("write_file") && !names.includes("sensor_terminal"));
		if (last.content === "Wait for stop.") {
			requested.resolve();
			await delayed.promise;
		}
		const calls = last.content === "Remember green." ? [
			["write_file", { path: "knowledge/colors/leaf.txt", content: "green" }],
			["write_file", { path: "workspace/day.txt", content: "first" }],
			["read_file", { path: "knowledge/colors/leaf.txt" }],
			["list_files", { path: "workspace" }],
			["write_file", { path: "../agent.json", content: "bad" }],
			["write_file", { path: "mission.md", content: "Evolved mission" }]
		].map(([name, args], index) => ({ id: "call_" + index, type: "function", function: { name, arguments: JSON.stringify(args) } })) : undefined;
		if ((last.role === "tool" && body.messages.at(-2)?.tool_calls?.[0]?.function.name === "sensor_terminal") ||
			(last.role === "user" && Array.isArray(last.content))) {
			sensorReplies.push(body.messages);
		}
		await route.fulfill({ json: { choices: [{ message: { role: "assistant", content: calls ? "" : "Received.", ...(calls && { tool_calls: calls }) },
			finish_reason: calls ? "tool_calls" : "stop" }] } });
	});
	const page = await context.newPage();
	await page.goto(url("robot_build_automation"));
	await page.evaluate(async endpoint => {
		const vfs = await vfsReady;
		const library = await AgentDefinitions.open(new WorkspaceConfigStore(vfs));
		await library.create("Automation/Watch", { useCase: "Assist", systemPrompt: "Summarize.", mission: "Original mission",
			knowledge: "Colors", tools: [], sensors: ["terminal", "camera"] });
		await library.create("Ordinary", { useCase: "", systemPrompt: "" });
		await llmClient.createConfigStore(vfs).write({ chatProvider: "api", apihost: endpoint, model: "example", workerEdit: { action: "add" } });
		await new WorkspaceConfigStore(vfs).update(config => {
			const worker = config.workers[config.defaultWorker];
			worker.models = worker.models.filter(model => model.model === "example");
			return config;
		});
	}, endpoint);
	await page.getByRole("link", { name: "New Robot", exact: true }).click();
	await page.waitForURL(url("create_robot"));
	assert.equal((await page.evaluate(async () => AutomationStorage.instances(await vfsReady))).length, 0);
	await page.goBack();
	await page.getByRole("heading", { name: "Robots", exact: true }).waitFor();
	async function create() {
		await page.evaluate(async () => {
			const store = new AutomationStorage(await vfsReady);
			try { await store.create("Automation/Watch"); }
			finally { store.channel?.close(); }
		});
	}
	await create();
	await page.waitForSelector("#chat-project-list button");
	assert.match(await page.locator("#active-name").innerText(), /^Watch-\d{4}(?:-\d\d){5}$/);
	await page.click("#rename-agent");
	await page.fill("#instance-name", "Garden");
	await page.click("#confirm");
	await page.waitForFunction(() => document.getElementById("active-name").textContent === "Garden");
	const firstLog = await page.locator("#logs").inputValue();
	await page.fill("#chat-input", "Remember green.");
	await page.click("#chat-send");
	await page.getByText("Received.", { exact: true }).waitFor();
	await page.waitForFunction(() => !document.getElementById("chat-input").value);
	await page.fill("#chat-input", "Which color?");
	await page.locator("#chat-input").press("Enter");
	await page.waitForFunction(() => document.querySelectorAll("#chat-log article:last-child .chat-reply .chat-round p")[0]?.textContent === "Received." && !document.getElementById("chat-input").value);
	const state = await page.evaluate(async key => {
		const vfs = await vfsReady;
		const read = name => vfs.getasync("/Agents/Garden/" + name);
		return { log: JSON.parse(await read("Log/" + key + ".json")), memory: await read("Mind/knowledge/colors/leaf.txt"),
			mission: await read("Mind/mission.md"), definition: JSON.parse(await read("agent.json")), original: (await new WorkspaceConfigStore(vfs).read()).agentDefinitions["Automation/Watch"] };
	}, firstLog);
	assert.equal(state.memory, "green");
	assert.equal(state.definition.kind, "automation");
	assert.equal(state.definition.mission, undefined);
	assert.equal(state.mission, "Evolved mission");
	assert.equal(state.original.mission, "Original mission");
	assert.ok(state.log.some(m => m.role === "tool" && m.content.includes("Unable to write file")));
	assert.equal(state.log.filter(m => m.role === "user").length, 2);
	await page.click("#new-log");
	await page.waitForFunction(key => document.getElementById("logs").value !== key, firstLog);
	await page.selectOption("#logs", firstLog);
	await page.getByText("Which color?", { exact: true }).waitFor();
	await page.evaluate(async () => {
		const library = await AgentDefinitions.open(new WorkspaceConfigStore(await vfsReady));
		await library.save(await library.read("Automation/Watch"), { sensors: ["terminal"] });
	});
	await create();
	await page.waitForFunction(() => document.querySelectorAll("#chat-project-list button").length === 2);
	for (const name of await page.locator("#chat-project-list strong").allTextContents()) {
		await page.getByRole("button", { name, exact: true }).click();
		await page.getByRole("button", { name: "Start robot" }).click();
		await page.getByRole("button", { name: "Stop robot", exact: true }).waitFor();
	}
	for (const width of [1280, 360]) {
		await page.setViewportSize({ width, height: 900 });
		if (width === 360) await page.click("#chat-project-toggle");
		const [select, button] = await page.evaluate(() => ["logs", "new-log"].map(id => document.getElementById(id).getBoundingClientRect().toJSON()));
		if (width === 1280) assert.equal(select.bottom, button.bottom);
		else { assert.equal(select.left, button.left); assert.equal(select.right, button.right); }
	}
	await page.getByRole("button", { name: "Garden", exact: true }).click();
	assert.equal(await page.locator("#chat-projects").isVisible(), false);
	await page.setViewportSize({ width: 1280, height: 900 });
	await page.goto(url("robot_profiles"));
	const profileRow = page.getByRole("row").filter({ has: page.getByRole("button", { name: "Delete profile Watch", exact: true }) });
	await profileRow.getByRole("radio").check();
	const removeProfile = profileRow.getByRole("button");
	page.once("dialog", dialog => dialog.dismiss());
	await removeProfile.click();
	assert.equal(await profileRow.getByRole("radio").isChecked(), true);
	page.once("dialog", dialog => dialog.accept());
	await removeProfile.click();
	await page.getByText("Deleted profile “Watch”.", { exact: true }).waitFor();
	assert.equal(await page.locator("#profile-scope").inputValue(), "robots");
	assert.match(await page.locator('#profile-rows input:checked').inputValue(), /^custom:Automation\//);
	await page.reload();
	await page.waitForSelector("#profile-editor:enabled");
	assert.equal(await profileRow.count(), 0);
	await page.goto("about:blank");
	const sensors = await context.newPage();
	await sensors.goto(url("robot_configuration_sensors"));
	await sensors.click("#terminal-toggle");
	await sensors.fill("#terminal-input", "The leaves have changed.");
	await sensors.click("#terminal-send");
	await sensors.locator("#terminal-delivery").filter({ hasText: /^Ready to deliver/ }).waitFor();
	await waitFor(() => sensors.evaluate(async () => (await (await vfsReady).ls("/Agents/")).filter(p => p.endsWith("/pending.json")).length === 2));
	const second = await context.newPage();
	await Promise.all([page.goto(url("robot_build_automation")), second.goto(url("robot_build_automation"))]);
	await waitFor(() => page.evaluate(async () => {
		const vfs = await vfsReady, instances = await new AutomationStorage(vfs).instances();
		return (await Promise.all(instances.map(async agent => {
			const root = "/Agents/" + agent.name + "/Log/";
			const logs = await Promise.all((await vfs.fileSystem.readdir(root)).map(file => vfs.getasync(root + file)));
			return logs.some(log => log.includes("sensor_terminal") && JSON.parse(log).at(-1)?.content === "Received.");
		}))).every(Boolean);
	}));
	assert.equal(sensorReplies.length, 2);
	for (const log of sensorReplies) {
		assert.equal(log.at(-3).role, "user");
		assert.equal(JSON.parse(log.at(-1).content).text, "The leaves have changed.");
		assert.equal(log.at(-2).tool_calls[0].id, log.at(-1).tool_call_id);
	}
	// A live snapshot reaches the older instance, which retained its camera
	// subscription when the template changed. Acknowledging the ordinary queue
	// must also leave the instance's copy readable.
	const retention = sensors.locator(".sensor-retention").filter({ has: sensors.locator("#camera-retention") });
	await retention.locator("summary").click();
	for (const width of [1280, 360]) {
		await sensors.setViewportSize({ width, height: 900 });
		const [field, button] = await retention.evaluate(editor => ["input", "button"].map(tag => editor.querySelector(tag).getBoundingClientRect().toJSON()));
		if (width === 1280) { assert.equal(field.top, button.top); assert.equal(field.bottom, button.bottom); }
		else { assert.equal(field.left, button.left); assert.equal(field.right, button.right); }
	}
	await retention.locator("input").fill("60");
	await retention.getByRole("button", { name: "Save retention" }).click();
	await retention.getByText("Saved for new readings.").waitFor();
	const imagePaths = await sensors.evaluate(async () => {
		const vfs = await vfsReady;
		const canvas = document.createElement("canvas");
		canvas.width = canvas.height = 32;
		const before = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg"));
		const ctx = canvas.getContext("2d");
		ctx.fillStyle = "white";
		ctx.fillRect(0, 0, 16, 16);
		const snapshot = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg"));
		const store = new AutomationStorage(vfs);
		try {
			const garden = (await store.instances()).find(agent => agent.name === "Garden");
			await store.saveSensorPrompt(garden, "camera", garden.data.sensorConfig.camera.prompts.action, "Describe the changed corner.");
		} finally { store.channel?.close(); }
		const queue = new SensorDeliveryQueue(vfs, "camera");
		await queue.deliver({ text: "25% changed", changedPercent: 25 }, new Date().toISOString(), new AbortController().signal, snapshot, before);
		const [reading] = await queue.readings();
		return [reading.beforeImagePath, reading.imagePath];
	});
	const cameraLog = () => page.evaluate(async () => {
		const store = new AutomationStorage(await vfsReady);
		try {
			const matching = [];
			for (const agent of await store.instances()) {
				for (const key of await store.logs(agent)) {
					const messages = JSON.parse(await store.vfs.getasync(store.logPath(agent, key)));
					if (messages.some(m => m.sensorReading?.sensor === "camera")) matching.push({ name: agent.name, key, messages });
				}
			}
			return matching;
		} finally { store.channel?.close(); }
	});
	await waitFor(async () => (await cameraLog()).some(log => log.messages.at(-1)?.content === "Received."), 18000);
	const [imageLog, ...others] = await cameraLog();
	assert.equal(others.length, 0);
	assert.equal(imageLog.name, "Garden");
	const parts = imageLog.messages.find(m => m.role === "user" && Array.isArray(m.content)).content;
	assert.equal(parts[0].text, "Describe the changed corner.");
	assert.match(parts[1].text, /25% changed/);
	assert.equal(parts.length, 4);
	assert.notEqual(parts[2].image_url.url, parts[3].image_url.url);
	const cameraTurn = sensorReplies.find(turn => Array.isArray(turn.at(-1).content));
	assert.deepEqual(cameraTurn.at(-1), { role: "user", content: parts });
	assert.ok(!cameraTurn.some(m => m.tool_calls?.some(call => call.function.name === "sensor_camera")));
	assert.match(parts[2].image_url.url, /^data:image\/(png|jpeg);base64,/);
	await page.getByRole("button", { name: "Garden", exact: true }).click();
	await page.selectOption("#logs", imageLog.key);
	await page.getByRole("img", { name: "Before the camera change" }).waitFor();
	await page.getByRole("img", { name: "After the camera change" }).waitFor();

	const otherName = (await page.locator("#chat-project-list strong").allTextContents()).find(name => name !== "Garden");
	const power = async (target, name, awake) => {
		await target.getByRole("button", { name, exact: true }).click();
		await target.waitForFunction(name => document.querySelector("#active-name").textContent === name, name);
		await target.getByRole("button", { name: awake ? "Start robot" : "Stop robot", exact: true }).click();
		await target.getByRole("button", { name: awake ? "Stop robot" : "Start robot", exact: true }).waitFor();
	};
	await power(page, "Garden", false);
	await power(second, otherName, false);
	await sensors.fill("#terminal-input", "While asleep");
	await sensors.click("#terminal-send");
	const backlog = () => sensors.evaluate(async () => JSON.parse(await (await vfsReady).getasync("/Sensors/terminal.json")).find(row => row.text === "While asleep"));
	await waitFor(async () => Boolean(await backlog()));
	assert.deepEqual((await backlog()).agentReceipts, []);
	await sensors.click("#terminal-dismiss");
	await sensors.locator("#terminal-readings").getByText("While asleep", { exact: true }).waitFor();
	await sensors.click("#terminal-dismiss");
	await waitFor(async () => Boolean((await backlog()).dismissedAt));
	await power(page, "Garden", true);
	await waitFor(async () => (await backlog()).agentReceipts.length === 1);
	await power(second, otherName, true);
	await waitFor(async () => (await backlog()).agentReceipts.length === 2);
	const receipts = (await backlog()).agentReceipts;
	assert.equal(new Set(receipts.map(r => r.instanceId)).size, 2);
	for (const r of receipts) {
		await waitFor(() => sensors.evaluate(async r => JSON.parse(await (await vfsReady).getasync("/Agents/" + r.name + "/Log/" + r.log + ".json")).at(-1).content === "Received.", r));
	}
	await power(page, "Garden", false);
	await power(page, "Garden", true);
	assert.equal(sensorReplies.filter(messages => messages.at(-1).role === "tool" && JSON.parse(messages.at(-1).content).text === "While asleep").length, 2);
	assert.deepEqual((await backlog()).agentReceipts, receipts);
	// Reconstruct receipts for a pre-retention row from its existing tool calls.
	await page.evaluate(async () => {
		const vfs = await vfsReady, store = new AutomationStorage(vfs);
		const queue = new SensorDeliveryQueue(vfs, "terminal");
		try {
			await vfs.update(queue.path, previous => {
				const rows = JSON.parse(previous);
				const row = rows.find(row => row.text === "The leaves have changed.");
				delete row.agentReceipts;
				delete row.automationPrompt;
				delete row.expiresAt;
				return JSON.stringify(rows);
			});
			await store.collect(queue, new AbortController().signal);
		} finally { store.channel?.close(); queue.channel?.close(); }
	});
	const legacy = await sensors.evaluate(async () => JSON.parse(await (await vfsReady).getasync("/Sensors/terminal.json"))[0]);
	assert.equal(legacy.agentReceipts.length, 2);
	assert.ok(legacy.agentReceipts.every(r => !r.receivedAt && r.log));
	assert.equal(sensorReplies.filter(messages => messages.at(-1).role === "tool" && JSON.parse(messages.at(-1).content).text === legacy.text).length, 2);

	// Stop a manual request from the other tab while the model has not yet
	// replied. An already claimed log must stay resumable without a late answer.
	await page.getByRole("button", { name: "Garden", exact: true }).click();
	const previousLog = await page.locator("#logs").inputValue();
	await page.click("#new-log");
	await page.waitForFunction(previous => document.getElementById("logs").value && document.getElementById("logs").value !== previous, previousLog);
	await page.fill("#chat-input", "Wait for stop.");
	await page.click("#chat-send");
	await requested.promise;
	const manualLog = await page.locator("#logs").inputValue();
	const busyReading = "Delivered to both instances";
	await sensors.evaluate(async text => {
		const vfs = await vfsReady, queue = new SensorDeliveryQueue(vfs, "terminal");
		try {
			await queue.deliver(text, new Date().toISOString());
		} finally { queue.channel?.close(); }
	}, busyReading);
	const busyDecisions = () => sensors.evaluate(async text => JSON.parse(await (await vfsReady).getasync("/Sensors/terminal.json"))
		.find(row => row.text === text).agentReceipts, busyReading);
	await waitFor(async () => (await busyDecisions()).length === 2);
	const decisions = await busyDecisions();
	assert.ok(decisions.find(r => r.name === "Garden").log);
	assert.ok(decisions.find(r => r.name === otherName).log);
	await power(second, "Garden", false);
	await page.waitForFunction(() => document.getElementById("chat-stop").hidden && document.getElementById("agent-power").textContent === "Start robot");
	delayed.resolve();
	await waitFor(() => sensorReplies.some(messages => messages.at(-1).role === "tool" && JSON.parse(messages.at(-1).content).text === busyReading));
	await page.selectOption("#logs", manualLog);
	const interrupted = await page.evaluate(async log => JSON.parse(await (await vfsReady).getasync(
		"/Agents/Garden/Log/" + log + ".json")), manualLog);
	assert.equal(interrupted.at(-1).content, "Wait for stop.");
	await page.getByRole("button", { name: "Continue reply" }).waitFor();
	await page.reload();
	await page.getByRole("button", { name: "Start robot" }).waitFor();

	// An expired, uncollected reading must never enter a newly awakened agent.
	await power(second, otherName, false);
	const terminalRetention = sensors.locator(".sensor-retention").filter({ has: sensors.locator("#terminal-retention") });
	await terminalRetention.locator("summary").click();
	await terminalRetention.locator("input").fill("1");
	await terminalRetention.getByRole("button", { name: "Save retention" }).click();
	await terminalRetention.getByText("Saved for new readings.").waitFor();
	await sensors.fill("#terminal-input", "Expire before waking");
	await sensors.click("#terminal-send");
	const rawTerminal = () => sensors.evaluate(async () => JSON.parse(await (await vfsReady).getasync("/Sensors/terminal.json")));
	await waitFor(async () => (await rawTerminal()).some(row => row.text === "Expire before waking"));
	// The collection window controls cleanup, independently of immediate handoff.
	const expiring = (await rawTerminal()).find(row => row.text === "Expire before waking");
	await sensors.clock.setSystemTime(new Date(expiring.graceUntil));
	await sensors.evaluate(() => window.dispatchEvent(new Event("focus")));
	await sensors.locator("#terminal-readings li").filter({ hasText: "Expire before waking" }).waitFor({ state: "detached" });
	assert.ok(!(await rawTerminal()).some(row => row.text === "Expire before waking"));
	await waitFor(() => sensors.evaluate(async paths => {
		const vfs = await vfsReady;
		for (const path of paths) {
			try { await vfs.getasync(path); return false; }
			catch (error) { if (error !== "Key not found") throw error; }
		}
		return JSON.parse(await vfs.getasync("/Sensors/camera.json")).length === 0;
	}, imagePaths));
	assert.ok((await cameraLog())[0].messages.some(message => Array.isArray(message.content)));

	await power(page, "Garden", true);
	const logs = await page.evaluate(async () => {
		const vfs = await vfsReady, root = "/Agents/Garden/Log/";
		return Promise.all((await vfs.fileSystem.readdir(root)).map(name => vfs.getasync(root + name)));
	});
	assert.ok(logs.every(log => !log.includes("Expire before waking")));
	assert.deepEqual(errors, []);
});

test("Automation uses the Coding Agent workbench dimensions and Chat composer", { skip: !chromium }, async t => {
	const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
		args: ["--disable-gpu", "--single-process", "--no-zygote"] });
	t.after(() => browser.close());
	const page = await browser.newPage();
	for (const width of [1280, 360]) {
		await page.setViewportSize({ width, height: 800 });
		const layouts = {};
		for (const name of ["app_build_codingagent", "chat", "robot_build_automation"]) {
			await page.goto(pathToFileURL(path.resolve(__dirname, "../docs", name + ".html")).href);
			await page.locator("#chat-form").waitFor();
			layouts[name] = await page.evaluate(() => {
				const rect = selector => document.querySelector(selector).getBoundingClientRect();
				return {
					sidebar: getComputedStyle(document.querySelector("#chat")).gridTemplateColumns,
					drawerAvailable: getComputedStyle(document.querySelector("#chat-project-toggle")).display !== "none",
					footerBottom: rect(".chat-footer").bottom,
					formLeft: rect("#chat-form").left,
					formWidth: rect("#chat-form").width
				};
			});
		}
		assert.deepEqual(layouts.robot_build_automation, layouts.app_build_codingagent);
		assert.equal(layouts.robot_build_automation.formWidth, layouts.chat.formWidth);
		assert.equal(layouts.robot_build_automation.footerBottom, 800);
		assert.equal(layouts.robot_build_automation.drawerAvailable, width === 360);
	}
});

test("an awake agent recovers an unanswered sensor turn and retries an empty model reply across reload", { skip: !chromium }, async t => {
	const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
		args: ["--disable-gpu", "--single-process", "--no-zygote"] });
	t.after(() => browser.close());
	const page = await browser.newPage(), requests = [];
	const endpoint = "http://localhost:11434";
	await page.route(endpoint + "/**", route => {
		const request = route.request().postDataJSON();
		if (!request?.messages) return route.fulfill({ json: { data: [{ id: "example" }] } });
		requests.push(request.messages);
		return route.fulfill({ json: { choices: [{ finish_reason: "stop", message: { role: "assistant",
			content: requests.length === 1 ? "" : "The lighting changed. No action was needed." } }] } });
	});
	await page.goto(pathToFileURL(path.resolve(__dirname, "../docs/robot_build_automation.html")).href);
	const root = await page.evaluate(async endpoint => {
		const vfs = await vfsReady, config = new WorkspaceConfigStore(vfs);
		const definitions = await AgentDefinitions.open(config);
		await definitions.create("Automation/Watch", { useCase: "Observe", systemPrompt: "", mission: "Watch lighting.",
			knowledge: "", tools: [], sensors: ["camera"] });
		await llmClient.createConfigStore(vfs).write({ chatProvider: "api", apihost: endpoint, model: "example", workerEdit: { action: "add" } });
		await config.update(data => {
			const worker = data.workers[data.defaultWorker];
			worker.models = worker.models.filter(model => model.model === "example");
			return data;
		});
		const store = new AutomationStorage(vfs);
		try {
			const agent = await store.create("Automation/Watch"), root = store.root(agent.name);
			const [log] = await store.logs(agent);
			const messages = [
				{ role: "user", content: "Assess the lighting.", sensorReading: { id: crypto.randomUUID(), sensor: "camera", text: "25% changed" } },
				{ role: "user", content: "A later question" }, { role: "assistant", content: "A later answer" }
			];
			await vfs.fileSystem.write(store.logPath(agent, log), JSON.stringify(messages));
			await vfs.fileSystem.write(root + "sensor-history.json", JSON.stringify([{ log, count: 1, lastCapture: Date.now(), lastDelivery: Date.now() }]));
			await store.setAwake(agent, true);
			return root;
		} finally { store.channel?.close(); }
	}, endpoint);
	await page.locator("#chat-status").filter({ hasText: "Next attempt" }).waitFor();
	await page.reload();
	await page.getByText("The lighting changed. No action was needed.", { exact: true }).waitFor();
	const saved = await page.evaluate(async root => {
		const vfs = await vfsReady;
		const [name] = await vfs.fileSystem.readdir(root + "Log");
		return { messages: JSON.parse(await vfs.getasync(root + "Log/" + name)), pending: JSON.parse(await vfs.getasync(root + "pending.json")) };
	}, root);
	assert.deepEqual(saved.pending, []);
	assert.deepEqual(saved.messages.slice(1).map(m => m.content), [
		"Assess the lighting.", "The lighting changed. No action was needed.", "A later question", "A later answer"
	]);
	assert.equal(requests.length, 2);
	for (const request of requests) {
		assert.match(request[0].content, /visible answer in the conversation log/);
		assert.equal(request.at(-1).content, "Assess the lighting.");
	}
});

test("delete one Automation log, its pending replies and session record", { skip: !chromium }, async t => {
	const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
		args: ["--disable-gpu", "--single-process", "--no-zygote"] });
	t.after(() => browser.close());
	const context = await browser.newContext(), page = await context.newPage();
	await page.goto(pathToFileURL(path.resolve(__dirname, "../docs/robot_build_automation.html")).href);
	const { root, first, second } = await page.evaluate(async () => {
		const vfs = await vfsReady, store = new AutomationStorage(vfs);
		try {
			const library = await AgentDefinitions.open(new WorkspaceConfigStore(vfs));
			await library.create("Automation/Journal", { useCase: "Journal", systemPrompt: "", mission: "",
				knowledge: "", tools: [], sensors: ["camera"] });
			const agent = await store.create("Automation/Journal"), root = store.root(agent.name);
			const [first] = await store.logs(agent), second = await store.newLog(agent);
			await vfs.fileSystem.write(store.logPath(agent, second), JSON.stringify([{ role: "user", content: "Review the camera." }]));
			await vfs.fileSystem.write(root + "Mind/knowledge/learned.md", "A saved observation.");
			await vfs.fileSystem.write(root + "sensor-history.json", JSON.stringify([{ log: second, closed: true }]));
			await vfs.fileSystem.write(root + "pending.json", JSON.stringify([{ log: second, id: "waiting" }, first]));
			try { await store.deleteLog(agent, second, "[]"); throw new Error("Accepted stale content"); }
			catch (error) { if (!error.message.includes("The log changed")) throw error; }
			store.changed();
			return { root, first, second };
		} finally { store.channel?.close(); }
	});
	await page.selectOption("#logs", second);
	await page.getByText("Review the camera.", { exact: true }).waitFor();
	const otherTab = await context.newPage();
	await otherTab.goto(page.url());
	await otherTab.selectOption("#logs", second);
	await otherTab.getByText("Review the camera.", { exact: true }).waitFor();
	const remove = page.getByRole("button", { name: "Delete selected log" });
	for (const width of [1280, 360]) {
		await page.setViewportSize({ width, height: 900 });
		if (width === 360) await page.click("#chat-project-toggle");
		const [select, create, del] = await page.evaluate(() => ["logs", "new-log", "delete-log"].map(id =>
			document.getElementById(id).getBoundingClientRect().toJSON()));
		for (const button of [create, del]) {
			if (width === 1280) assert.deepEqual([button.top, button.bottom], [select.top, select.bottom]);
			else assert.deepEqual([button.left, button.right], [select.left, select.right]);
		}
	}
	page.once("dialog", dialog => { assert.ok(dialog.message().includes(second)); return dialog.dismiss(); });
	await remove.click();
	assert.equal(await page.locator("#logs option").count(), 2);
	page.once("dialog", dialog => dialog.accept());
	await remove.click();
	await page.waitForFunction(key => document.getElementById("logs").value === key, first);
	await otherTab.waitForFunction(key => document.getElementById("logs").value === key, first);
	await otherTab.close();
	const saved = await page.evaluate(async root => {
		const vfs = await vfsReady;
		return { files: await vfs.fileSystem.readdir(root + "Log"), pending: JSON.parse(await vfs.getasync(root + "pending.json")),
			sessions: JSON.parse(await vfs.getasync(root + "sensor-history.json")), knowledge: await vfs.getasync(root + "Mind/knowledge/learned.md"),
			sensors: JSON.parse(await vfs.getasync(root + "agent.json")).sensors };
	}, root);
	assert.deepEqual(saved, { files: [first + ".json"], pending: [first], sessions: [], knowledge: "A saved observation.", sensors: ["camera"] });
	page.once("dialog", dialog => dialog.accept());
	await remove.click();
	await page.waitForFunction(() => document.getElementById("logs").disabled);
	assert.equal(await remove.isDisabled(), true);
	await page.click("#new-log");
	await page.waitForSelector("#chat-input:enabled");
	assert.equal(await page.locator("#logs option").count(), 1);
});
