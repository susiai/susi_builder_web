"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const { test } = require("node:test");
let chromium;
try { ({ chromium } = require("playwright")); } catch (error) { if (error.code !== "MODULE_NOT_FOUND") throw error; }

test("DOM and channel sensors deliver live changes, respect scope and disconnect", { skip: !chromium, timeout: 45000 }, async t => {
	const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
		args: ["--disable-gpu", "--single-process", "--no-zygote"] });
	t.after(() => browser.close());
	const context = await browser.newContext();
	const site = "https://builder.test/";
	await context.route(site + "**", async route => {
		const file = path.join(__dirname, "../docs", new URL(route.request().url()).pathname);
		try { await route.fulfill({ path: file }); } catch { await route.abort(); }
	});
	const page = await context.newPage();
	const errors = [];
	page.on("pageerror", error => errors.push(error.message));
	await page.goto(site + "robot_configuration_sensors.html");
	const field = (name, id) => page.locator("#" + name + "-" + id);
	const toggle = name => field(name, "toggle").click();
	const wait = (name, id, text) => field(name, id).filter({ hasText: text }).waitFor();
	const readings = name => page.evaluate(async key => (await new SensorDeliveryQueue(await vfsReady, key).retained()).filter(row => !row.dismissedAt), name);
	for (const width of [1200, 360]) {
		await page.setViewportSize({ width, height: 900 });
		for (const [name, ids] of [["dom", ["selector", "attribute"]], ["broadcast", ["name", "type"]]]) {
			const button = await field(name, "toggle").boundingBox();
			for (const id of ids) {
				const input = await field(name, id).boundingBox();
				if (width === 1200) assert.deepEqual([button.y, button.height], [input.y, input.height]);
				else assert.deepEqual([button.x, button.width], [input.x, input.width]);
			}
		}
	}
	await field("dom", "address").fill("https://other.example/app");
	await toggle("dom");
	await wait("dom", "error", "same origin");
	await field("dom", "address").fill("browser-lab.html");
	await toggle("dom");
	await wait("dom", "activity", "Watching");
	const app = page.frameLocator("#dom-page iframe");
	await app.locator("#lab-task").fill("Unrelated edit");
	assert.deepEqual(await readings("dom"), []);
	await app.getByRole("button", { name: /Mark complete/ }).click();
	await wait("dom", "delivery", "1 element reading");
	const [reading] = await readings("dom");
	assert.match(reading.before, /1 open/);
	assert.match(reading.after, /0 open/);
	await app.locator("#lab-status").evaluate(node => node.remove());
	await wait("dom", "activity", "Element absent");
	await app.locator("main").evaluate(main => { const p = document.createElement("p"); p.id = "lab-status"; p.textContent = "Finished"; main.append(p); });
	await wait("dom", "delivery", "3 element readings");
	await toggle("dom");
	assert.equal(await page.locator("#dom-page iframe").count(), 0);

	await field("dom", "attribute").fill("aria-busy");
	await toggle("dom");
	await wait("dom", "activity", "Attribute absent");
	await app.locator("#lab-status").evaluate(node => node.setAttribute("aria-busy", "true"));
	await wait("dom", "delivery", "4 element readings");
	assert.equal((await readings("dom")).at(-1).after, "true");

	const sender = await context.newPage();
	await sender.goto(site + "browser-lab.html");
	await toggle("broadcast");
	await wait("broadcast", "activity", "Listening");
	await sender.evaluate(() => {
		const channel = new BroadcastChannel("webstation.runs.v1");
		channel.postMessage({ type: "different", id: 0 });
		channel.postMessage({ type: "changed", id: 1 });
		channel.postMessage({ type: "changed", id: 2 });
		channel.close();
	});
	await wait("broadcast", "delivery", "2 channel readings");
	assert.deepEqual((await readings("broadcast")).map(row => JSON.parse(row.message).id), [1, 2]);
	await toggle("broadcast");
	await sender.evaluate(() => {
		const channel = new BroadcastChannel("webstation.runs.v1");
		channel.postMessage({ type: "changed", id: 3 });
		channel.close();
	});
	await page.reload();
	await wait("broadcast", "delivery", "2 channel readings");
	await wait("dom", "delivery", "4 element readings");
	assert.equal(await field("dom", "attribute").inputValue(), "aria-busy");
	assert.equal(await field("broadcast", "activity").textContent(), "Off");
	await field("broadcast", "dismiss").click();
	await wait("broadcast", "delivery", "1 channel reading");
	await field("broadcast", "name").fill(await page.evaluate(async () => (await vfsReady).databaseName + ":/Sensors/broadcast.json"));
	await toggle("broadcast");
	await wait("broadcast", "error", "delivery queue");
	// Exercise the real publisher used by Coding Agent, without invoking an LLM.
	await field("broadcast", "name").fill("webstation.runs.v1");
	await toggle("broadcast");
	await wait("broadcast", "activity", "Listening");
	await sender.goto(site + "robot_configuration_sensors.html");
	await sender.addScriptTag({ url: site + "js/workstation-state.js" });
	const runId = await sender.evaluate(async () => {
		const store = new WorkspaceRunStore(await vfsReady);
		const run = await store.start({ project: "/Apps/demo/", profile: "builder", prompt: "Test channel delivery." });
		await store.finish(run.id, "completed");
		return run.id;
	});
	await wait("broadcast", "delivery", "3 channel readings");
	const messages = (await readings("broadcast")).map(row => JSON.parse(row.message));
	assert.equal(messages.at(-1).id, runId);
	assert.deepEqual(errors, []);
});

test("Terminal queues submitted lines, preserves failed input, and stops on reload", { skip: !chromium }, async t => {
	const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
		args: ["--disable-gpu", "--single-process", "--no-zygote"] });
	t.after(() => browser.close());
	const page = await browser.newPage();
	const url = require("node:url").pathToFileURL(path.join(__dirname, "../docs/robot_configuration_sensors.html"));
	await page.goto(url.href);
	const input = page.getByLabel("Terminal input", { exact: true });
	const send = page.getByRole("button", { name: "Send line" });
	const toggle = page.locator("#terminal-toggle");
	const waitForDelivery = text => page.locator("#terminal-delivery").filter({ hasText: text }).waitFor();
	await waitForDelivery("Queue empty");
	assert.ok(await input.isDisabled());
	assert.ok(await send.isDisabled());
	for (const width of [1200, 360]) {
		await page.setViewportSize({ width, height: 900 });
		const a = await input.boundingBox(), b = await send.boundingBox();
		if (width === 1200) assert.deepEqual([a.y, a.height], [b.y, b.height]);
		else assert.deepEqual([a.x, a.width], [b.x, b.width]);
	}
	await toggle.click();
	await page.waitForFunction(() => document.activeElement.id === "terminal-input");
	await input.fill("   ");
	await input.press("Enter");
	const first = "<b>Build finished</b>";
	await input.fill(first);
	await waitForDelivery("Queue empty");
	await input.press("Enter");
	await waitForDelivery("1 terminal reading");
	assert.equal(await input.inputValue(), "");
	assert.equal(await page.locator("#terminal-readings .sensor-reading").first().innerHTML(), "&lt;b&gt;Build finished&lt;/b&gt;");
	await input.fill("Ready");
	await send.click();
	await waitForDelivery("2 terminal readings");

	// On a failed write the submitted line remains available for a retry.
	await page.evaluate(async () => {
		const vfs = await window.vfsReady, update = vfs.update;
		vfs.update = function (...args) {
			if (args[0] !== "/Sensors/terminal.json") return update.apply(this, args);
			vfs.update = update;
			throw new Error("Write failed");
		};
	});
	await input.fill("Retry this line");
	await input.press("Enter");
	await page.getByRole("alert").filter({ hasText: "Write failed" }).waitFor();
	assert.ok(await input.isDisabled());
	assert.equal(await input.inputValue(), "Retry this line");
	await toggle.click();
	await send.click();
	await waitForDelivery("3 terminal readings");
	await toggle.click();
	assert.ok(await input.isDisabled());
	await page.reload();
	await waitForDelivery("3 terminal readings");
	assert.ok(await send.isDisabled());
	const stack = page.locator("#terminal-readings");
	assert.deepEqual(await stack.locator(".sensor-reading").allTextContents(), ["Retry this line", "Ready", first]);
	for (const line of ["Ready", first, "Retry this line"]) {
		const row = stack.locator("li").filter({ has: page.getByText(line, { exact: true }) });
		assert.ok(Date.parse(await row.locator("time").getAttribute("datetime")));
		await row.getByRole("button", { name: "Delete reading" }).click();
		await row.waitFor({ state: "detached" });
	}
	await waitForDelivery("Queue empty");
});
