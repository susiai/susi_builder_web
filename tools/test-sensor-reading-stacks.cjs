"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const { test } = require("node:test");
const { pathToFileURL } = require("node:url");
let chromium;
try { ({ chromium } = require("playwright")); } catch (error) { if (error.code !== "MODULE_NOT_FOUND") throw error; }

test("all capture sensors dispatch and expose accepted readings with the clock stopped", { skip: !chromium }, async t => {
	const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
		args: ["--disable-gpu", "--single-process", "--no-zygote"] });
	t.after(() => browser.close());
	const page = await browser.newPage();
	await page.clock.install();
	await page.goto(pathToFileURL(path.resolve(__dirname, "../docs/robot_configuration_sensors.html")).href);
	await page.waitForSelector("#terminal-toggle:enabled");
	await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 1000)));
	const tags = await page.locator("section:has(.sensor-stack) h2 .sensor-tag").allTextContents();
	assert.equal(tags.length, 9);
	const delivered = await page.evaluate(async tags => {
		const delivered = [];
		const vfs = await vfsReady;
		for (const tag of tags) {
			const queue = new SensorDeliveryQueue(vfs, tag);
			queue.addEventListener("deliver", event => delivered.push([tag, event.detail.text]));
			for (const text of ["First", "Discard", "Last"]) await queue.deliver(text, new Date().toISOString());
			queue.channel?.close();
		}
		return delivered;
	}, tags);
	assert.deepEqual(delivered, tags.flatMap(tag => ["First", "Discard", "Last"].map(text => [tag, text])));
	for (const tag of tags) {
		const list = page.locator(tag === "microphone" ? "#sensor-transcripts" : "#" + tag + "-readings");
		const remove = list.locator("li").filter({ has: page.getByText("Discard", { exact: true }) });
		await remove.waitFor();
		assert.deepEqual(await list.locator(".sensor-reading").allTextContents(), ["Last", "Discard", "First"]);
		await remove.getByRole("button").click();
		await remove.waitFor({ state: "detached" });
	}
	await page.reload();
	await page.waitForSelector("#terminal-toggle:enabled");
	const queues = () => page.evaluate(async tags => {
		const vfs = await vfsReady;
		return Promise.all(tags.map(async tag => {
			const queue = new SensorDeliveryQueue(vfs, tag);
			try { return (await queue.readings()).map(row => row.text); }
			finally { queue.channel?.close(); }
		}));
	}, tags);
	await page.waitForFunction(() => document.querySelectorAll(".sensor-stack li small").length === 18 &&
		[...document.querySelectorAll(".sensor-stack li small")].every(el => el.textContent === "Available to Chat"));
	assert.deepEqual(await queues(), tags.map(() => ["First", "Last"]));
	await page.clock.fastForward(59999);
	assert.deepEqual(await queues(), tags.map(() => ["First", "Last"]));
	await page.clock.fastForward(1);
	assert.deepEqual(await queues(), tags.map(() => []));
	await page.waitForFunction(() => !document.querySelector(".sensor-stack li"));
	// A stored deadline from an older workspace must neither block handoff nor require a rewrite.
	await page.goto(new URL("robot.html", page.url()).href);
	const compatibility = await page.evaluate(async () => {
		const vfs = await vfsReady, queue = new SensorDeliveryQueue(vfs, "microphone"), store = new AutomationStorage(vfs);
		try {
			const agent = await store.createInstance("Automation/Test", { sensors: ["microphone"], tools: [] }, "Listener");
			await store.setAwake(agent, true);
			const row = { id: crypto.randomUUID(), sensor: "microphone", text: "Earlier transcript",
				capturedAt: new Date().toISOString(), reviewUntil: Date.now() + 10000 };
			const original = JSON.stringify([row]);
			await vfs.update(queue.path, () => original);
			const [available] = await queue.readings();
			const unchanged = (await vfs.getasync(queue.path)) === original;
			await store.collect(queue, new AbortController().signal);
			const [saved] = JSON.parse(await vfs.getasync(queue.path));
			return { available: available?.id === row.id, unchanged, received: saved.agentReceipts?.map(r => r.name) };
		} finally { store.channel?.close(); queue.channel?.close(); }
	});
	assert.deepEqual(compatibility, { available: true, unchanged: true, received: ["Listener"] });
});
