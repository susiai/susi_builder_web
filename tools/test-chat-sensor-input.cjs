"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const { test } = require("node:test");
const { pathToFileURL } = require("node:url");
let chromium;
try { ({ chromium } = require("playwright")); } catch (error) { if (error.code !== "MODULE_NOT_FOUND") throw error; }

test("sensor readings enter idle Chat exactly once without exposing sensor tools to the model", { skip: !chromium, timeout: 60000 }, async t => {
	const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
		args: ["--disable-gpu", "--single-process", "--no-zygote"] });
	t.after(() => browser.close());
	const context = await browser.newContext();
	const url = file => pathToFileURL(path.resolve(__dirname, "../docs", file + ".html")).href;
	const endpoint = "http://localhost:11434";
	const rounds = [];
	const release = Promise.withResolvers();
	const errors = [];
	const page = await context.newPage();
	page.on("pageerror", error => errors.push(error.message));
	await context.route(endpoint + "/**", async route => {
		if (!route.request().url().endsWith("/chat/completions")) return route.fulfill({ json: { data: [{ id: "example" }] } });
		const body = route.request().postDataJSON();
		if (body.stream) {
			rounds.push(body);
			if (rounds.length === 1) await release.promise;
		}
		await route.fulfill({ json: { choices: [{ message: { role: "assistant", content: "Received." }, finish_reason: "stop" }] } });
	});
	const sensors = await context.newPage();
	await sensors.goto(url("configuration_chat_models"));
	await sensors.evaluate(async endpoint => {
		await llmClient.createConfigStore(await vfsReady).write({ chatProvider: "api", apihost: endpoint, model: "example", workerEdit: { action: "add" } });
	}, endpoint);
	await sensors.goto(url("robot_configuration_sensors"));
	await sensors.waitForSelector("#terminal-toggle:enabled");
	const editors = sensors.locator(".sensor-prompt-editor");
	const defaults = await editors.locator("textarea").evaluateAll(fields =>
		Object.fromEntries(fields.map(field => [field.id.replace("-agent-prompt", ""), field.value])));
	assert.deepEqual(Object.keys(defaults).sort(), ["broadcast", "camera", "dom", "microphone", "screen", "terminal", "web-source", "web-text", "window"]);
	assert.ok(Object.values(defaults).every(prompt => prompt.trim().length > 0));
	const terminalEditor = editors.filter({ has: sensors.locator("#terminal-agent-prompt") });
	const promptField = terminalEditor.getByLabel("Prompt for the agent");
	async function saveTerminalPrompt(text) {
		await promptField.fill(text);
		await terminalEditor.getByRole("button", { name: "Save prompt" }).click();
		await terminalEditor.getByText("Prompt saved.", { exact: true }).waitFor();
	}
	await page.goto(url("chat"));
	await page.waitForSelector("#chat-input:enabled");
	const source = page.getByRole("combobox", { name: "Sensor input", exact: true });
	assert.equal(await source.inputValue(), "");
	for (const width of [1280, 360]) {
		await page.setViewportSize({ width, height: 900 });
		const [select, find, group] = await page.evaluate(() => ["#chat-sensor", "#chat-search-toggle", ".chat-conversation-tools"]
			.map(selector => document.querySelector(selector).getBoundingClientRect().toJSON()));
		if (width === 1280) {
			assert.equal(select.height, find.height);
			assert.equal(select.y, find.y);
		} else {
			assert.equal(select.x, group.x);
			assert.equal(select.width, group.width);
		}
	}
	await page.setViewportSize({ width: 1280, height: 900 });
	await sensors.locator("#terminal-toggle").click();
	const submit = async line => {
		await sensors.locator("#terminal-input").fill(line);
		await sensors.locator("#terminal-send").click();
	};
	await submit("<b>First</b>");
	const instructions = ["Translate the submitted line into German.\nKeep its punctuation.", "Classify the line in one word."];
	await terminalEditor.locator("summary").click();
	for (const width of [1280, 360]) {
		await sensors.setViewportSize({ width, height: 900 });
		const [input, save] = await terminalEditor.evaluate(editor => ["textarea", "button"]
			.map(selector => editor.querySelector(selector).getBoundingClientRect().toJSON()));
		assert.ok(save.top >= input.bottom);
		assert.equal(input.left, save.left);
		if (width === 360) assert.equal(input.right, save.right);
	}
	await saveTerminalPrompt(instructions[0]);
	await source.selectOption("terminal");
	await page.waitForSelector(".chat-tool");
	await submit("Arrived during the first reply");
	await sensors.locator("#terminal-readings li").filter({ hasText: "Arrived during the first reply" }).filter({ hasText: "Skipped by 1 busy receiver" }).waitFor();
	await saveTerminalPrompt(instructions[1]);
	release.resolve();
	await page.locator(".chat-reply-model").first().waitFor();
	await submit("Second");
	await page.locator(".chat-reply-model").nth(1).waitFor();
	assert.equal(rounds.length, 2);
	assert.ok(!JSON.stringify(rounds).includes("Arrived during the first reply"));
	await sensors.locator("#terminal-readings li").filter({ hasText: "Arrived during the first reply" }).getByRole("button").click();
	for (const [index, round] of rounds.entries()) {
		assert.deepEqual(round.messages.at(-3), { role: "user", content: instructions[index] });
		const call = round.messages.at(-2).tool_calls[0], result = round.messages.at(-1);
		assert.equal(call.function.name, "sensor_terminal");
		assert.equal(result.tool_call_id, call.id);
		assert.equal(JSON.parse(result.content).text, ["<b>First</b>", "Second"][index]);
		assert.ok(!round.tools.some(tool => tool.function.name.startsWith("sensor_")));
	}
	assert.equal(await page.locator(".chat-tool pre").first().innerText(), "<b>First</b>");
	assert.equal(await page.locator(".chat-tool pre b").count(), 0);
	await source.selectOption("");
	await submit("Keep queued");
	await sensors.locator("#terminal-readings .sensor-reading").filter({ hasText: "Keep queued" }).waitFor();
	await sensors.reload();
	await terminalEditor.locator("summary").click();
	assert.equal(await promptField.inputValue(), instructions[1]);
	await saveTerminalPrompt("   ");
	assert.equal(await promptField.inputValue(), defaults.terminal);
	await page.reload();
	await page.waitForSelector("#chat-input:enabled");
	assert.equal(await source.inputValue(), "");
	assert.equal(await page.locator(".chat-tool").count(), 2);

	// Transfer an actual queued JPEG, then replay the saved exchange without fetching it again.
	await sensors.evaluate(async () => {
		const canvas = document.createElement("canvas");
		const ctx = canvas.getContext("2d");
		const before = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg"));
		ctx.fillStyle = "red"; ctx.fillRect(0, 0, canvas.width, canvas.height);
		const jpg = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg"));
		await new SensorDeliveryQueue(await vfsReady, "camera").deliver({ text: "25% changed", changedPercent: 25 },
			new Date().toISOString(), undefined, jpg, before);
	});
	await source.selectOption("camera");
	await page.locator(".chat-reply-model").nth(2).waitFor();
	const cameraMessage = rounds.at(-1).messages.at(-1);
	assert.deepEqual(Object.keys(cameraMessage).sort(), ["content", "role"]);
	assert.equal(cameraMessage.role, "user");
	assert.ok(!rounds.at(-1).messages.some(m => m.tool_calls?.some(call => call.function.name === "sensor_camera")));
	const parts = cameraMessage.content;
	assert.deepEqual(parts.map(part => part.type), ["text", "text", "image_url", "image_url"]);
	assert.match(parts[1].text, /25% changed/);
	assert.notEqual(parts[2].image_url.url, parts[3].image_url.url);
	for (const [index, phase] of ["before", "after"].entries()) {
		const image = page.getByRole("img", { name: "Camera snapshot · " + phase });
		await image.waitFor();
		assert.equal(await image.getAttribute("src"), parts[index + 2].image_url.url);
	}
	assert.equal(parts[0].text, defaults.camera);
	assert.deepEqual(await sensors.evaluate(async () => (await new SensorDeliveryQueue(await vfsReady, "camera").readings())), []);
	const textOnly = await page.evaluate(async () => {
		const vfs = await vfsReady;
		const paths = await vfs.fileSystem.readdir("/Chat");
		const logs = await Promise.all(paths.map(async path => JSON.parse(await vfs.getasync("/Chat/" + path))));
		const log = logs.find(messages => messages.some(message => message.sensorReading?.sensor === "camera"));
		const turns = chatTimelineMessages.decode(log);
		return chatTurnMessages(turns, false).findLast(m => m.role === "user").content;
	});
	assert.equal(textOnly, parts.slice(0, 2).map(part => part.text).join("\n\n"));
	await source.selectOption("");
	await page.reload();
	await page.waitForSelector("#chat-input:enabled");
	await page.getByRole("button", { name: "Edit and retry prompt" }).last().click();
	await page.locator("#chat-retry-input").fill("What changed?");
	await Promise.all([
		page.waitForResponse(response => response.url().endsWith("/chat/completions") && response.request().postDataJSON()?.stream),
		page.getByRole("button", { name: "Retry", exact: true }).click()
	]);
	await page.locator(".chat-reply-model").nth(2).waitFor();
	assert.deepEqual(rounds.at(-1).messages.at(-1), { role: "user", content: [{ type: "text", text: "What changed?" }, ...parts.slice(1)] });

	// Wake a receiver that is already idle on an empty queue, using a real cross-tab delivery notification.
	await source.selectOption("microphone");
	await sensors.evaluate(async () => new SensorDeliveryQueue(await vfsReady, "microphone")
		.deliver("Discard this transcript", new Date().toISOString()));
	await sensors.locator("#sensor-transcripts li").filter({ hasText: "Discard this transcript" }).getByRole("button").click();
	await sensors.evaluate(async () => new SensorDeliveryQueue(await vfsReady, "microphone")
		.deliver("First transcript", new Date().toISOString()));
	await page.locator(".chat-reply-model").nth(3).waitFor();
	assert.equal(rounds.at(-1).messages.at(-2).tool_calls[0].function.name, "sensor_microphone");
	assert.equal(rounds.at(-1).messages.at(-3).content, defaults.microphone);
	assert.equal(JSON.parse(rounds.at(-1).messages.at(-1).content).text, "First transcript");
	assert.ok(!JSON.stringify(rounds).includes("Discard this transcript"));
	// Sensor subscriptions never grant callable tools.
	const grants = await page.evaluate(() => {
		const names = [...chatSensorInput.sources.keys()].map(source => "sensor_" + source.replaceAll("-", "_"));
		const configs = Object.fromEntries(["builder", "planner", "chat"].map(id => [id, { tools: names }]));
		const builtins = Object.values(agentProfiles({ agents: { profiles: configs } })).flatMap(profile => profile.tools);
		const custom = customAgentProfile({ name: "test", tools: names });
		return { count: names.length, granted: [...builtins, ...custom.tools], listed:
			WorkstationToolRegistry.configurableTools().filter(tool => names.includes(tool.function.name)).length };
	});
	assert.deepEqual(grants, { count: 9, granted: [], listed: 0 });
	// Two consumers can prepare the same event. Only one can commit it, and a failed chat write rolls back its claim.
	const transfers = await page.evaluate(async () => {
		const vfs = await vfsReady, signal = new AbortController();
		const a = chatSensorInput.open(vfs, "terminal", () => {}, signal.signal);
		const b = chatSensorInput.open(vfs, "terminal", () => {}, signal.signal);
		try {
			const [first, second] = await Promise.all([a.next(), b.next()]);
			let rolledBack = false;
			try { await first.commit("/Chat/failure.json", () => { throw new Error("Write failed"); }); }
			catch (error) { rolledBack = error.message === "Write failed"; }
			const outcomes = await Promise.allSettled([first, second].map((item, index) =>
				item.commit("/Chat/receiver-" + index + ".json", () => JSON.stringify(item.entry.messages))));
			// A fresh receiver cleans up after an interrupted acknowledgment.
			return { rolledBack, saved: outcomes.filter(outcome => outcome.status === "fulfilled").length,
				consumed: await a.next() === undefined };
		} finally { signal.abort(); }
	});
	assert.deepEqual(transfers, { rolledBack: true, saved: 1, consumed: true });
	assert.deepEqual(errors, []);
});
