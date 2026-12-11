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

	const migrated = await page.evaluate(async () => {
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
		await library.remove("Automation/watch-archetype");
		return { before, after: robotArchetypes(await AgentDefinitions.openRobotLibrary(vfs)).length,
			legacy: Object.hasOwn(await store.read(), "robotTemplates") };
	});
	assert.deepEqual(migrated.before.map(row => row.slice(0, 2)), [["Watch", "Keep original."], ["watch-archetype", "Keep template."]]);
	assert.deepEqual(migrated.before[1][2], ["sound"]);
	assert.equal(migrated.legacy, false);
	assert.equal(migrated.after, 0);
	await page.reload();
	await page.waitForSelector("#robot-empty-library:visible");
	assert.equal(await page.locator("#create-robot-submit").isDisabled(), true);

	// A workspace predating both catalogs gets the bundled archetypes once.
	await page.evaluate(async () => new WorkspaceConfigStore(await vfsReady).update(config => {
		delete config.robotArchetypeVersion;
		return config;
	}));
	await page.reload();
	await page.waitForSelector("#robot-settings:enabled");
	assert.equal(await page.locator(".robot-template").count(), 10);
	assert.equal(await page.locator("#robot-current-template").textContent(), "Companion");
	const upgraded = await page.evaluate(async () => {
		const vfs = await vfsReady, store = new WorkspaceConfigStore(vfs);
		await store.update(config => {
			config.robotArchetypeVersion = 1;
			const operator = config.agentDefinitions["Automation/operator"];
			operator.useCase = "Performs authorized work in applications.";
			operator.mission = "Keep my edited mission.";
			delete config.agentDefinitions["Automation/scout"];
			return config;
		});
		const library = await AgentDefinitions.openRobotLibrary(vfs);
		return robotArchetypes(library).map(row => ({ id: row.id, useCase: row.useCase, mission: row.mission }));
	});
	assert.ok(!upgraded.some(row => row.id === "scout"));
	const operator = upgraded.find(row => row.id === "operator");
	assert.match(operator.useCase, /asks for a decision/);
	assert.equal(operator.mission, "Keep my edited mission.");
});

test("hosted first use installs archetypes and their models, including in an already opened workspace", { skip: !chromium }, async t => {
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
		await page.goto(origin + "/create_robot.html");
		const status = page.locator("#robot-create-status");
		await page.waitForFunction(() => document.getElementById("robot-create-status").textContent !== "Loading robot archetypes…");
		assert.equal(await status.textContent(), "");
		assert.equal(await page.locator(".robot-template").count(), 10);
		const selectedModels = await page.evaluate(async () => {
			const vfs = await vfsReady, config = await new WorkspaceConfigStore(vfs).read();
			const paths = Object.values(config.agentDefinitions).filter(record => record.robot).map(record => record.robot.wireframe);
			for (const path of paths) await readRobotWireframe(vfs, path);
			return paths;
		});
		assert.equal(selectedModels.length, 10);
		if (alreadyOpened) {
			assert.deepEqual(await page.evaluate(async () => {
				const vfs = await vfsReady;
				return [(await new WorkspaceConfigStore(vfs).read()).model, await vfs.getasync("/notes.txt")];
			}), ["my-saved-model", "keep this file"]);
		}
		await page.locator(".creator-templates summary").click();
		await page.locator(".robot-template").filter({ hasText: "Lookout" }).click();
		await page.locator("#create-robot-submit").click();
		await page.waitForURL(/robot\.html\?name=Lookout$/);
		await page.waitForFunction(() => document.getElementById("robot-mesh-stats").textContent.includes("edges"));
		if (alreadyOpened) {
			// A later, deliberate removal must neither reinstall models nor hide the archetypes.
			await page.evaluate(async () => (await vfsReady).fileSystem.rm("/Library/Wireframe/", { recursive: true }));
			await page.goto(origin + "/create_robot.html");
			await page.getByText("Add an OBJ to /Library/Wireframe/ in File Explorer, then reload to choose it.").waitFor();
			assert.equal(await page.locator(".robot-template").count(), 10);
			assert.deepEqual(await page.evaluate(async () => (await vfsReady).ls("/Library/Wireframe/")), []);
		}
		await page.close();
	}
});
