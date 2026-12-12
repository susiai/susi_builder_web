"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const { test } = require("node:test");
const { pathToFileURL } = require("node:url");
let chromium;
try { ({ chromium } = require("playwright")); } catch (error) { if (error.code !== "MODULE_NOT_FOUND") throw error; }

const url = file => pathToFileURL(path.resolve(__dirname, "../docs", file + ".html")).href;

test("a saved Robot archetype supplies the creator and each robot owns its mind and abilities", { skip: !chromium }, async t => {
	const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
		args: ["--disable-gpu", "--single-process", "--no-zygote"] });
	t.after(() => browser.close());
	const page = await browser.newPage({ reducedMotion: "reduce" });
	const checkLayout = async () => {
		for (const width of [1280, 360]) {
			await page.setViewportSize({ width, height: 900 });
			assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
		}
	};
	await page.goto(url("robot_profiles") + "?archetype=lookout");
	await page.waitForSelector("#profile-create-robot:visible");
	assert.equal(await page.locator("#profile-title").innerText(), "Lookout");
	await checkLayout();
	assert.equal(await page.locator('#profile-rows input[value^="custom:Automation/"]').count(), 10);
	await page.locator("#profile-name").fill("ParcelWatch");
	await page.locator("#profile-copy").click();
	await page.getByText("Robot profile created.", { exact: true }).waitFor();
	await page.locator("#profile-mission").fill("Watch for the morning delivery.");
	await page.locator('#profile-emitters input[value="question"]').check();
	await page.locator('#profile-sensors input[value="camera"]').check();
	await page.locator('#profile-tool-calculator').check();
	await page.locator("#profile-wireframe").selectOption("/Library/Wireframe/headroom.obj");
	await page.locator("#profile-save").click();
	await page.getByText("Profile saved.", { exact: true }).waitFor();
	await page.locator("#profile-create-robot").click();
	await page.waitForSelector("#robot-settings:enabled");
	assert.equal(await page.locator("#robot-current-template").textContent(), "ParcelWatch");
	await checkLayout();
	assert.equal(await page.locator("#robot-mission").inputValue(), "Watch for the morning delivery.");
	assert.ok(await page.locator('input[name="emitters"][value="question"]').isChecked());
	assert.ok(await page.locator('input[name="tools"][value="calculator"]').isChecked());
	assert.equal(await page.locator('[name="wireframe"]').inputValue(), "/Library/Wireframe/headroom.obj");
	await page.locator('input[name="name"]').fill("Courier");
	await page.locator(".creator-mind summary").click();
	await page.locator("#robot-mission").fill("Watch the side door.");
	await page.locator('input[name="sensors"][value="camera"]').uncheck();
	await page.locator("#create-robot-submit").click();
	await page.waitForURL(/robot\.html\?name=Courier$/);
	await page.waitForFunction(() => document.getElementById("robot-archetype").textContent === "ParcelWatch");
	await page.evaluate(async () => {
		const library = await AgentDefinitions.openRobotLibrary(await vfsReady);
		await library.save(await library.read("Automation/ParcelWatch"), { mission: "Watch the front door." });
		await library.remove("Automation/ParcelWatch");
	});
	const robot = await page.evaluate(async () => JSON.parse(await (await vfsReady).getasync("/Agents/Courier/agent.json")));
	assert.equal(robot.source, "Automation/ParcelWatch");
	assert.equal(robot.mission, undefined);
	assert.equal(await page.evaluate(async () => (await vfsReady).getasync("/Agents/Courier/Mind/mission.md")), "Watch the side door.");
	assert.ok(!robot.sensors.includes("camera"));
	assert.ok(robot.robot.emitters.includes("question"));
	assert.ok(robot.tools.includes("calculator"));
	await page.goto(url("create_robot"));
	await page.waitForSelector("#robot-settings:enabled");
	assert.equal(await page.locator(".robot-template").count(), 10);

	const catalog = await page.evaluate(async () => {
		const vfs = await vfsReady, store = new WorkspaceConfigStore(vfs);
		const text = { useCase: "Legacy purpose", systemPrompt: "Listen.", mission: "", knowledge: "", sensors: [] };
		await store.update(config => {
			config.agentDefinitions = { "Automation/Watch": { ...text, mission: "Keep original." } };
			config.robotTemplates = [{ ...text, id: "watch", name: "Watch", mission: "Keep template.",
				wireframe: "/Library/Wireframe/headroom.obj", symbol: "device-computer.svg", emitters: ["sound"] }];
			delete config.robotArchetypeVersion;
			return config;
		});
		const [library] = await Promise.all([AgentDefinitions.openRobotLibrary(vfs), AgentDefinitions.openRobotLibrary(vfs)]);
		const before = robotArchetypes(library).map(row => [row.id, row.mission, row.emitters]);
		await library.remove("Automation/Watch");

		return { before, after: robotArchetypes(await AgentDefinitions.openRobotLibrary(vfs)).length,
			legacy: Object.hasOwn(await store.read(), "robotTemplates") };
	});
	assert.deepEqual(catalog.before.map(row => row.slice(0, 2)), [["Watch", "Keep original."]]);
	assert.equal(catalog.legacy, true);
	assert.equal(catalog.after, 0);
	await page.reload();
	await page.waitForSelector(".robot-template:visible");
	assert.equal(await page.locator(".robot-template").count(), 10);
	assert.ok(await page.locator("#create-robot-submit").isEnabled());
	assert.equal(await page.evaluate(async () => robotArchetypes(await AgentDefinitions.openRobotLibrary(await vfsReady)).length), 0);
	await checkLayout();
	const saved = await page.evaluate(async () => {
		const vfs = await vfsReady;
		await vfs.put("/Library/Wireframe/headroom.obj", "# my own wireframe");
		const store = new WorkspaceConfigStore(vfs);
		return store.update(config => {
			config.agentDefinitions.SCOUT = { useCase: "Custom profile", systemPrompt: "Keep me" };
			return config;
		});
	});
	await page.reload();
	await page.waitForSelector(".robot-template:visible");
	assert.equal(await page.locator(".robot-template").count(), 9);
	await page.locator(".robot-template").filter({ hasText: "Lookout" }).click();
	await page.locator("#create-robot-submit").click();
	await page.waitForURL(/robot\.html\?name=Lookout$/);
	const restored = await page.evaluate(async () => {
		const vfs = await vfsReady;
		return [await new WorkspaceConfigStore(vfs).read(), await vfs.getasync("/Library/Wireframe/headroom.obj")];
	});
	assert.equal(restored[1], "# my own wireframe");
	assert.ok(restored[0].agentDefinitions["Automation/lookout"]);
	assert.equal(restored[0].agentDefinitions["Automation/scout"], undefined);
	for (const key of Object.keys(restored[0].agentDefinitions)) {
		if (key.startsWith("Automation/")) delete restored[0].agentDefinitions[key];
	}
	assert.deepEqual(restored[0], saved);
});

test("failed robot creation leaves the robot folder, starter profiles and wireframes unchanged", { skip: !chromium }, async t => {
	const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
	t.after(() => browser.close());
	const page = await browser.newPage({ reducedMotion: "reduce" });
	page.setDefaultTimeout(7500);
	await page.goto(url("create_robot"));
	await page.waitForSelector("#robot-settings:enabled");
	await page.evaluate(async () => {
		const vfs = await vfsReady;
		await new AutomationStorage(vfs).create("Automation/scout", "Scout");
		await vfs.put("/config.json", '{ "model": "keep original formatting" }\n');
		await vfs.fileSystem.rm("/Library/Wireframe/", { recursive: true });
	});
	await page.goto(url("create_robot") + "?archetype=scout");
	await page.waitForSelector("#robot-starter-info:visible");
	const snapshot = () => page.evaluate(async () => {
		const vfs = await vfsReady;
		return [await vfs.getasync("/config.json"), await vfs.ls("/Library/Wireframe/"),
			await vfs.ls("/Agents/"), await vfs.getasync("/Agents/Scout/agent.json")];
	});
	const submit = page.locator("#create-robot-submit");
	const status = page.locator("#robot-create-status");
	const before = await snapshot();
	await submit.click();
	await status.filter({ hasText: "already has that name" }).waitFor();
	assert.deepEqual(await snapshot(), before);

	// A directory at the last model path fails after the earlier writes have been issued.
	await page.locator('input[name="name"]').fill("AnotherScout");
	await page.evaluate(async () => (await vfsReady).fileSystem.mkdir("/Library/Wireframe/brain.obj", { recursive: true }));
	const blocked = await snapshot();
	await submit.click();
	await status.filter({ hasText: "brain.obj" }).waitFor();
	assert.deepEqual(await snapshot(), blocked);
	await page.evaluate(async () => (await vfsReady).fileSystem.rm("/Library/Wireframe/brain.obj/"));

	// A second editor claimed the starter name while the form was open.
	await page.evaluate(async () => {
		const other = await VirtualFileSystem.open();
		try {
			await new WorkspaceConfigStore(other).update(config => ({ ...config,
				agentDefinitions: { Scout: { useCase: "Custom profile", systemPrompt: "Keep me" } } }));
		} finally { other.close(); }
	});
	const conflict = await snapshot();
	await submit.click();
	await status.filter({ hasText: "selected profile changed" }).waitFor();
	assert.deepEqual(await snapshot(), conflict);
	await page.evaluate(async original => (await vfsReady).put("/config.json", original), before[0]);
	await submit.click();
	await page.waitForURL(/robot\.html\?name=AnotherScout$/);
	assert.equal(await page.evaluate(async () => robotArchetypes(await AgentDefinitions.openRobotLibrary(await vfsReady)).length), 10);
});

test("hosted first use seeds a fresh workspace and preserves an existing one", { skip: !chromium }, async t => {
	const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
		args: ["--disable-gpu", "--single-process", "--no-zygote"] });
	t.after(() => browser.close());
	const context = await browser.newContext({ reducedMotion: "reduce" });
	const docs = path.resolve(__dirname, "../docs");
	for (const alreadyOpened of [false, true]) {
		const origin = alreadyOpened ? "https://existing.builder.test" : "https://fresh.builder.test";
		await context.route(origin + "/**", async route => {
			const file = decodeURIComponent(new URL(route.request().url()).pathname);
			if (file === "/workspace-client") return route.fulfill({ contentType: "text/html", body: '<script src="/js/vfs.js"></script>' });
			await route.fulfill({ path: path.join(docs, file === "/" ? "index.html" : file) });
		});
		const page = await context.newPage();
		if (alreadyOpened) {
			await page.goto(origin + "/workspace-client");
			await page.evaluate(async () => {
				const vfs = await VirtualFileSystem.open();
				await vfs.put("/config.json", JSON.stringify({ model: "my-saved-model" }));
				await vfs.put("/notes.txt", "keep this file");
				vfs.close();
			});
		}
		await page.goto(origin + "/");
		await page.goto(origin + "/create_robot.html?archetype=scout");
		const status = page.locator("#robot-create-status");
		await page.waitForFunction(() => document.getElementById("robot-create-status").textContent !== "Loading robot archetypes…");
		if (alreadyOpened) {
			assert.ok(await page.locator("#robot-starter-info").isVisible());
			assert.equal(await page.locator("#robot-add-starters").count(), 0);
			await page.waitForFunction(() => document.getElementById("robot-preview-geometry").textContent.includes("edges"));
			assert.deepEqual(await page.evaluate(async () => {
				const vfs = await vfsReady;
				return [await vfs.getasync("/config.json"), await vfs.getasync("/notes.txt"), await vfs.ls("/Library/Wireframe/")];
			}), [JSON.stringify({ model: "my-saved-model" }), "keep this file", []]);
		}
		assert.equal(await status.textContent(), "");
		assert.equal(await page.locator(".robot-template").count(), 10);
		assert.equal(await page.locator("#robot-current-template").textContent(), "Scout");
		assert.ok(await page.locator(".robot-template").first().isVisible());
		await page.locator(".robot-template").filter({ hasText: "Lookout" }).click();
		await page.locator("#create-robot-submit").click();
		await page.waitForURL(/robot\.html\?name=Lookout$/);
		await page.waitForFunction(() => document.getElementById("robot-mesh-stats").textContent.includes("edges"));
		if (alreadyOpened) assert.equal(await page.evaluate(async () => (await new WorkspaceConfigStore(await vfsReady).read()).model), "my-saved-model");
		const selectedModels = await page.evaluate(async () => {
			const vfs = await vfsReady, config = await new WorkspaceConfigStore(vfs).read();
			const paths = Object.values(config.agentDefinitions).filter(record => record.robot).map(record => record.robot.wireframe);
			for (const path of paths) await readRobotWireframe(vfs, path);
			return paths;
		});
		assert.equal(selectedModels.length, 10);
		await page.close();
	}
});
