"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const { test } = require("node:test");
const { pathToFileURL } = require("node:url");
let chromium;
try { ({ chromium } = require("playwright")); } catch (error) { if (error.code !== "MODULE_NOT_FOUND") throw error; }

async function until(read) {
	const deadline = Date.now() + 10000;
	for (;;) {
		const value = await read();
		if (value) return value;
		if (Date.now() > deadline) assert.fail("Timed out waiting for the workspace change.");
		await new Promise(resolve => setTimeout(resolve, 40));
	}
}

test("sensor sessions rotate, consolidate safely and recall private knowledge", { skip: !chromium, timeout: 60000 }, async t => {
	const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
		args: ["--disable-gpu", "--single-process", "--no-zygote"] });
	t.after(() => browser.close());
	const context = await browser.newContext(), page = await context.newPage();
	const errors = [], rounds = [], lessons = [];
	page.on("pageerror", error => errors.push(error.message));
	const first = Promise.withResolvers(), release = Promise.withResolvers();
	let failLearning = true;
	const endpoint = "http://localhost:11434";
	await context.route(endpoint + "/**", async route => {
		const body = route.request().postDataJSON(), last = body?.messages?.at(-1);
		if (!last) return route.fulfill({ json: { data: [{ id: "example" }] } });
		let content = "Sensor reply " + (rounds.length + 1), tool_calls;
		if (!body.stream) {
			assert.ok(!body.tools?.length);
			lessons.push(last.content);
			content = failLearning ? "" : "The greenhouse orchid bloomed after watering.";
		} else {
			rounds.push(body.messages);
			if (rounds.length === 1) { first.resolve(); await release.promise; }
			if (last.content === "Recall the orchid.") {
				assert.ok(body.tools.some(tool => tool.function.name === "search_agent_knowledge"));
				tool_calls = [{ id: "call_lookup", type: "function", function: { name: "search_agent_knowledge", arguments: '{"query":"ORCHID"}' } }];
				content = "";
			}
			if (last.tool_call_id === "call_lookup") {
				const result = JSON.parse(last.content);
				assert.ok(result.matches.every(match => match.path.startsWith("Knowledge/Experiences/")));
				content = "Found the orchid experience.";
			}
		}
		await route.fulfill({ json: { choices: [{ message: { role: "assistant", content, ...(tool_calls && { tool_calls }) },
			finish_reason: tool_calls ? "tool_calls" : "stop" }] } });
	});
	const url = pathToFileURL(path.resolve(__dirname, "../docs/robot_build_automation.html")).href;
	await page.clock.install();
	await page.goto(url);
	const root = await page.evaluate(async endpoint => {
		const vfs = await vfsReady, config = new WorkspaceConfigStore(vfs);
		const definitions = await AgentDefinitions.open(config);
		await definitions.create("Automation/Grower", { useCase: "Garden", mission: "", knowledge: "", systemPrompt: "Summarize.", sensors: ["terminal", "camera"], tools: [] });
		await llmClient.createConfigStore(vfs).write({ chatProvider: "api", apihost: endpoint, model: "example", workerEdit: { action: "add" } });
		await config.update(data => {
			const worker = data.workers[data.defaultWorker];
			worker.models = worker.models.filter(model => model.model === "example");
			return data;
		});
		const store = new AutomationStorage(vfs), agent = await store.create("Automation/Grower");
		window.queues = { terminal: new SensorDeliveryQueue(vfs, "terminal"), camera: new SensorDeliveryQueue(vfs, "camera") };
		return store.root(agent.name);
	}, endpoint);
	const logSettings = page.locator("#log-picker").getByRole("button", { name: "Log settings" });
	await page.locator("#log-limits").filter({ hasText: "8 readings per log · 15 min pause" }).waitFor();
	await page.setViewportSize({ width: 360, height: 900 });
	await page.click("#chat-project-toggle");
	await logSettings.click();
	const policy = page.locator("#history-policy");
	for (const width of [1280, 360]) {
		await page.setViewportSize({ width, height: 900 });
		const boxes = await policy.evaluate(form => [...form.querySelectorAll("input,button")].map(el => el.getBoundingClientRect().toJSON()));
		for (const input of boxes.slice(0, -1)) {
			const button = boxes.at(-1);
			if (width === 1280) { assert.equal(input.top, button.top); assert.equal(input.bottom, button.bottom); }
			else { assert.equal(input.left, button.left); assert.equal(input.right, button.right); }
		}
	}
	await page.setViewportSize({ width: 1280, height: 900 });
	async function limits(idle, count) {
		if (!await policy.isVisible()) await page.click("#learning-settings");
		await policy.locator("[name=idleSeconds]").fill(String(idle));
		await policy.locator("[name=maxReadings]").fill(String(count));
		await policy.locator("[name=keepLogs]").fill("1");
		await policy.getByRole("button").click();
		await until(() => page.evaluate(async ({ root, idle, count }) => {
			const data = JSON.parse(await (await vfsReady).getasync(root + "agent.json"));
			return data.sensorHistory?.idleSeconds === idle && data.sensorHistory.maxReadings === count;
		}, { root, idle, count }));
	}
	await limits(300, 2);
	await page.locator("#log-limits").filter({ hasText: "2 readings per log · 5 min pause" }).waitFor();
	const manualLog = await page.locator("#logs").inputValue();
	await page.getByRole("button", { name: "Start robot" }).click();
	const send = async (text, time = Date.now(), sensor = "terminal") => {
		// A reply can be on disk while its receiver is still completing the turn.
		await until(() => page.evaluate(async tag => !(await queues[tag].busyRecipients()).agents.length, sensor));
		await page.evaluate(async ({ text, time, sensor }) => {
			const image = sensor === "camera" && await new Promise(resolve => document.createElement("canvas").toBlob(resolve, "image/jpeg"));
			await queues[sensor].deliver({ text }, new Date(time).toISOString(), undefined, image);
		}, { text, time, sensor });
		await page.clock.fastForward(10001);
		return until(() => page.evaluate(async ({ root, sensor, text }) => {
			const vfs = await vfsReady;
			for (const name of await vfs.fileSystem.readdir(root + "Log")) {
				const messages = JSON.parse(await vfs.getasync(root + "Log/" + name));
				if (sensorObservations(messages).some(({ row }) => row.sensor === sensor && row.text === text)) return name.slice(0, -5);
			}
		}, { root, sensor, text }));
	};
	const read = file => page.evaluate(async path => {
		try { return await (await vfsReady).getasync(path); } catch (e) { if (e === "Key not found") return null; throw e; }
	}, root + file);
	const a = await send("Orchid watered.");
	await first.promise;
	await page.evaluate(() => queues.terminal.deliver("Missed while busy", new Date().toISOString()));
	release.resolve();
	await until(async () => JSON.parse(await read("Log/" + a + ".json")).at(-1)?.content === "Sensor reply 1");
	await page.clock.fastForward(10001);
	const skipped = await page.evaluate(async () => (await queues.terminal.retained()).find(row => row.text === "Missed while busy"));
	assert.equal(skipped.agentReceipts[0].skipped, "busy");
	const b = await send("Orchid blooming.", Date.now(), "camera");
	assert.equal(a, b);
	await until(async () => JSON.parse(await read("Log/" + a + ".json")).at(-1)?.content === "Sensor reply 2");
	// This session closes after its second reading. Deliver the next one after the
	// learning attempt has finished so the deliberate skip-while-busy rule does not apply.
	await until(async () => JSON.parse(await read("sensor-history.json")).some(row => row.log === a && row.learningRetry));
	const c = await send("Temperature stable.");
	assert.notEqual(a, c);
	await page.locator("#chat-status").filter({ hasText: "Learning paused." }).waitFor();
	await page.click("#learning-settings");
	await page.locator("#learning-status").filter({ hasText: "Learning paused." }).waitFor();
	assert.ok(await read("Log/" + a + ".json"));
	assert.equal(await read("Knowledge/Experiences/" + a + ".md"), null);
	assert.ok(lessons[0].includes("Orchid watered.") && lessons[0].includes("Orchid blooming."));
	failLearning = false;
	await page.click("#retry-learning");
	const note = await until(() => read("Knowledge/Experiences/" + a + ".md"));
	assert.ok(note.includes("## Sources") && note.includes(a) && note.includes(" · terminal · ") && note.includes(" · camera · "));
	const transcript = JSON.parse(await read("Log/" + a + ".json"));
	assert.deepEqual(transcript.map(m => m.role), ["system", "user", "assistant", "tool", "assistant", "user", "assistant"]);
	assert.deepEqual(rounds[1].at(-1).content.map(part => part.type), ["text", "text", "image_url"]);
	assert.ok(rounds[1].some(m => m.content === "Sensor reply 1"));
	assert.ok(!rounds[0].some(m => m.content?.includes?.("Orchid blooming.")));
	assert.ok(!JSON.stringify(rounds).includes("Missed while busy"));
	await limits(1, 8);
	await until(() => read("Knowledge/Experiences/" + c + ".md"));
	await until(async () => (await read("Log/" + a + ".json")) === null);
	assert.ok(await read("Log/" + manualLog + ".json"));
	assert.ok(await read("Log/" + c + ".json"));
	await page.selectOption("#logs", manualLog);
	await page.fill("#chat-input", "Recall the orchid.");
	await page.click("#chat-send");
	await page.getByText("Found the orchid experience.", { exact: true }).waitFor();
	// An edited note protects the raw log when the next clean session is learned.
	const cNote = "Knowledge/Experiences/" + c + ".md";
	await page.evaluate(async path => (await vfsReady).update(path, value => value + "\nUser annotation"), root + cNote);
	await limits(300, 8);
	const tomorrow = Date.now() + 86400000;
	const d = await send("Different day", tomorrow);
	assert.notEqual(d, c);
	await until(async () => JSON.parse(await read("Log/" + d + ".json")).at(-1)?.role === "assistant");
	const e = await send("Evening reading", tomorrow + 3600000);
	assert.notEqual(e, d, "capture-time gaps rotate sessions even when delivered consecutively");
	await until(() => read("Knowledge/Experiences/" + d + ".md"));
	await until(async () => JSON.parse(await read("sensor-history.json")).some(record => record.log === c && record.learned?.keep));
	assert.ok(await read("Log/" + c + ".json"));
	assert.ok((await read(cNote)).endsWith("User annotation"));
	const independent = await page.evaluate(async () => {
		const vfs = await vfsReady, store = new AutomationStorage(vfs);
		const other = await store.create("Automation/Grower");
		const result = await searchLibraryDocuments.agentKnowledge(vfs, store.root(other.name) + "Knowledge/", "orchid");
		store.channel?.close();
		return result;
	});
	assert.equal(independent.total, 0);
	await page.reload();
	assert.equal(await read("Knowledge/Experiences/" + a + ".md"), note);
	assert.deepEqual(errors, []);
});

test("robot defers a truncated note across reloads, learns other logs and retries from the dashboard", { skip: !chromium }, async t => {
	const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
		args: ["--disable-gpu", "--single-process", "--no-zygote"] });
	t.after(() => browser.close());
	const page = await browser.newPage(), requests = [], errors = [];
	page.on("pageerror", error => errors.push(error.message));
	const endpoint = "http://localhost:11434", url = pathToFileURL(path.resolve(__dirname, "../docs/robot.html")).href;
	let recover = false;
	await page.route(endpoint + "/**", route => {
		const body = route.request().postDataJSON();
		if (!body?.messages) return route.fulfill({ json: { data: [{ id: "test" }] } });
		const first = body.messages.at(-1).content.includes("first observation");
		const budget = body.max_tokens ?? body.max_completion_tokens;
		requests.push({ first, budget });
		const truncated = first && (!recover || budget === 700);
		return route.fulfill({ json: { choices: [{ finish_reason: truncated ? "length" : "stop",
			message: { role: "assistant", content: truncated ? "UNFINISHED" : "# Saved experience" } }] } });
	});
	await page.goto(url);
	const logs = await page.evaluate(async endpoint => {
		const vfs = await vfsReady, store = new AutomationStorage(vfs);
		const robot = await store.createInstance("Automation/Learner", { sensors: [], tools: [], useCase: "", mission: "",
			systemPrompt: "", knowledge: "" }, "Learner");
		const root = store.root(robot.name);
		const logs = ["2026-01-01-00-00-00", "2026-01-02-00-00-00"];
		for (const [index, log] of logs.entries()) {
			const text = index === 0 ? "first observation" : "second observation";
			const row = { sensor: "terminal", id: log, capturedAt: new Date().toISOString(), text };
			await vfs.update(root + "Log/" + log + ".json", () => JSON.stringify([
				{ role: "user", content: text, sensorReading: row }, { role: "assistant", content: "Recorded." }
			]));
		}
		await vfs.update(root + "sensor-history.json", () => JSON.stringify(logs.map(log => ({ log, closed: true }))));
		await llmClient.createConfigStore(vfs).write({ chatProvider: "api", apihost: endpoint, model: "test", workerEdit: { action: "add" } });
		await new WorkspaceConfigStore(vfs).update(config => {
			const worker = config.workers[config.defaultWorker];
			worker.models = worker.models.filter(item => item.model === "test");
			return config;
		});
		await store.setAwake(robot, true);
		store.channel?.close();
		return logs;
	}, endpoint);
	await page.goto(url + "?name=Learner");
	const paused = page.locator("#robot-learning-status").getByText(/output limit/);
	await paused.waitFor();
	assert.deepEqual(requests.map(r => [r.first, r.budget]), [[true, 700], [true, 2048], [false, 700]]);
	const read = file => page.evaluate(async file => (await vfsReady).getasync("/Agents/Learner/" + file), file);
	const state = JSON.parse(await read("sensor-history.json"));
	assert.ok(!state[0].learned && state[0].learningRetry.at > Date.now());
	assert.ok(state[1].learned);
	assert.match(await read("Log/" + logs[0] + ".json"), /first observation/);
	assert.equal(await page.locator("#robot-agent-error").textContent(), "");
	assert.equal(await page.locator("#robot-message-input").isEnabled(), true);
	await page.reload();
	await paused.waitFor();
	assert.equal(requests.length, 3);
	recover = true;
	await page.getByRole("button", { name: "Retry learning" }).click();
	await until(async () => JSON.parse(await read("sensor-history.json"))[0].learned);
	const note = await read("Knowledge/Experiences/" + logs[0] + ".md");
	assert.match(note, /Saved experience/);
	assert.doesNotMatch(note, /UNFINISHED/);
	assert.deepEqual(requests.slice(3).map(r => r.budget), [700, 2048]);
	assert.ok(!JSON.parse(await read("sensor-history.json"))[0].learningRetry);
	assert.equal(await page.locator("#robot-learning-status").textContent(), "");
	assert.deepEqual(errors, []);
});
