"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const { test } = require("node:test");
const { pathToFileURL } = require("node:url");
let chromium;
try { ({ chromium } = require("playwright")); } catch (error) { if (error.code !== "MODULE_NOT_FOUND") throw error; }

test("robot pins survive renames and deletion removes only the confirmed instance", { skip: !chromium }, async t => {
	const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
		args: ["--disable-gpu", "--single-process", "--no-zygote"] });
	t.after(() => browser.close());
	const context = await browser.newContext();
	context.setDefaultTimeout(7500);
	const errors = [];
	context.on("page", page => page.on("pageerror", error => errors.push(error.message)));
	const url = file => pathToFileURL(path.resolve(__dirname, "../docs", file)).href;
	const home = await context.newPage(), gallery = await context.newPage();
	await home.goto(url("index.html"));
	await gallery.goto(url("robot.html"));
	const actionsAtEnd = gallery.locator("#robot-library > .workspace-new-tile:nth-last-child(2) + #robot-upload-tile:last-child");
	await actionsAtEnd.waitFor();
	await gallery.evaluate(async () => {
		const vfs = await vfsReady, store = new AutomationStorage(vfs);
		const definition = { useCase: "", mission: "", systemPrompt: "", knowledge: "", sensors: [], tools: [] };
		await store.createInstance("Automation/Scout", definition, "Scout & Co");
		await store.createInstance("Automation/Scout", definition, "Other");
		await vfs.update("/Agents/Scout & Co/Mind/knowledge/note.md", () => "Remember this.");
		await vfs.addFolderTree("Keep", [{ path: "index.html", value: "<h1>Keep</h1>" },
			{ path: "app.json", value: '{"pinned":true}' }], { parent: "/Apps/" });
		store.channel?.close();
	});
	const pin = name => gallery.getByRole("button", { name: "Pin " + name + " to Home", exact: true });
	const unpin = name => gallery.getByRole("button", { name: "Unpin " + name + " from Home", exact: true });
	const remove = name => gallery.getByRole("button", { name: "Delete " + name, exact: true });
	const pinned = name => home.locator("#pinned-robots").getByRole("link", { name, exact: true });
	await pin("Scout & Co").click();
	await pinned("Scout & Co").waitFor();
	assert.ok(await actionsAtEnd.isVisible());
	assert.equal(await pinned("Scout & Co").getAttribute("href"), "robot.html?name=Scout%20%26%20Co");
	await home.reload();
	await gallery.reload();
	await home.locator("#pinned-apps").getByText("/Apps/Keep/", { exact: true }).waitFor();
	await pinned("Scout & Co").waitFor();
	assert.ok(await pinned("Scout & Co").locator("canvas").isVisible());
	const footer = gallery.getByRole("group", { name: "Actions for Scout & Co", exact: true });
	for (const width of [1280, 360]) {
		await gallery.setViewportSize({ width, height: 900 });
		const star = await unpin("Scout & Co").boundingBox(), trash = await remove("Scout & Co").boundingBox();
		assert.ok(trash.x >= star.x + star.width && trash.x + trash.width <= width);
		assert.deepEqual([star.y, star.height], [trash.y, trash.height]);
		const actions = await footer.locator("a, button").evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().toJSON()));
		assert.equal(actions.length, 4);
		assert.ok(actions.every((box, i) => box.y === actions[0].y && box.height === actions[0].height &&
			box.width > 0 && box.right <= width && (!i || box.x >= actions[i - 1].right - 1)));
	}
	await footer.getByRole("link", { name: "Automation", exact: true }).click();
	await gallery.locator("#active-name").getByText("Scout & Co", { exact: true }).waitFor();
	await gallery.goBack();
	await footer.getByRole("link", { name: "Soul", exact: true }).click();
	await gallery.locator("#studio-path").getByText("/Agents/Scout & Co/Mind/instructions.md", { exact: true }).waitFor();
	assert.ok(await gallery.locator('details[open][data-path="/Agents/Scout & Co/"]').count());
	await gallery.goBack();
	await footer.getByRole("link", { name: "Run", exact: true }).click();
	await gallery.locator("#robot-name").getByText("Scout & Co", { exact: true }).waitFor();
	await gallery.goBack();
	await unpin("Scout & Co").click();
	await home.locator("#pinned-robots").waitFor({ state: "hidden" });
	await pin("Scout & Co").click();
	await gallery.evaluate(async () => {
		const store = new AutomationStorage(await vfsReady);
		await store.rename((await store.instances()).find(agent => agent.name === "Scout & Co"), "Renamed");
		store.channel?.close();
	});
	await pinned("Renamed").waitFor();
	const dashboard = await context.newPage();
	await dashboard.goto(new URL(await pinned("Renamed").getAttribute("href"), home.url()).href);
	await dashboard.getByRole("button", { name: "Activate Robot" }).click();
	await remove("Renamed").click();
	assert.ok(await actionsAtEnd.isVisible());
	const dialog = gallery.getByRole("dialog", { name: "Delete robot?" });
	await dialog.getByText("/Agents/Renamed/", { exact: true }).waitFor();
	await dialog.getByRole("button", { name: "Cancel" }).click();
	assert.equal(await gallery.evaluate(async () => (await vfsReady).getasync("/Agents/Renamed/Mind/knowledge/note.md")), "Remember this.");
	await dashboard.getByRole("button", { name: "Terminate Robot" }).waitFor();
	await remove("Renamed").click();
	await dialog.getByRole("button", { name: "Delete robot", exact: true }).click();
	await gallery.getByText("Deleted Renamed.", { exact: true }).waitFor();
	await dashboard.waitForURL(url("robot.html"));
	await home.locator("#pinned-robots").waitFor({ state: "hidden" });
	await pin("Other").waitFor();
	assert.ok(await actionsAtEnd.isVisible());
	assert.ok(await home.locator("#pinned-apps").isVisible());
	assert.deepEqual(await gallery.evaluate(async () => (await vfsReady).fileSystem.readdir("/Agents")), ["Other"]);
	await remove("Other").click();
	await gallery.evaluate(async () => {
		const store = new AutomationStorage(await vfsReady);
		const [other] = await store.instances();
		await store.deleteInstance(other);
		await store.createInstance(other.data.source, other.data, "Other");
		store.channel?.close();
	});
	await dialog.getByRole("button", { name: "Delete robot", exact: true }).click();
	await dialog.getByRole("alert").getByText(/changed/).waitFor();
	await dialog.getByRole("button", { name: "Cancel" }).click();
	await pin("Other").waitFor();
	assert.deepEqual(errors, []);
});

test("opening, listing and restoring preserve workspace paths and contents", { skip: !chromium }, async t => {
	const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
		args: ["--disable-gpu", "--single-process", "--no-zygote"] });
	t.after(() => browser.close());
	const page = await browser.newPage();
	await page.goto(pathToFileURL(path.resolve(__dirname, "../docs/robot.html")).href);
	const result = await page.evaluate(async () => {
		const databaseName = "agent-filename-test";
		const old = "/Agents/Automation/definition.json";
		const value = JSON.stringify({ instanceId: "retained", source: "Automation/Scout", useCase: "", systemPrompt: "",
			sensors: [], pinned: true, awake: false, extra: "Preserved" }, null, 2);
		const defaults = [
			{ path: old, value }, { path: "/Skills/old.md", value: "# Original" },
			{ path: "/Agents/Scene.json", value: '{"systemPrompt":"Keep this."}' }, { path: "/Agents/Automation/Knowledge/definition.json", value: "My notes" },
			{ path: "/config.json", value: JSON.stringify({ codeStudio: { activePath: old, tabs: [{ path: old }] } }) }
		];
		let vfs = await VirtualFileSystem.open({ databaseName, loadDefaults: () => defaults });
		async function inspect() {
			await AutomationStorage.instances(vfs, { includeDamaged: true });
			await AgentDefinitions.openRobotLibrary(vfs);
			await llmClient.createConfigStore(vfs).read();
			const records = (await vfs.recovery.read()).entries.filter(entry => !entry.path.endsWith("/"));
			return records.map(({ path, value }) => ({ path: "/" + path, value })).sort((a, b) => a.path.localeCompare(b.path));
		}
		const first = await inspect();
		const snapshot = await vfs.recovery.read();
		await vfs.recovery.replace({ ...snapshot, entries: defaults.map(entry => ({ ...entry, path: entry.path.slice(1) })) },
			{ expectedDigest: await vfsSnapshotDigest(snapshot.entries) });
		vfs.close();
		vfs = await VirtualFileSystem.open({ databaseName, existingOnly: true });
		const restored = await inspect();
		vfs.close();
		return { first, restored, expected: defaults.sort((a, b) => a.path.localeCompare(b.path)) };
	});
	assert.deepEqual(result.first, result.expected);
	assert.deepEqual(result.restored, result.first);
});

test("opening existing IndexedDB data preserves its schema and file records", { skip: !chromium }, async t => {
	const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
		args: ["--disable-gpu", "--single-process", "--no-zygote"] });
	t.after(() => browser.close());
	const page = await browser.newPage();
	await page.goto(pathToFileURL(path.resolve(__dirname, "../docs/robot.html")).href);
	const result = await page.evaluate(async () => {
		const open = (name, version, create) => new Promise((resolve, reject) => {
			const req = indexedDB.open(name, version);
			req.onupgradeneeded = () => create(req.result);
			req.onsuccess = () => resolve(req.result);
			req.onerror = () => reject(req.error);
		});
		const key = "/old.txt";
		async function seed(name, version) {
			const db = await open(name, version, db => {
				db.createObjectStore("keyValueStore", { keyPath: "id" }).add({ id: key, value: "kept" });
				if (version === 2) db.createObjectStore("metadata").add({ initialized: true, generation: "existing", revision: 7 }, "state");
			});
			db.close();
		}
		await seed("test-previous-schema", 1);
		let error;
		try { await VirtualFileSystem.open({ databaseName: "test-previous-schema" }); }
		catch (failure) { error = failure.message; }
		const old = await open("test-previous-schema", 1);
		const stores = [...old.objectStoreNames];
		old.close();
		await seed("test-file-identity", 2);
		const vfs = await VirtualFileSystem.open({ databaseName: "test-file-identity" });
		const handle = await vfs.fileSystem.openFile(key);
		const original = new TextDecoder().decode(await handle.read(0, 4));
		const revision = (await vfs.recovery.read()).revision;
		await vfs.fileSystem.rm(key);
		await vfs.put(key, "kept");
		let stale;
		try { await handle.stat(); } catch (failure) { stale = failure.code; }
		vfs.close();
		return { error, stores, original, revision, stale };
	});
	assert.match(result.error, /Unsupported workspace database version/);
	assert.deepEqual(result.stores, ["keyValueStore"]);
	assert.equal(result.original, "kept");
	assert.equal(result.revision, 7);
	assert.equal(result.stale, "ESTALE");
});
