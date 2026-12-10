"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const { test } = require("node:test");
const { pathToFileURL } = require("node:url");
let chromium;
try { ({ chromium } = require("playwright")); } catch (error) { if (error.code !== "MODULE_NOT_FOUND") throw error; }

test("mind edits survive refreshes and apply to the next turn of a running robot", { skip: !chromium }, async t => {
	const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
		args: ["--disable-gpu", "--single-process", "--no-zygote"] });
	t.after(() => browser.close());
	const context = await browser.newContext();
	context.setDefaultTimeout(7500);
	const page = await context.newPage(), other = await context.newPage();
	const url = pathToFileURL(path.resolve(__dirname, "../docs/robot.html")).href;
	const endpoint = "http://localhost:11434", prompts = [];
	let release;
	const waiting = new Promise(resolve => { release = resolve; });
	await context.route(endpoint + "/**", async route => {
		const messages = route.request().postDataJSON()?.messages;
		if (!messages) return route.fulfill({ json: { data: [{ id: "mind-test" }] } });
		prompts.push(messages.find(message => message.role === "system").content);
		if (prompts.length === 1) await waiting;
		return route.fulfill({ json: { choices: [{ finish_reason: "stop", message: { role: "assistant", content: "Done." } }] } });
	});
	await page.goto(url);
	await page.evaluate(async endpoint => {
		const vfs = await vfsReady, store = new AutomationStorage(vfs);
		await store.createInstance("Automation/Companion", { useCase: "Testing", systemPrompt: "Original instructions.",
			mission: "Original mission.", knowledge: "Original knowledge.", sensors: [], tools: [] }, "Nova");
		await llmClient.createConfigStore(vfs).write({ chatProvider: "api", apihost: endpoint, model: "mind-test", workerEdit: { action: "add" } });
		store.channel?.close();
	}, endpoint);
	for (const tab of [page, other]) {
		await tab.goto(url + "?name=Nova");
		await tab.getByText("Robot mind definition", { exact: true }).click();
	}
	await page.getByRole("button", { name: "Activate Robot" }).click();
	await page.getByLabel("Send a message").fill("First turn");
	await Promise.all([
		page.waitForRequest(request => request.url().startsWith(endpoint) && !!request.postDataJSON()?.messages),
		page.getByRole("button", { name: "Send", exact: true }).click()
	]);
	await page.getByLabel("Instructions", { exact: true }).fill("New instructions.\nKeep it short.");
	await page.getByLabel("Mission", { exact: true }).fill("New mission.");
	await other.getByLabel("Knowledge", { exact: true }).fill("Shared knowledge.");
	await other.getByRole("button", { name: "Save changes" }).click();
	await page.waitForFunction(() => document.getElementById("robot-knowledge").value === "Shared knowledge.");
	assert.equal(await page.getByLabel("Mission", { exact: true }).inputValue(), "New mission.");
	await page.getByRole("button", { name: "Save changes" }).click();
	await page.getByText("Saved for the next reply.", { exact: true }).waitFor();
	release();
	await page.locator("#robot-latest-reply").getByText("Done.").waitFor();
	await page.getByLabel("Send a message").fill("Second turn");
	await page.getByRole("button", { name: "Send", exact: true }).click();
	await page.waitForFunction(() => !document.getElementById("robot-message-input").disabled && !document.getElementById("robot-message-input").value);
	assert.equal(prompts.length, 2);
	assert.match(prompts[0], /Original instructions/);
	for (const text of ["New instructions.\nKeep it short.", "New mission.", "Shared knowledge."]) assert.ok(prompts[1].includes(text));

	await page.getByLabel("Mission", { exact: true }).fill("Local draft");
	await other.getByLabel("Mission", { exact: true }).fill("Other revision");
	await other.getByRole("button", { name: "Save changes" }).click();
	await other.waitForFunction(() => document.getElementById("robot-mind-save").disabled && !document.getElementById("robot-mission").readOnly);
	await page.getByRole("button", { name: "Save changes" }).click();
	await page.getByText(/Mission changed while you were editing/).waitFor();
	assert.equal(await page.getByLabel("Mission", { exact: true }).inputValue(), "Local draft");
	await page.getByRole("button", { name: "Discard changes" }).click();
	await page.waitForFunction(() => document.getElementById("robot-mission").value === "Other revision");
	await page.reload();
	await page.getByText("Robot mind definition", { exact: true }).click();
	for (const width of [1280, 360]) {
		await page.setViewportSize({ width, height: 900 });
		const boxes = await page.locator("#robot-mind textarea").evaluateAll(fields => fields.map(field => field.getBoundingClientRect().toJSON()));
		assert.ok(boxes.every(box => box.x === boxes[0].x && box.width === boxes[0].width && box.right <= width));
	}
	assert.equal(await page.getByLabel("Instructions", { exact: true }).inputValue(), "New instructions.\nKeep it short.");
	await page.getByRole("button", { name: "Terminate Robot" }).waitFor();
});
