"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");
const { pathToFileURL } = require("node:url");
let chromium;
try { ({ chromium } = require("playwright")); } catch (error) { if (error.code !== "MODULE_NOT_FOUND") throw error; }

test("dropping files anywhere on Chat adds them to the draft alongside picked files", { skip: !chromium }, async t => {
	const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
		args: ["--disable-gpu", "--single-process", "--no-zygote"] });
	t.after(() => browser.close());
	const folder = await fs.mkdtemp(path.join(os.tmpdir(), "chat-drop-"));
	t.after(() => fs.rm(folder, { recursive: true, force: true }));
	const files = ["sales.csv", "notes.txt", "unknown.bin"].map(name => path.join(folder, name));
	await Promise.all(files.map((file, i) => fs.writeFile(file, ["month,sales\nJune,23", "Draft context", "unsupported"][i])));
	const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
	page.setDefaultTimeout(7500);
	const url = file => pathToFileURL(path.resolve(__dirname, "../docs", file + ".html")).href;
	const endpoint = "http://localhost:11434";
	const requests = [];
	await page.route(endpoint + "/**", async route => {
		if (!route.request().url().endsWith("/chat/completions")) return route.fulfill({ json: { data: [{ id: "example" }] } });
		requests.push(route.request().postDataJSON());
		return route.fulfill({ json: { choices: [{ message: { role: "assistant", content: "Received." }, finish_reason: "stop" }] } });
	});
	await page.goto(url("configuration_chat_models"));
	await page.evaluate(async apihost => {
		await llmClient.createConfigStore(await vfsReady).write({ chatProvider: "api", apihost, model: "example", workerEdit: { action: "add" } });
	}, endpoint);
	const cdp = await page.context().newCDPSession(page);
	const data = { items: [], files, dragOperationsMask: 1 };
	async function drag(type, target) {
		const box = await page.locator(target).boundingBox();
		await cdp.send("Input.dispatchDragEvent", { type, x: box.x + box.width / 2, y: box.y + box.height / 2, data });
	}
	const hint = page.locator("#chat-file-drop");
	const pending = page.locator("#chat-attachments .chat-attachment-name");
	await page.goto(url("chat"));
	await page.waitForSelector("#chat-attach:enabled");
	await page.locator("#chat-attachment-input").setInputFiles({ name: "picked.md", mimeType: "text/markdown", buffer: Buffer.from("# Selected") });
	await pending.getByText("picked.md", { exact: true }).waitFor();
	await page.fill("#chat-input", "Read the attached files.");
	await drag("dragEnter", "#chat-scroll");
	await drag("dragOver", "#chat-scroll");
	await hint.waitFor();
	await drag("dragOver", "#chat-input");
	assert.ok(await hint.isVisible());
	await drag("drop", "#chat-input");
	await page.locator("#chat-attachment-status").filter({ hasText: "unknown.bin: unsupported attachment type" }).waitFor();
	assert.deepEqual(await pending.allTextContents(), ["picked.md", "sales.csv", "notes.txt"]);
	assert.equal(await page.inputValue("#chat-input"), "Read the attached files.");
	assert.equal(await hint.isVisible(), false);
	assert.equal(requests.length, 0);
	await page.getByRole("button", { name: "Remove picked.md" }).click();

	await page.setViewportSize({ width: 375, height: 800 });
	await drag("dragEnter", "#chat-input");
	await drag("dragOver", "#chat-input");
	await hint.waitFor();
	const bounds = await hint.boundingBox();
	assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 375);
	await drag("dragOver", ".chat-page-heading");
	await hint.waitFor({ state: "hidden" });
	await drag("dragCancel", ".chat-page-heading");
	assert.deepEqual(await pending.allTextContents(), ["sales.csv", "notes.txt"]);
	const textHandled = await page.locator("#chat-input").evaluate(input => {
		const transfer = new DataTransfer();
		transfer.setData("text/plain", "ordinary text");
		return !input.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: transfer }));
	});
	assert.equal(textHandled, false);
	await page.click("#chat-send");
	await page.locator(".chat-round").getByText("Received.", { exact: true }).waitFor();
	const received = JSON.stringify(requests[0].messages);
	assert.match(received, /June,23/);
	assert.match(received, /Draft context/);
	assert.doesNotMatch(received, /picked\.md/);

	await page.goto(url("app_build_codingagent"));
	await page.setViewportSize({ width: 1280, height: 800 });
	await page.click("#chat-project-new");
	await page.fill("#chat-project-name", "AttachmentDrop");
	await page.click("#chat-project-create");
	await page.waitForSelector("#chat-attach:enabled");
	// Hold one import open so a second drop arrives while attachments are disabled.
	await page.evaluate(() => {
		const readText = documentAttachments.readText;
		const gate = Promise.withResolvers();
		window.finishImport = gate.resolve;
		documentAttachments.readText = async (...args) => { await gate.promise; return readText(...args); };
	});
	await page.locator("#chat-attachment-input").setInputFiles(files[1]);
	await page.waitForSelector("#chat-attach:disabled");
	await drag("dragEnter", "#chat-form");
	await drag("dragOver", "#chat-form");
	assert.equal(await hint.isVisible(), false);
	await drag("drop", "#chat-form");
	assert.equal(page.url(), url("app_build_codingagent"));
	await page.evaluate(() => finishImport());
	await pending.getByText("notes.txt", { exact: true }).waitFor();
	assert.deepEqual(await pending.allTextContents(), ["notes.txt"]);
});
