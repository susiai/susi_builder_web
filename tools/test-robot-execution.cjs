"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const { test } = require("node:test");
const { pathToFileURL } = require("node:url");
let chromium;
try { ({ chromium } = require("playwright")); } catch (error) { if (error.code !== "MODULE_NOT_FOUND") throw error; }

for (const webLocks of [true, false]) test("Dashboard and Automation share conversations and interrupted sensor turns " +
	(webLocks ? "with Web Locks" : "with IndexedDB locking"), { skip: !chromium, timeout: 90000 }, async t => {
	const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
		args: ["--disable-gpu", "--single-process", "--no-zygote"] });
	t.after(() => browser.close());
	const context = await browser.newContext();
	if (!webLocks) await context.addInitScript(() => Object.defineProperty(navigator, "locks", { value: undefined }));
	const dashboard = await context.newPage(), workbench = await context.newPage();
	const url = file => pathToFileURL(path.resolve(__dirname, "../docs/" + file + ".html")).href;
	const endpoint = "http://localhost:11434";
	const manual = [], readings = [], errors = [];
	let retryManual = false;
	for (const page of [dashboard, workbench]) page.on("pageerror", error => errors.push(error.message));
	const interrupted = Promise.withResolvers(), release = Promise.withResolvers();
	await context.route(endpoint + "/**", async route => {
		const messages = route.request().postDataJSON()?.messages;
		if (!messages) return route.fulfill({ json: { data: [{ id: "paired" }] } });
		const last = messages.at(-1);
		let content;
		if (last.role === "tool") {
			const text = JSON.parse(last.content).text;
			readings.push(text);
			if (text === "Hold this reading" && readings.filter(value => value === text).length === 1) {
				interrupted.resolve(route.request().frame().page());
				await release.promise;
			}
			content = "Observed " + text;
		} else {
			manual.push(messages);
			content = "Heard " + last.content;
			if (last.content === "Try again" && !retryManual) { retryManual = true; content = ""; }
		}
		await route.fulfill({ json: { choices: [{ finish_reason: "stop", message: { role: "assistant", content } }] } }).catch(() => {});
	});
	await dashboard.goto(url("robot"));
	await dashboard.evaluate(async endpoint => {
		const vfs = await vfsReady, store = new AutomationStorage(vfs);
		await store.createInstance("Automation/Test", { sensors: ["terminal"], tools: [], robot: { emitters: [] },
			useCase: "Test", systemPrompt: "Reply.", mission: "", knowledge: "" }, "Pair");
		await llmClient.createConfigStore(vfs).write({ chatProvider: "api", apihost: endpoint, model: "paired", workerEdit: { action: "add" } });
		await new WorkspaceConfigStore(vfs).update(config => {
			const worker = config.workers[config.defaultWorker];
			worker.models = worker.models.filter(item => item.model === "paired");
			return config;
		});
		store.channel?.close();
	}, endpoint);
	await dashboard.goto(url("robot") + "?name=Pair");
	await workbench.goto(url("robot_build_automation") + "?name=Pair");
	await dashboard.getByRole("button", { name: "Activate Robot" }).click();
	async function ask(text) {
		await dashboard.locator("#robot-message-input").fill(text);
		await dashboard.locator("#robot-message-send").click();
		await dashboard.locator("#robot-latest-reply").getByText("Heard " + text, { exact: true }).waitFor();
	}
	async function deliver(text) {
		await dashboard.evaluate(async text => {
			const vfs = await vfsReady, queue = new SensorDeliveryQueue(vfs, "terminal");
			try {
				await queue.deliver(text, new Date().toISOString());
				await vfs.update(queue.path, raw => JSON.stringify(JSON.parse(raw).map(row =>
					row.text === text ? { ...row, reviewUntil: Date.now() - 1 } : row)));
				await queue.releaseReviewed();
			} finally { queue.channel?.close(); }
		}, text);
	}
	async function until(check) {
		const deadline = Date.now() + 12000;
		while (!await check()) {
			if (Date.now() > deadline) assert.fail("Timed out waiting for the saved turn or its execution host.");
			await new Promise(resolve => setTimeout(resolve, 40));
		}
	}
	const waitIdle = page => until(() => page.evaluate(async () =>
		![...await sensorProcessing.active(await vfsReady)].some(key => key.startsWith("agent/") || key.startsWith("execution/"))));

	await ask("Remember cobalt");
	const firstHref = await dashboard.locator("#robot-manual-log").getAttribute("href");
	await waitIdle(dashboard);
	await deliver("First reading");
	await dashboard.locator("#robot-latest-reply").getByText("Observed First reading").waitFor();
	await ask("What color?");
	assert.deepEqual(manual.at(-1).filter(m => m.role === "user").map(m => m.content), ["Remember cobalt", "What color?"]);
	assert.ok(!JSON.stringify(manual.at(-1)).includes("First reading"));
	await dashboard.locator("#robot-new-conversation").click();
	await dashboard.waitForFunction(href => document.getElementById("robot-manual-log").getAttribute("href") !== href, firstHref);
	await ask("Fresh start");
	assert.deepEqual(manual.at(-1).filter(m => m.role === "user").map(m => m.content), ["Fresh start"]);
	await workbench.goto(new URL(firstHref, dashboard.url()).href);
	assert.equal(await workbench.locator("#logs:enabled").inputValue(), new URLSearchParams(firstHref.split("?")[1]).get("log"));
	await workbench.getByText("Heard What color?", { exact: true }).waitFor();
	for (const width of [360, 1280]) {
		await dashboard.setViewportSize({ width, height: 900 });
		const [input, send] = await dashboard.evaluate(() => ["robot-message-input", "robot-message-send"].map(id => document.getElementById(id).getBoundingClientRect().toJSON()));
		if (width === 360) { assert.equal(input.left, send.left); assert.equal(input.right, send.right); }
		else { assert.equal(input.top, send.top); assert.equal(input.bottom, send.bottom); }
	}
	// A failed manual turn retains its reason and can be continued by the other host.
	await dashboard.locator("#robot-message-input").fill("Try again");
	await dashboard.locator("#robot-message-send").click();
	await dashboard.locator("#robot-agent-error").filter({ hasText: /empty/i }).waitFor();
	const failedHref = await dashboard.locator("#robot-manual-log").getAttribute("href");
	await workbench.goto(new URL(failedHref, dashboard.url()).href);
	await workbench.locator("#chat-status").filter({ hasText: /empty/i }).waitFor();
	await workbench.getByRole("button", { name: "Continue reply" }).click();
	await dashboard.locator("#robot-latest-reply").getByText("Heard Try again", { exact: true }).waitFor();
	await waitIdle(dashboard);
	await deliver("Hold this reading");
	const owner = await interrupted.promise;
	const other = owner === dashboard ? workbench : dashboard;
	const host = owner === dashboard ? "Dashboard" : "Automation";
	await other.locator(other === workbench ? "#execution-status" : "#robot-activity-log").filter({ hasText: host }).waitFor();
	await other.getByRole("button", { name: other === workbench ? "Stop robot" : "Terminate Robot", exact: true }).click();
	await other.getByRole("button", { name: other === workbench ? "Start robot" : "Activate Robot", exact: true }).waitFor();
	await owner.close();
	release.resolve();
	await other.getByRole("button", { name: other === workbench ? "Start robot" : "Activate Robot", exact: true }).click();
	await until(() => other.evaluate(async () => {
		const vfs = await vfsReady;
		const logs = await vfs.fileSystem.readdir("/Agents/Pair/Log");
		const rows = await Promise.all(logs.map(file => vfs.getasync("/Agents/Pair/Log/" + file)));
		return rows.flatMap(raw => JSON.parse(raw)).filter(row => row.content === "Observed Hold this reading").length === 1;
	}));
	assert.deepEqual(readings, ["First reading", "Hold this reading", "Hold this reading"]);
	assert.deepEqual(errors, []);
});
