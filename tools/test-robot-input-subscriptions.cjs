"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const { test } = require("node:test");
const { pathToFileURL } = require("node:url");
let chromium;
try { ({ chromium } = require("playwright")); } catch (error) { if (error.code !== "MODULE_NOT_FOUND") throw error; }

test("robot subscriptions persist across dashboards and resume with fresh readings", { skip: !chromium }, async t => {
	const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
		args: ["--disable-gpu", "--single-process", "--no-zygote"] });
	t.after(() => browser.close());
	const context = await browser.newContext();
	context.setDefaultTimeout(7500);
	const a = await context.newPage(), other = await context.newPage();
	const url = pathToFileURL(path.resolve(__dirname, "../docs/robot.html")).href;
	await a.goto(url);
	await a.evaluate(async () => {
		const store = new AutomationStorage(await vfsReady);
		await store.create("Automation/lookout", "One");
		await store.create("Automation/lookout", "Two");
		store.channel?.close();
	});
	await Promise.all([a, other].map(page => page.goto(url + "?name=One")));
	const pause = page => page.getByRole("button", { name: "Pause Camera input for this robot" });
	const resume = page => page.getByRole("button", { name: "Resume Camera input for this robot" });
	await pause(a).click();
	await resume(other).waitFor();
	await other.reload();
	await resume(other).waitFor();
	await a.locator("summary").filter({ hasText: "Manage robot inputs" }).click();
	await a.locator('#robot-input-choices input[value="terminal"]').check();
	await other.locator('[data-sensor="terminal"]').waitFor();
	await a.locator('#robot-input-choices input[value="terminal"]').uncheck();
	await other.locator('[data-sensor="terminal"]').waitFor({ state: "hidden" });
	// Keep delivery deterministic. No runner consumes pending turns in the gallery.
	await a.goto(url);
	await other.close();
	const recipients = await a.evaluate(async () => {
		const vfs = await vfsReady, store = new AutomationStorage(vfs);
		const queue = new SensorDeliveryQueue(vfs, "camera");
		const [one, two] = await store.instances();
		const logReading = async (id, capturedAt) => {
			const row = { id, sensor: "camera", text: id, capturedAt, automationPrompt: "Observe.", agentReceipts: [] };
			await vfs.update(queue.path, previous => JSON.stringify([...JSON.parse(previous ?? "[]"), row]));
			await store.collect(queue, new AbortController().signal, [row]);
			return (await queue.stored()).find(item => item.id === id).agentReceipts.map(item => item.name);
		};
		await store.setAwake(one, true);
		await store.setAwake(two, true);
		const during = new Date().toISOString();
		const paused = await logReading("during-pause", during);
		await store.setInput(one, "camera", "resume");
		const delayed = await logReading("late-transcription", during);
		await store.setAwake(one, false);
		const offline = new Date(Date.now() + 1).toISOString();
		await logReading("while-stopped", offline);
		await store.setAwake(one, true);
		const retained = (await queue.stored()).find(row => row.id === "while-stopped");
		await store.collect(queue, new AbortController().signal, [retained]);
		const catchesUp = (await queue.stored()).find(row => row.id === retained.id).agentReceipts
			.some(receipt => receipt.name === "One" && receipt.log);
		const fresh = await logReading("after-resume", new Date(Date.now() + 1).toISOString());
		queue.channel?.close(); store.channel?.close();
		return { paused, delayed, fresh, catchesUp };
	});
	assert.deepEqual(recipients, { paused: ["Two"], delayed: ["Two"], fresh: ["One", "Two"], catchesUp: true });
});

test("denied camera access leaves automatic processing on and both views report capture separately", { skip: !chromium }, async t => {
	const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
		args: ["--disable-gpu", "--single-process", "--no-zygote"] });
	t.after(() => browser.close());
	const context = await browser.newContext();
	context.setDefaultTimeout(7500);
	await context.addInitScript(() => {
		navigator.mediaDevices.getUserMedia = async () => { throw new DOMException("Camera permission denied", "NotAllowedError"); };
	});
	const page = await context.newPage();
	const url = file => pathToFileURL(path.resolve(__dirname, "../docs", file + ".html")).href;
	await page.goto(url("robot"));
	await page.evaluate(async () => {
		const store = new AutomationStorage(await vfsReady);
		await store.create("Automation/lookout", "Gate");
		store.channel?.close();
	});
	await page.goto(url("robot") + "?name=Gate");
	await page.getByRole("button", { name: "Activate Robot" }).click();
	await page.locator('[data-sensor="camera"] .sensor-fault').filter({ hasText: /allow camera access/i }).waitFor();
	await page.getByRole("button", { name: "Terminate Robot" }).waitFor();
	const workbench = await context.newPage();
	await workbench.goto(url("robot_build_automation") + "?name=Gate");
	await workbench.locator("#capture-status").filter({ hasText: "Camera · no live report" }).waitFor();
	assert.ok((await workbench.locator("#agent-state").innerText()).includes("Automatic processing on"));
	for (const width of [1280, 360]) {
		await page.setViewportSize({ width, height: 900 });
		const button = await page.getByRole("button", { name: "Pause Camera input for this robot" }).boundingBox();
		assert.ok(button.width && button.x >= 0 && button.x + button.width <= width);
	}
	await page.getByRole("button", { name: "Terminate Robot" }).click();
	await page.getByRole("button", { name: "Activate Robot" }).waitFor();
	await page.close();
	await workbench.locator("#agent-state").filter({ hasText: "Stopped · Manual chat available" }).waitFor();
});
