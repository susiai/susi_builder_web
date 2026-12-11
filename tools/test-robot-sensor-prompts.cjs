"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const { test } = require("node:test");
const { pathToFileURL } = require("node:url");
let chromium;
try { ({ chromium } = require("playwright")); } catch (error) { if (error.code !== "MODULE_NOT_FOUND") throw error; }

test("robot prompts are copied on activation, editable by their owner and used per recipient", { skip: !chromium }, async t => {
	const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
		args: ["--disable-gpu", "--single-process", "--no-zygote"] });
	t.after(() => browser.close());
	const page = await browser.newPage(), errors = [];
	page.on("pageerror", error => errors.push(error.message));
	const url = file => pathToFileURL(path.resolve(__dirname, "../docs/" + file + ".html")).href;
	await page.goto(url("robot"));
	const created = await page.evaluate(async () => {
		const store = new AutomationStorage(await vfsReady);
		await pageSettings.save("sensorPrompts", { terminal: "Creation time default." });
		for (const name of ["Alpha", "Beta"]) {
			const robot = await store.createInstance("Automation/Test", { sensors: ["terminal", "camera"], tools: [], robot: { emitters: [] } }, name);
			await store.setInput(robot, "camera", "pause");
		}
		await pageSettings.save("sensorPrompts", { terminal: "Activation time default." });
		store.channel?.close();
		return (await store.instances()).every(agent => agent.data.sensorConfig === undefined);
	});
	assert.ok(created);
	await page.goto(url("robot_build_automation") + "?name=Alpha");
	await page.getByRole("link", { name: "Robot sensors" }).click();
	const pencil = page.getByRole("button", { name: "Edit Terminal settings and prompts" });
	await pencil.click();
	const field = page.locator("#robot-prompt-terminal");
	const editor = page.getByRole("dialog", { name: "Terminal settings and prompts" });
	await page.waitForFunction(() => document.getElementById("robot-prompt-terminal")?.value === "Activation time default.");
	assert.ok(!await field.isEditable());
	assert.equal(await editor.getByLabel("Image change threshold (%)").count(), 0);
	await page.keyboard.press("Escape");
	assert.ok(await pencil.evaluate(button => button === document.activeElement));
	await page.getByRole("button", { name: "Activate Robot" }).click();
	await pencil.click();
	await page.waitForFunction(() => !document.getElementById("robot-prompt-terminal").readOnly);
	await field.fill("Alpha instructions.");
	for (const width of [1280, 360]) {
		await page.setViewportSize({ width, height: 900 });
		const input = await field.boundingBox(), save = await editor.getByRole("button", { name: "Save settings" }).boundingBox();
		assert.ok(save.y >= input.y + input.height);
		assert.equal(input.x, save.x);
		if (width === 360) assert.equal(input.width, save.width);
	}
	await editor.getByRole("button", { name: "Save settings" }).click();
	await editor.getByText("Settings saved for this robot.").waitFor();
	await field.fill("Unsaved dashboard draft.");
	await page.evaluate(async () => {
		const vfs = await vfsReady, store = new AutomationStorage(vfs);
		const alpha = (await store.instances()).find(agent => agent.name === "Alpha");
		const profile = customAgentProfile(new AgentDefinition(alpha.data.source, alpha.data));
		const saved = await new WorkspaceConfigStore(vfs).read(), signal = new AbortController().signal;
		const { registry } = await buildRobotReplyTools(profile, alpha.data, saved, { chatProvider: "api", model: "test" }, vfs, signal, { store, agent: alpha });
		const call = (name, args) => registry.runTool({ function: { name, arguments: JSON.stringify(args) } }, { signal });
		const config = await call("read_sensor_configuration", {});
		await call("edit_sensor_setting", { sensor: "terminal", key: "retentionSeconds",
			previous: config.terminal.settings.retentionSeconds, value: 42 });
		const current = await call("read_sensor_prompts", {});
		await call("edit_sensor_prompt", { key: "terminal", previous: current.terminal, prompt: "Alpha revised." });
		store.channel?.close();
	});
	await editor.getByRole("button", { name: "Save settings" }).click();
	await editor.getByText(/Action prompt changed/).waitFor();
	assert.equal(await field.inputValue(), "Unsaved dashboard draft.");
	await editor.getByRole("button", { name: "Reload saved settings" }).click();
	await page.waitForFunction(() => document.getElementById("robot-prompt-terminal").value === "Alpha revised.");
	await field.fill("Discard this draft when Terminal is removed.");
	await page.evaluate(async () => {
		const store = new AutomationStorage(await vfsReady);
		const alpha = (await store.instances()).find(agent => agent.name === "Alpha");
		await store.setInput(alpha, "terminal", "remove");
		store.channel?.close();
	});
	await editor.waitFor({ state: "hidden" });
	await pencil.waitFor({ state: "hidden" });
	await page.getByText("Manage robot inputs", { exact: true }).click();
	const terminal = page.getByRole("checkbox", { name: "Terminal" });
	await terminal.check();
	await pencil.click();
	assert.equal(await field.inputValue(), "Alpha revised.");
	await editor.getByRole("button", { name: "Close" }).click();
	await terminal.uncheck();
	await pencil.waitFor({ state: "hidden" });
	await page.getByRole("button", { name: "Edit Camera settings and prompts" }).click();
	await page.getByRole("dialog", { name: "Camera settings and prompts" }).getByLabel("Image change threshold (%)").waitFor();
	assert.equal(await field.count(), 0);
	await page.goto(url("robot"));
	const result = await page.evaluate(async () => {
		const vfs = await vfsReady, store = new AutomationStorage(vfs);
		const [alpha, beta] = await store.instances();
		await pageSettings.save("sensorPrompts", { terminal: "Beta instructions.", camera: "Observe the light." });
		await store.setAwake(alpha, false);
		await store.setInput(alpha, "terminal", "remove");
		await store.setInput(alpha, "terminal", "assign");
		await store.setAwake(alpha, true);
		await store.setAwake(beta, true);
		const beforeResume = (await store.definition(alpha)).sensorConfig;
		await store.setInput(alpha, "camera", "resume");
		const afterResume = (await store.definition(alpha)).sensorConfig;
		// Previously running robots can receive a shared source before a dashboard opens.
		const legacy = await store.createInstance("Automation/Test", { sensors: ["terminal"], tools: [] }, "Legacy");
		await vfs.update(store.definitionPath(legacy.name), raw => JSON.stringify({ ...JSON.parse(raw), awake: true }));
		await pageSettings.save("sensorPrompts", { terminal: "Legacy activation." });
		const queue = new SensorDeliveryQueue(vfs, "terminal");
		const row = { id: crypto.randomUUID(), capturedAt: new Date(Date.now() + 1).toISOString(),
			sensor: "terminal", text: "One shared reading", automationPrompt: "Legacy capture prompt", agentReceipts: [] };
		await vfs.update(queue.path, () => JSON.stringify([row]));
		await store.collect(queue, new AbortController().signal, [row]);
		const prompts = {};
		for (const receipt of (await queue.stored())[0].agentReceipts) {
			const messages = JSON.parse(await vfs.getasync(store.logPath({ name: receipt.name }, receipt.log)));
			prompts[receipt.name] = messages[0].content;
		}
		queue.channel?.close(); store.channel?.close();
		return { beforeResume, afterResume, prompts, legacy: (await store.definition(legacy)).sensorConfig };
	});
	assert.deepEqual(result.beforeResume, { terminal: { prompts: { action: "Alpha revised." }, settings: { retentionSeconds: 42 } } });
	assert.deepEqual(result.afterResume.camera, { prompts: { action: "Observe the light." }, settings: { thresholdPercent: 10, intervalMs: 250, retentionSeconds: 60 } });
	assert.deepEqual(result.prompts, { Alpha: "Alpha revised.", Beta: "Beta instructions.", Legacy: "Legacy capture prompt" });
	assert.equal(result.legacy, undefined);
	const stored = await page.evaluate(async () => {
		const vfs = await vfsReady, store = new AutomationStorage(vfs);
		const robot = await store.createInstance("Automation/Test", { sensors: ["camera"], tools: [] }, "Older");
		await vfs.update(store.definitionPath(robot.name), raw => JSON.stringify({
			...JSON.parse(raw), sensorPrompts: { "continuation-urgency": "Rate the remaining work.", continuation: "Resume the checklist." },
			sensorConfig: { continuation: { settings: { futureSetting: 8 } } }
		}));
		await pageSettings.save("sensors", { continuationMinutes: 7 });
		const before = await vfs.getasync(store.definitionPath(robot.name));
		const data = await store.definition(robot);
		const edit = (group, key, before, value) => ({ group, key, before, value });
		let error;
		try {
			await store.saveSensorConfig(robot, "continuation", [edit("prompts", "action", undefined, "Discarded edit"),
				edit("settings", "waitMinutes", 7, 0)]);
		} catch (failure) { error = failure.message; }
		const current = JSON.parse(await vfs.getasync(store.definitionPath(robot.name)));
		store.channel?.close();
		return { data: data.sensorConfig, unchanged: before === await vfs.getasync(store.definitionPath(robot.name)), prompts: current.sensorPrompts, error };
	});
	assert.match(stored.error, /Invalid.*Wait/);
	assert.ok(stored.unchanged);
	assert.equal(stored.prompts.continuation, "Resume the checklist.");
	assert.deepEqual(stored.data, { continuation: { settings: { futureSetting: 8 } } });
	assert.deepEqual(errors, []);
});
