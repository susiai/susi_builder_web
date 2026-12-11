"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const { pathToFileURL } = require("node:url");
const vm = require("node:vm");
let chromium;
try { ({ chromium } = require("playwright")); } catch (error) { if (error.code !== "MODULE_NOT_FOUND") throw error; }

for (const provider of ["api", "browser"]) {
	test("Urgency form sends and validates the whole JSON object via " + provider, async () => {
		const requests = [];
		let content, toolCalls, finishReason;
		const message = () => ({ role: "assistant", content, tool_calls: toolCalls });
		const env = vm.createContext({ URL, performance, AbortController, setTimeout, clearTimeout, TextDecoder,
			llmLocal: { async generate(request) {
				requests.push(request);
				return { message: message(), finishReason };
			} },
			async fetch(url, request) {
				assert.equal(url, "http://localhost:11434/v1/chat/completions");
				requests.push(JSON.parse(request.body));
				return Response.json({ choices: [{ message: message(), finish_reason: finishReason }] });
			}
		});
		for (const file of ["llm-client.js", "continuation-sensor.js"]) {
			vm.runInContext(fs.readFileSync(path.join(__dirname, "../docs/js", file), "utf8"), env, { filename: file });
		}
		const client = env.llmClient.create();
		const config = { chatProvider: provider, apihost: "http://localhost:11434", model: "test", chatLocalPrimary: "test" };
		const evaluate = vm.runInContext("continuationSensor.evaluate", env);
		const assess = () => evaluate({ client }, config, { mission: "Finish.", plan: "Review." }, [], "Assess progress.");
		const valid = ['{"urgency":0}', ' \n{ "urgency"\t: 0.125 }\r', '{"urgency":1.00}'];
		finishReason = "stop";
		for (content of valid) assert.equal(await assess(), JSON.parse(content).urgency);
		const system = requests[0].messages[0].content;
		const lines = system.split("\n");
		const pattern = new RegExp(lines.at(-1)), schema = JSON.parse(lines.at(-2));
		assert.match(system, /^Assess progress\./);
		assert.deepEqual(schema, { type: "object", properties: { urgency: { type: "number", minimum: 0, maximum: 1 } },
			required: ["urgency"], additionalProperties: false });
		const format = provider === "api" ? requests[0].response_format : requests[0].responseFormat;
		assert.deepEqual(JSON.parse(JSON.stringify(format)),
			{ type: "json_schema", json_schema: { name: "urgency", strict: true, schema } });
		const invalid = ["0.5", "null", "[]", "{}", '{"urgency":"1"}', '{"urgency":true}', '{"urgency":-0.1}',
			'{"urgency":1.01}', '{"urgency":0.5,"why":"later"}', '{"urgency":0,"urgency":1}', '{"urgency":0',
			'{"urgency":0} done', '~~~json\n{"urgency":1}\n~~~'];
		for (content of invalid) {
			assert.equal(pattern.test(content), false);
			await assert.rejects(assess(), /Calibration requires a JSON object/);
		}
		content = valid[0];
		finishReason = "length";
		await assert.rejects(assess(), /Calibration requires a JSON object/);
		finishReason = "stop";
		toolCalls = [{ id: "call", type: "function", function: { name: "act", arguments: "{}" } }];
		await assert.rejects(assess(), /Calibration requires a JSON object/);
		assert.equal(requests.length, valid.length + invalid.length + 2);
	});
}

test("Continuation calibrates against the latest turn and enforces one step budget across robot hosts", { skip: !chromium, timeout: 90000 }, async t => {
	const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
		args: ["--disable-gpu", "--single-process", "--no-zygote"] });
	t.after(() => browser.close());
	const context = await browser.newContext();
	const dashboard = await context.newPage(), automation = await context.newPage();
	const url = file => pathToFileURL(path.resolve(__dirname, "../docs/" + file + ".html")).href;
	const endpoint = "http://localhost:11434";
	const forms = [], turns = [], errors = [];
	let afterAction = () => { score = "0"; };
	let score = "0.5", holdCalibration = false;
	const started = Promise.withResolvers(), release = Promise.withResolvers();
	for (const page of [dashboard, automation]) page.on("pageerror", error => errors.push(error.message));
	await context.route(endpoint + "/**", async route => {
		const request = route.request().postDataJSON();
		if (!request?.messages) return route.fulfill({ json: { data: [{ id: "timer" }] } });
		let content;
		if (request.response_format) {
			forms.push(request);
			if (holdCalibration) { started.resolve(); await release.promise; }
			content = '{"urgency":' + score + '}';
		} else {
			turns.push({ ...request, started: Date.now() });
			content = "Recorded progress " + turns.length;
			if (["Work on the next step.", "Do the robot-specific step."].includes(request.messages.at(-1).content)) afterAction();
		}
		await route.fulfill({ json: { choices: [{ finish_reason: "stop", message: { role: "assistant", content } }] } });
	});
	await dashboard.goto(url("robot_configuration_sensors"));
	await dashboard.waitForSelector("#terminal-toggle:enabled");
	for (const width of [1280, 360]) {
		await dashboard.setViewportSize({ width, height: 900 });
		const form = dashboard.locator("#continuation-controls");
		const save = await form.locator("button").boundingBox();
		for (const input of await form.locator("input").all()) {
			const field = await input.boundingBox();
			if (width === 360) { assert.equal(field.x, save.x); assert.equal(field.width, save.width); }
			else { assert.equal(field.y, save.y); assert.equal(field.height, save.height); }
		}
	}
	const defaultLimit = dashboard.getByLabel("Maximum autonomous steps per sequence");
	assert.equal(await defaultLimit.inputValue(), "8");
	await defaultLimit.fill("4");
	await dashboard.locator("#continuation-controls button").click();
	await dashboard.getByText("Timing saved.", { exact: true }).waitFor();
	await dashboard.getByText("Continuation prompt", { exact: true }).first().click();
	await dashboard.locator("#continuation-agent-prompt").fill("Work on the next step.");
	await dashboard.locator("details:has(#continuation-agent-prompt) button[type=submit]").click();
	await dashboard.getByText("Prompt saved.", { exact: true }).waitFor();
	await dashboard.goto(url("robot"));
	await dashboard.evaluate(async () => {
		const vfs = await vfsReady, store = new AutomationStorage(vfs);
		await store.createInstance("Automation/Test", { sensors: [], tools: [], robot: { emitters: [] },
			useCase: "Test", systemPrompt: "Reply.", mission: "Finish the checklist.", knowledge: "" }, "Clock");
		await vfs.put("/Agents/Clock/Mind/plan.md", "Check the last item.");
		store.channel?.close();
	});
	await dashboard.goto(url("robot") + "?name=Clock");
	await dashboard.evaluate(async endpoint => {
		const vfs = await vfsReady;
		await llmClient.createConfigStore(vfs).write({ chatProvider: "api", apihost: endpoint, model: "timer", workerEdit: { action: "add" } });
		await new WorkspaceConfigStore(vfs).update(config => {
			const worker = config.workers[config.defaultWorker];
			worker.models = worker.models.filter(item => item.model === "timer");
			return config;
		});
	}, endpoint);
	await automation.goto(url("robot_build_automation") + "?name=Clock");
	await dashboard.getByRole("button", { name: "Activate Robot" }).click();
	async function ask(text) {
		await dashboard.locator("#robot-message-input").fill(text);
		await dashboard.locator("#robot-message-send").click();
	}
	await ask("Review progress");
	await dashboard.locator("#robot-latest-reply").getByText("Recorded progress 1").waitFor();
	assert.equal(forms.length, 0);
	const firstLog = await dashboard.locator("#robot-manual-log").getAttribute("href");
	await dashboard.locator("#robot-new-conversation").click();
	await dashboard.waitForFunction(href => document.getElementById("robot-manual-log").getAttribute("href") !== href, firstLog);
	await dashboard.getByText("Manage robot inputs", { exact: true }).click();
	await dashboard.locator("#robot-input-choices input[value=continuation]").check();
	const tile = dashboard.locator(".robot-sensor-card[data-sensor=continuation]");
	await tile.getByText(/Urgency 0\.5/).waitFor();
	async function schedule() {
		return dashboard.evaluate(async () => JSON.parse(await (await vfsReady).getasync("/Agents/Clock/agent.json")).continuation);
	}
	const state = await schedule();
	assert.equal(state.due - state.measuredAt, 600000);
	assert.equal(forms.length, 1);
	assert.equal(forms[0].response_format.json_schema.strict, true);
	assert.equal(forms[0].response_format.json_schema.schema.type, "object");
	assert.equal(forms[0].tools, undefined);
	const evidence = JSON.parse(forms[0].messages.at(-1).content);
	assert.equal(evidence.mission, "Finish the checklist.");
	assert.equal(evidence.plan, "Check the last item.");
	assert.match(evidence.latestActivity, /Recorded progress 1/);
	await dashboard.reload();
	await tile.getByText(/Urgency 0\.5/).waitFor();
	assert.deepEqual(await schedule(), state);
	// Shorten the existing wait from another tab. The action must start at or after
	// the revised deadline and the new reply must put both hosts back to sleep.
	const settings = await context.newPage();
	await settings.goto(url("robot_configuration_sensors"));
	await settings.waitForSelector("#terminal-toggle:enabled");
	await settings.evaluate(() => pageSettings.save("sensorPrompts", {
		continuation: "New workspace action.", "continuation-urgency": "New workspace calibration."
	}));
	await settings.locator("#continuation-factor").fill("0.05");
	await settings.locator("#continuation-controls button").click();
	await settings.getByText("Timing saved.", { exact: true }).waitFor();
	assert.equal((await schedule()).due, state.due);
	const editTimer = tile.getByRole("button", { name: "Edit Continuation settings and prompts" });
	await editTimer.click();
	const timerEditor = dashboard.getByRole("dialog", { name: "Continuation settings and prompts" });
	const wait = timerEditor.getByLabel("Wait at urgency 0.5 (minutes)");
	assert.equal(await wait.inputValue(), "10");
	await wait.fill("0.05");
	await timerEditor.getByRole("button", { name: "Save settings" }).click();
	await timerEditor.getByText("Settings saved for this robot.").waitFor();
	await timerEditor.getByRole("button", { name: "Close" }).click();
	await tile.getByText(/Waiting indefinitely/).waitFor();
	assert.ok(turns[1].started >= state.measuredAt + 3000);
	assert.equal(turns.length, 2);
	score = "1";
	await ask("Ready now");
	await dashboard.waitForFunction(() => document.getElementById("robot-latest-reply").textContent === "Recorded progress 4");
	await tile.getByText(/Waiting indefinitely/).waitFor();
	assert.equal((await schedule()).due, null);
	assert.equal(turns.length, 4);
	assert.equal(turns.at(-1).messages.at(-1).content, "Work on the next step.");
	assert.match(turns.at(-1).messages[0].content, /Check the last item/);
	assert.match(forms.at(-1).messages.at(-1).content, /Recorded progress 4/);
	assert.equal(forms.at(-1).messages[0].content, forms[0].messages[0].content);
	assert.equal(forms.length, 4);
	score = "0.5 with commentary";
	await ask("Check again");
	await tile.getByText(/Calibration requires a JSON object/).waitFor();
	assert.equal(turns.length, 5);
	await tile.getByRole("button", { name: /Pause / }).click();
	await tile.getByText("Input paused").waitFor();
	score = "0";
	await tile.getByRole("button", { name: /Resume / }).click();
	await tile.getByText(/Waiting indefinitely/).waitFor();
	assert.equal(forms.length, 6);
	holdCalibration = true;
	score = "1";
	await ask("Reconsider the schedule");
	await started.promise;
	await tile.getByRole("button", { name: /Pause / }).click();
	await tile.getByText("Input paused").waitFor();
	holdCalibration = false;
	release.resolve();
	score = "0";
	await tile.getByRole("button", { name: /Resume / }).click();
	await tile.getByText(/Waiting indefinitely/).waitFor();
	assert.equal(forms.at(-1).response_format.json_schema.schema.properties.urgency.type, "number");
	assert.equal(turns.length, 6);
	score = "1";
	await dashboard.evaluate(async () => {
		const store = new AutomationStorage(await vfsReady);
		const agent = (await store.instances()).find(item => item.name === "Clock");
		await store.saveSensorPrompt(agent, "continuation", agent.data.sensorConfig.continuation.prompts.action, "Do the robot-specific step.");
		await store.saveSensorPrompt(agent, "continuation-urgency", agent.data.sensorConfig.continuation.prompts.urgency, "Assess this robot’s next step.");
		store.channel?.close();
	});
	await dashboard.waitForFunction(() => document.getElementById("robot-latest-prompt").textContent === "Do the robot-specific step.");
	await tile.getByText(/Waiting indefinitely/).waitFor();
	assert.match(forms.at(-1).messages[0].content, /^Assess this robot’s next step/);
	assert.equal(turns.at(-1).messages.at(-1).content, "Do the robot-specific step.");

	// Start a sequence on the dashboard and finish it from Automation after closing the host.
	await automation.goto("about:blank");
	await assert.rejects(dashboard.evaluate(async () => {
		const vfs = await vfsReady, store = new AutomationStorage(vfs);
		try {
			const [agent] = await store.instances();
			const profile = customAgentProfile(new AgentDefinition(agent.data.source, agent.data));
			const saved = await new WorkspaceConfigStore(vfs).read(), signal = new AbortController().signal;
			const { registry } = await buildRobotReplyTools(profile, agent.data, saved, { chatProvider: "api", model: "timer" }, vfs, signal, { store, agent });
			await registry.runTool({ function: { name: "edit_sensor_setting", arguments: JSON.stringify({
				sensor: "continuation", key: "maxSteps", previous: 4, value: 100
			}) } }, { signal });
		} finally { store.channel?.close(); }
	}), /Only the operator/);
	await editTimer.click();
	const limit = timerEditor.getByLabel("Maximum autonomous steps per sequence");
	assert.equal(await limit.inputValue(), "4");
	await limit.fill("0");
	assert.equal(await limit.evaluate(input => input.checkValidity()), false);
	await limit.fill("3");
	await wait.fill("20");
	await timerEditor.getByRole("button", { name: "Save settings" }).click();
	await timerEditor.getByText("Settings saved for this robot.").waitFor();
	await timerEditor.getByRole("button", { name: "Close" }).click();
	let automatic = 0;
	afterAction = () => { automatic++; score = automatic === 1 ? "0.5" : "1"; };
	score = "1";
	await ask("Start the budget test");
	await tile.getByText(/Urgency 0.5 · Steps used 1\/3/).waitFor();
	await dashboard.goto("about:blank");
	await settings.evaluate(async () => {
		const store = new AutomationStorage(await vfsReady), [agent] = await store.instances();
		await store.saveSensorConfig(agent, "continuation", [{ group: "settings", key: "waitMinutes", before: 20, value: 0.001 }]);
		store.channel?.close();
	});
	await automation.goto(url("robot_build_automation") + "?name=Clock");
	const renew = automation.getByRole("button", { name: "Renew budget" });
	await renew.waitFor();
	assert.match(await automation.locator("#agent-state").textContent(), /Step budget reached \(3 used\)/);
	assert.equal(automatic, 3);
	await dashboard.goto(url("robot") + "?name=Clock");
	await tile.getByRole("button", { name: "Renew budget" }).waitFor();
	// Neither a host restart, manual input nor toggling power grants more automatic turns.
	const formCount = forms.length;
	const manualReply = "Recorded progress " + (turns.length + 1);
	await ask("Manual work while paused");
	await dashboard.locator("#robot-latest-reply").getByText(manualReply, { exact: true }).waitFor();
	await dashboard.getByRole("button", { name: "Terminate Robot" }).click();
	await dashboard.getByRole("button", { name: "Activate Robot" }).click();
	await tile.getByRole("button", { name: "Renew budget" }).waitFor();
	assert.equal(forms.length, formCount);
	assert.equal(automatic, 3);
	await automation.reload();
	await renew.waitFor();
	const paused = await automation.evaluate(async () => {
		const store = new AutomationStorage(await vfsReady), [agent] = await store.instances();
		store.channel?.close();
		return agent;
	});
	const finalReply = "Recorded progress " + (turns.length + 3);
	await renew.click();
	await dashboard.locator("#robot-latest-reply").getByText(finalReply, { exact: true }).waitFor();
	await renew.waitFor();
	const renewed = await automation.evaluate(async () => JSON.parse(await (await vfsReady).getasync("/Agents/Clock/agent.json")).continuationBudget);
	assert.notEqual(renewed.pauseId, paused.data.continuationBudget.pauseId);
	assert.equal(automatic, 6);
	// A stale acknowledgement from a different host cannot release the next pause.
	await dashboard.evaluate(async stale => {
		const store = new AutomationStorage(await vfsReady);
		await store.releaseContinuationBudget(stale);
		store.channel?.close();
	}, paused);
	await tile.getByText(/Step budget reached/).waitFor();
	afterAction = () => { automatic++; if (automatic === 9) score = "0"; };
	await tile.getByRole("button", { name: "Renew budget" }).click();
	await tile.getByText(/Waiting indefinitely · Urgency 0 · Steps used 0\/3/).waitFor();
	assert.equal(automatic, 9);
	await renew.waitFor({ state: "hidden" });
	assert.deepEqual(errors, []);
});
