"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const { test } = require("node:test");
const { pathToFileURL } = require("node:url");
let chromium;
try { ({ chromium } = require("playwright")); } catch (error) { if (error.code !== "MODULE_NOT_FOUND") throw error; }

test("wireframe edits belong to one robot and follow its instance across edits and renames", { skip: !chromium }, async t => {
	const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
		args: ["--disable-gpu", "--single-process", "--no-zygote"] });
	t.after(() => browser.close());
	const context = await browser.newContext({ reducedMotion: "reduce" });
	context.setDefaultTimeout(10000);
	const editor = await context.newPage(), dashboard = await context.newPage(), stale = await context.newPage();
	const url = file => pathToFileURL(path.resolve(__dirname, "../docs", file)).href;
	const designer = url("robot_build_wireframe.html"), endpoint = "http://localhost:11434";
	const target = "/Agents/Nova & Co/wireframe.obj", preset = "/Wireframes/shared.obj";
	const original = "v 0 0 0\nv 1 0 0\nl 1 2\n";
	const triangle = original + "v 0 1 0\nl 2 3 1\n";
	let output = triangle, editPath = target;
	await context.route(endpoint + "/**", route => {
		const messages = route.request().postDataJSON()?.messages;
		if (!messages) return route.fulfill({ json: { data: [{ id: "wireframe-test" }] } });
		const called = messages.some(message => message.role === "tool");
		const message = called ? { role: "assistant", content: "Updated the wireframe." } : { role: "assistant", tool_calls: [
			{ id: "write_shape", type: "function", function: { name: "write_file", arguments: JSON.stringify({ path: editPath, content: output }) } }
		] };
		return route.fulfill({ json: { choices: [{ finish_reason: called ? "stop" : "tool_calls", message }] } });
	});
	await editor.goto(designer);
	await editor.locator("#wireframe-create").waitFor();
	assert.ok(await editor.getByLabel("Choose a robot").isDisabled());
	assert.ok(await editor.locator("#wireframe-prompt").isDisabled());
	await dashboard.goto(url("robot.html"));
	await dashboard.evaluate(async ({ preset, original, endpoint }) => {
		const vfs = await vfsReady, store = new AutomationStorage(vfs);
		await vfs.fileSystem.write(preset, original, { implicitParents: true });
		const record = { useCase: "Test", systemPrompt: "Test", mission: "", knowledge: "", sensors: [], tools: [], robot: { wireframe: preset, emitters: [] } };
		await store.createInstance("Automation/Tester", record, "Nova & Co");
		await store.createInstance("Automation/Tester", record, "Other");
		await llmClient.createConfigStore(vfs).write({ chatProvider: "api", apihost: endpoint, model: "wireframe-test", workerEdit: { action: "add" } });
		await new WorkspaceConfigStore(vfs).update(config => {
			const worker = config.workers[config.defaultWorker];
			worker.models = worker.models.filter(item => item.model === "wireframe-test");
		});
		store.channel?.close();
	}, { preset, original, endpoint });
	await dashboard.goto(url("robot.html") + "?name=Nova%20%26%20Co");
	const link = dashboard.getByRole("link", { name: "Edit wireframe" });
	await dashboard.waitForFunction(() => document.getElementById("robot-edit-wireframe").href.includes("?name="));
	const address = await link.evaluate(node => node.href);
	await editor.goto(address);
	await stale.goto(address);
	const ready = page => page.waitForFunction(() => !document.getElementById("wireframe-prompt").disabled);
	await ready(editor);
	await ready(stale);
	assert.equal(await editor.locator("#wireframe-preview-name").textContent(), "Nova & Co");
	assert.equal(await editor.locator("#wireframe-path").textContent(), preset);
	assert.ok((await editor.locator("#wireframe-chat-status").textContent()).includes(target));
	for (const width of [1280, 360]) {
		await editor.setViewportSize({ width, height: 900 });
		const picker = await editor.getByLabel("Choose a robot").boundingBox(), reload = await editor.getByRole("button", { name: "Reload" }).boundingBox();
		if (width === 360) assert.ok(picker.x === reload.x && picker.width === reload.width);
		else assert.ok(picker.y === reload.y && picker.height === reload.height);
	}
	const apply = async page => {
		await page.locator("#wireframe-prompt").fill("Change the shape.");
		await page.getByRole("button", { name: "Apply AI edit" }).click();
		await ready(page);
	};
	const file = (page, path) => page.evaluate(async path => (await vfsReady).getasync(path), path);
	await apply(editor);
	assert.equal(await editor.locator("#wireframe-chat-status").textContent(), "Saved the AI edit.");
	await dashboard.waitForFunction(() => document.getElementById("robot-mesh-stats").textContent === "3 vertices · 3 edges");
	assert.equal(await file(editor, target), triangle);
	assert.equal(await file(editor, preset), original);
	assert.equal(await editor.locator("#wireframe-path").textContent(), target);
	assert.equal(JSON.parse(await file(editor, "/Agents/Other/agent.json")).robot.wireframe, preset);
	await apply(stale);
	assert.match(await stale.locator("#wireframe-chat-status").textContent(), /Reload/);
	assert.equal(await file(editor, target), triangle);
	await editor.getByRole("button", { name: "Undo AI edit" }).click();
	await dashboard.waitForFunction(() => document.getElementById("robot-mesh-stats").textContent === "2 vertices · 1 edges");
	assert.equal(await file(editor, target), original);
	await editor.getByLabel("Choose a robot").selectOption({ label: "Other" });
	await ready(editor);
	await editor.getByLabel("Choose a robot").selectOption({ label: "Nova & Co" });
	await ready(editor);
	await apply(editor);
	assert.equal(await file(editor, target), triangle);
	output = "invalid geometry";
	await apply(editor);
	assert.match(await editor.locator("#wireframe-chat-status").textContent(), /at least one/);
	assert.equal(await file(editor, target), triangle);
	await dashboard.evaluate(async () => {
		const store = new AutomationStorage(await vfsReady);
		await store.rename((await store.instances()).find(agent => agent.name === "Nova & Co"), "Renamed");
		store.channel?.close();
	});
	await editor.waitForFunction(() => document.getElementById("wireframe-preview-name").textContent === "Renamed");
	assert.equal(await file(editor, "/Agents/Renamed/wireframe.obj"), triangle);
	const renamedPath = "/Agents/Renamed/wireframe.obj";
	await stale.goto(designer + "?" + new URLSearchParams({ file: renamedPath }));
	await ready(stale);
	output = original;
	editPath = renamedPath;
	await apply(stale);
	await dashboard.waitForFunction(() => document.getElementById("robot-mesh-stats").textContent === "2 vertices · 1 edges");
	await editor.getByLabel("Choose a robot").selectOption({ label: "Other" });
	await ready(editor);
	assert.equal(await editor.locator("#wireframe-preview-name").textContent(), "Other");
});

test("Explorer previews a workspace OBJ and its pencil edits that exact file without a robot", { skip: !chromium }, async t => {
	const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
		args: ["--disable-gpu", "--single-process", "--no-zygote"] });
	t.after(() => browser.close());
	const context = await browser.newContext({ reducedMotion: "reduce" });
	context.setDefaultTimeout(10000);
	const page = await context.newPage(), errors = [];
	page.on("pageerror", error => errors.push(error.message));
	const docs = name => pathToFileURL(path.resolve(__dirname, "../docs", name + ".html")).href;
	const name = "fin + 20% #α.OBJ", file = "/Models/" + name, endpoint = "http://localhost:11434";
	const original = "v 0 0 0\nv 1 0 0\nl 1 2\n", triangle = original + "v 0 1 0\nf 1 2 3\n";
	await context.route(endpoint + "/**", route => {
		const messages = route.request().postDataJSON()?.messages;
		if (!messages) return route.fulfill({ json: { data: [{ id: "wireframe-test" }] } });
		const called = messages.some(message => message.role === "tool");
		const message = called ? { role: "assistant", content: "Added a face." } : { role: "assistant", tool_calls: [
			{ id: "shape", type: "function", function: { name: "write_file", arguments: JSON.stringify({ path: file, content: triangle }) } }
		] };
		return route.fulfill({ json: { choices: [{ finish_reason: called ? "stop" : "tool_calls", message }] } });
	});
	await page.goto(docs("app_build_explorer"));
	await page.evaluate(async ({ file, original, endpoint }) => {
		const vfs = await vfsReady;
		await vfs.fileSystem.mkdir("/Models");
		await vfs.fileSystem.write(file, new Blob([original]), { preserveValue: true });
		await pageSettings.save("explorer", { expandedFolders: ["/", "/Models/"] });
		await loadBuilderScripts("llm-client.js");
		await llmClient.createConfigStore(vfs).write({ chatProvider: "api", apihost: endpoint, model: "wireframe-test", workerEdit: { action: "add" } });
		await new WorkspaceConfigStore(vfs).update(config => {
			const worker = config.workers[config.defaultWorker];
			worker.models = worker.models.filter(item => item.model === "wireframe-test");
		});
	}, { file, original, endpoint });
	await page.reload();
	await page.getByRole("button", { name, exact: true }).click();
	const preview = page.locator("#finder-preview-body");
	await preview.getByRole("img", { name: "Wireframe of " + name }).waitFor();
	await preview.getByText("2 vertices · 1 edges").waitFor();
	await page.waitForFunction(() => {
		const canvas = document.querySelector(".finder-wireframe canvas");
		return canvas?.width && canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data.some(value => value > 0);
	});
	await preview.getByRole("button", { name: "Resume rotation" }).click();
	await preview.getByRole("button", { name: "Pause rotation" }).click();
	const pencil = page.getByRole("link", { name: "Edit " + name + " in Wireframe Designer" });
	assert.equal(new URL(await pencil.evaluate(link => link.href)).searchParams.get("file"), file);
	await pencil.click();
	await page.locator("#wireframe-prompt:enabled").waitFor();
	assert.ok(await page.locator("#wireframe-robot").isHidden());
	assert.equal(await page.locator("#wireframe-path").textContent(), file);
	for (const width of [1280, 360]) {
		await page.setViewportSize({ width, height: 900 });
		assert.ok(await page.locator("#wireframe-path").evaluate(node => node.getBoundingClientRect().right <= innerWidth));
	}
	const apply = async () => {
		await page.locator("#wireframe-prompt").fill("Add a face.");
		await page.getByRole("button", { name: "Apply AI edit" }).click();
		await page.locator("#wireframe-prompt:enabled").waitFor();
	};
	await apply();
	await page.getByText("Saved the AI edit.", { exact: true }).waitFor();
	assert.equal(await page.evaluate(async path => (await vfsReady).getasync(path), file), triangle);
	await page.getByRole("button", { name: "Undo AI edit" }).click();
	await page.getByText("Undid the last AI edit.").waitFor();
	assert.equal(await page.evaluate(async path => (await vfsReady).getasync(path), file), original);
	await page.evaluate(async ({ file, original }) => (await vfsReady).fileSystem.write(file, original + "# external edit"), { file, original });
	await apply();
	assert.match(await page.locator("#wireframe-chat-status").innerText(), /changed.*Reload/);
	assert.equal(await page.evaluate(async path => (await vfsReady).getasync(path), file), original + "# external edit");
	await page.getByRole("button", { name: "Reload" }).click();
	await page.locator("#wireframe-prompt:enabled").waitFor();
	await apply();
	await page.getByText("Saved the AI edit.", { exact: true }).waitFor();
	await page.goBack();
	await preview.getByText("3 vertices · 3 edges").waitFor();
	for (const target of ["/config.json", "/Models/missing.obj", "", "Models/test.obj"]) {
		await page.goto(docs("robot_build_wireframe") + "?" + new URLSearchParams({ file: target }));
		await page.locator("#wireframe-source-status[data-error]").waitFor();
		assert.ok(await page.locator("#wireframe-prompt").isDisabled());
	}
	assert.deepEqual(errors, []);
});

test("dashboard model changes survive reload and keep the previous robot-owned OBJ selectable", { skip: !chromium }, async t => {
	const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
		args: ["--disable-gpu", "--single-process", "--no-zygote"] });
	t.after(() => browser.close());
	const page = await browser.newPage({ reducedMotion: "reduce" });
	page.setDefaultTimeout(10000);
	const url = pathToFileURL(path.resolve(__dirname, "../docs/robot.html")).href;
	await page.goto(url);
	const custom = "v 0 0 0\nv 1 0 0\nl 1 2\n";
	await page.evaluate(async custom => {
		const vfs = await vfsReady, store = new AutomationStorage(vfs);
		await store.createInstance("Automation/Lookout", { useCase: "Observe", systemPrompt: "Observe", sensors: [], tools: [],
			robot: { wireframe: "wireframe.obj", emitters: [] } }, "Lookout");
		await vfs.fileSystem.write("/Agents/Lookout/wireframe.obj", custom);
		await vfs.fileSystem.write("/Wireframes/invalid.obj", "broken", { implicitParents: true });
		store.channel?.close();
	}, custom);
	await page.goto(url + "?name=Lookout");
	const picker = page.getByLabel("Wireframe model");
	for (const width of [1280, 360]) {
		await page.setViewportSize({ width, height: 900 });
		const box = await picker.boundingBox();
		assert.ok(box.x >= 0 && box.x + box.width <= width);
	}
	const saved = "/Wireframes/Lookout.obj", preset = "/Library/Wireframe/globe.obj";
	await picker.selectOption(preset);
	await page.getByText("Previous model saved in " + saved + ".").waitFor();
	await page.locator("#robot-mesh-file").getByText("globe.obj").waitFor();
	assert.equal(await page.evaluate(async preset => {
		const vfs = await vfsReady, store = new AutomationStorage(vfs);
		const { blob } = await extractRobotSoul(store, (await store.instances())[0]);
		const archive = await vfs.archive.readFolder(new File([blob], "Lookout.zip"), "agent.json");
		store.channel?.close();
		return archive.entries.find(entry => entry.path === "wireframe.obj").value === await vfs.getasync(preset);
	}, preset), true);
	await page.reload();
	await page.locator("#robot-wireframe-choice:enabled").waitFor();
	assert.equal(await picker.inputValue(), preset);
	await picker.selectOption("/Wireframes/invalid.obj");
	await page.getByText("The OBJ needs at least one line or face to draw.").waitFor();
	assert.equal(await picker.inputValue(), preset);
	await picker.selectOption(saved);
	await page.getByText("2 vertices · 1 edges").waitFor();
	await page.getByRole("link", { name: "Edit wireframe" }).click();
	await page.locator("#wireframe-prompt:enabled").waitFor();
	assert.equal(await page.locator("#wireframe-path").textContent(), saved);
});
