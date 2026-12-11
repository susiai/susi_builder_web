"use strict";

const assert = require("node:assert/strict");
const { pathToFileURL } = require("node:url");
const path = require("node:path");
const { test } = require("node:test");
let chromium;
try { ({ chromium } = require("playwright")); } catch (error) { if (error.code !== "MODULE_NOT_FOUND") throw error; }

test("gallery ZIP uploads validate before saving and restore apps and independent robot souls", { skip: !chromium }, async t => {
	const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
		args: ["--disable-gpu", "--single-process", "--no-zygote"] });
	t.after(() => browser.close());
	const context = await browser.newContext({ reducedMotion: "reduce" });
	context.setDefaultTimeout(7500);
	const url = file => pathToFileURL(path.resolve(__dirname, "../docs", file)).href;
	const apps = await context.newPage(), robots = await context.newPage();
	await apps.goto(url("apps.html"));
	await robots.goto(url("robot.html"));
	const archive = async (page, entries) => Buffer.from(await page.evaluate(async entries => {
		const { blob } = await (await vfsReady).archive.writeFolder("test", entries);
		return Array.from(new Uint8Array(await blob.arrayBuffer()));
	}, entries));
	const download = async (page, button) => {
		const [result] = await Promise.all([page.waitForEvent("download"), button.click()]);
		const bytes = await page.evaluate(async url => Array.from(new Uint8Array(await (await fetch(url)).arrayBuffer())), result.url());
		return { name: result.suggestedFilename(), mimeType: "application/zip", buffer: Buffer.from(bytes) };
	};
	const fileValue = (page, path) => page.evaluate(async path => (await vfsReady).getasync(path), path);
	const upload = async (page, label, file) => {
		const [picker] = await Promise.all([page.waitForEvent("filechooser"), page.getByRole("button", { name: label, exact: true }).click()]);
		await picker.setFiles(file);
	};
	const drop = async (tile, file) => tile.evaluate((node, { bytes, name }) => {
		const dataTransfer = new DataTransfer();
		dataTransfer.items.add(new File([Uint8Array.from(bytes)], name, { type: "application/zip" }));
		node.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer }));
	}, { name: file.name, bytes: Array.from(file.buffer) });

	const site = { name: "Garden.zip", mimeType: "application/zip", buffer: await archive(apps, [
		{ path: "docs/site/index.html", value: "<h1>Imported garden</h1>" }, { path: "assets/logo.bin", value: "image bytes" }
	]) };
	await drop(apps.locator("#apps-upload-tile"), site);
	await apps.getByText("Imported Garden.", { exact: true }).waitFor();
	const card = apps.locator("#project-list li").filter({ has: apps.getByRole("heading", { name: "/Apps/Garden/", exact: true }) });
	const preview = await context.newPage();
	await preview.goto(new URL(await card.locator("footer").getByRole("link", { name: /^View / }).getAttribute("href"), apps.url()).href);
	await preview.frameLocator("#preview-frame").getByRole("heading", { name: "Imported garden" }).waitFor();
	const appZip = await download(apps, card.getByRole("button", { name: /^Download/ }));
	await upload(apps, "Upload App", appZip);
	await apps.getByText("Imported Garden (2).", { exact: true }).waitFor();
	assert.equal(await fileValue(apps, "/Apps/Garden (2)/assets/logo.bin"), "image bytes");

	const bad = { name: "Incomplete.zip", mimeType: "application/zip", buffer: await archive(apps, [{ path: "notes.txt", value: "No entry page" }]) };
	await upload(apps, "Upload App", bad);
	await apps.getByText(/This ZIP needs an index.html/).waitFor();
	await drop(robots.locator("#robot-upload-tile"), bad);
	await robots.getByText(/needs an agent.json/).waitFor();
	assert.ok(await apps.evaluate(async () => !(await (await vfsReady).ls("/")).some(path => path.includes("Incomplete"))));

	await upload(apps, "Upload App", { ...bad, name: "notes.txt" });
	await apps.getByText("Choose one .zip file.").waitFor();
	await upload(robots, "Upload Soul", { name: "Invalid.zip", mimeType: "application/zip", buffer:
		await archive(robots, [{ path: "agent.json", value: '{"source":"Automation/Test","sensors":[]}' }]) });
	await robots.getByText("The ZIP contains an invalid agent.json.").waitFor();
	assert.ok(await robots.evaluate(async () => !(await (await vfsReady).ls("/")).some(path => path.startsWith("Agents/Invalid/"))));

	const id = await robots.evaluate(async () => {
		const vfs = await vfsReady, store = new AutomationStorage(vfs);
		const robot = await store.createInstance("Automation/Companion", {
			kind: "automation", useCase: "Archive test", systemPrompt: "Listen.", mission: "Remember.", knowledge: "Garden",
			sensors: ["terminal"], tools: [], robot: { emitters: ["question"], wireframe: "/Library/Wireframe/headroom.obj" }
		}, "Nova");
		await vfs.update("/Agents/Nova/Mind/knowledge/seed.md", () => "Lemon tree");
		await vfs.fileSystem.write("/Agents/Nova/History/record.bin", new Uint8Array([0, 255, 254]));
		await store.setAwake(robot, true);
		store.channel?.close();
		return robot.data.instanceId;
	});
	const soul = await download(robots, robots.getByRole("button", { name: "Soul extraction for Nova", exact: true }));
	// Check the extracted filename independently of the importer's legacy support.
	const archivedPaths = await robots.evaluate(async bytes => {
		const file = new File([Uint8Array.from(bytes)], "Nova.zip");
		return (await (await vfsReady).archive.readFolder(file, "agent.json")).entries.map(entry => entry.path);
	}, Array.from(soul.buffer));
	assert.ok(archivedPaths.includes("agent.json") && !archivedPaths.includes("definition.json"));
	const legacy = await archive(robots, [
		{ path: "Old folder/definition.json", value: JSON.stringify({ ...JSON.parse(await fileValue(robots, "/Agents/Nova/agent.json")), mindVersion: undefined, systemPrompt: "Listen." }) },
		{ path: "Old folder/Knowledge/definition.json", value: "A knowledge file" }
	]);
	await upload(robots, "Upload Soul", { name: "Legacy.zip", mimeType: "application/zip", buffer: legacy });
	await robots.getByText("Imported Legacy.", { exact: true }).waitFor();
	assert.equal(JSON.parse(await fileValue(robots, "/Agents/Legacy/agent.json")).source, "Automation/Companion");
	assert.equal(await fileValue(robots, "/Agents/Legacy/Mind/knowledge/definition.json"), "A knowledge file");
	assert.ok(!await robots.evaluate(async () => (await (await vfsReady).fileSystem.readdir("/Agents/Legacy")).includes("definition.json")));
	await upload(robots, "Upload Soul", soul);
	await robots.getByText("Imported Nova (2).", { exact: true }).waitFor();
	const imported = JSON.parse(await fileValue(robots, "/Agents/Nova (2)/agent.json"));
	assert.notEqual(imported.instanceId, id);
	assert.equal(imported.awake, false);
	assert.deepEqual(imported.robot.emitters, ["question"]);
	assert.equal(imported.robot.wireframe, "wireframe.obj");
	assert.equal(await fileValue(robots, "/Agents/Nova (2)/wireframe.obj"), await fileValue(robots, "/Library/Wireframe/headroom.obj"));
	assert.equal(await fileValue(robots, "/Agents/Nova (2)/Mind/knowledge/seed.md"), "Lemon tree");
	assert.deepEqual(await robots.evaluate(async () => Array.from((await (await vfsReady).fileSystem.readFile("/Agents/Nova (2)/History/record.bin")).bytes)), [0, 255, 254]);
	await drop(robots.locator("#robot-upload-tile"), { ...soul, name: "Restored.zip" });
	await robots.getByText("Imported Restored.", { exact: true }).waitFor();
	await robots.getByRole("link", { name: "Restored", exact: true }).click();
	await robots.locator(".robot-definition summary").filter({ hasText: "Robot mind definition" }).click();
	const second = await download(robots, robots.getByRole("button", { name: "Soul extraction", exact: true }));
	assert.equal(second.name, "Restored.zip");
	for (const width of [1280, 360]) {
		await apps.setViewportSize({ width, height: 900 });
		const button = apps.getByRole("button", { name: "Upload App", exact: true });
		const box = await button.boundingBox();
		assert.ok(box.width > 0 && box.x >= 0 && box.x + box.width <= width);
		assert.equal(await apps.locator("#project-new-tile + #apps-upload-tile").count(), 1);
	}
});
