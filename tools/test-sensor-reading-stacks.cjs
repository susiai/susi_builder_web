"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const { test } = require("node:test");
const { pathToFileURL } = require("node:url");
let chromium;
try { ({ chromium } = require("playwright")); } catch (error) { if (error.code !== "MODULE_NOT_FOUND") throw error; }

test("each sensor can discard any retained reading before delivery", { skip: !chromium }, async t => {
	const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
		args: ["--disable-gpu", "--single-process", "--no-zygote"] });
	t.after(() => browser.close());
	const page = await browser.newPage();
	await page.clock.install();
	await page.goto(pathToFileURL(path.resolve(__dirname, "../docs/robot_configuration_sensors.html")).href);
	await page.waitForSelector("#terminal-toggle:enabled");
	await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 1000)));
	const tags = await page.locator("h2 .sensor-tag").allTextContents();
	assert.equal(tags.length, 9);
	await page.evaluate(async tags => {
		const vfs = await vfsReady;
		for (const tag of tags) {
			const queue = new SensorDeliveryQueue(vfs, tag);
			for (const text of ["First", "Discard", "Last"]) await queue.deliver(text, new Date().toISOString());
			queue.channel?.close();
		}
	}, tags);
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
	assert.deepEqual(await queues(), tags.map(() => []));
	await page.clock.fastForward(10001);
	await page.waitForFunction(() => document.querySelectorAll(".sensor-stack li small").length === 18 &&
		[...document.querySelectorAll(".sensor-stack li small")].every(el => el.textContent === "Available to Chat"));
	assert.deepEqual(await queues(), tags.map(() => ["First", "Last"]));
});
