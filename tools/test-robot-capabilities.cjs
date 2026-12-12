"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const { test } = require("node:test");
const { pathToFileURL } = require("node:url");
const seeds = require("../vfs-preload/config.json").agentDefinitions;
let chromium;
try { ({ chromium } = require("playwright")); } catch (error) { if (error.code !== "MODULE_NOT_FOUND") throw error; }
const url = file => pathToFileURL(path.resolve(__dirname, "../docs", file + ".html")).href;

test("all starters explain their grants and setup; a creator draft survives comparing archetypes", { skip: !chromium }, async t => {
	const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
		args: ["--disable-gpu", "--single-process", "--no-zygote"] });
	t.after(() => browser.close());
	const page = await browser.newPage({ reducedMotion: "reduce" });
	page.setDefaultTimeout(7500);
	const errors = [];
	page.on("pageerror", error => errors.push(error.message));
	await page.addInitScript(() => {
		window.cameraPermission = "denied";
		const query = navigator.permissions.query.bind(navigator.permissions);
		navigator.permissions.query = descriptor => descriptor.name === "camera" ?
			Promise.resolve({ state: window.cameraPermission }) : query(descriptor);
	});
	const panel = page.locator("#robot-capabilities"), picker = page.locator(".creator-templates");
	const select = name => picker.getByRole("button", { name: new RegExp("^" + name + " ") }).click();
	await page.goto(url("create_robot"));
	await page.locator("#robot-settings:enabled").waitFor();
	await panel.locator("summary").first().focus();
	await page.keyboard.press("Enter");
	assert.equal(await picker.locator(".robot-template").first().isVisible(), true);
	const expected = Object.entries(seeds).filter(([key]) => key.startsWith("Automation/"));
	assert.equal(expected.length, 10);
	for (const [, preset] of expected) {
		const { displayName, emitters } = preset.robot;
		await select(displayName);
		await page.waitForFunction(({ sensors, emitters }) => {
			const headings = [...document.querySelectorAll(".capability-body li strong")].map(node => node.textContent);
			const names = [...sensors.map(key => robotSensors.get(key)[0]), ...emitters.map(key => emitterTools.get(key).title)];
			return headings.length === names.length && names.every(title => headings.includes(title));
		}, { sensors: preset.sensors, emitters });
		const functions = (await panel.locator("code").textContent()).split(", ");
		assert.deepEqual(functions.filter(name => name.startsWith("emit_")).sort(), emitters.map(key => "emit_" + key).sort());
		assert.ok(functions.includes("search_files"));
		if (preset.sensors.includes("web-text")) await panel.getByRole("link", { name: "Add a page address in Sensors." }).waitFor();
		if (preset.sensors.includes("camera")) await panel.getByText(/Allow camera access in the browser’s site settings/).waitFor();
		for (const item of await panel.locator("li").all()) assert.ok((await item.locator(":scope > :last-child").textContent()).trim());
	}
	await select("Lookout");
	await page.evaluate(() => { window.cameraPermission = "granted"; dispatchEvent(new Event("focus")); });
	await page.waitForFunction(() => !document.querySelector(".capability-body").textContent.includes("site settings"));
	await select("Scout");
	await page.evaluate(async () => {
		await new WorkspaceConfigStore(await vfsReady).update(config => {
			((config.pages ??= {}).sensors ??= {})["web-text"] = { urls: ["https://example.org/releases"] };
			return config;
		});
		dispatchEvent(new Event("focus"));
	});
	await panel.getByText(/A change to the text of a watched page/).waitFor();
	await page.locator('[name="name"]').fill("Field Scout");
	await page.locator(".creator-mind summary").click();
	await page.locator("#robot-mission").fill("");
	await page.locator('input[name="emitters"][value="notification"]').uncheck();
	await select("Archivist");
	await select("Scout");
	assert.equal(await page.locator('[name="name"]').inputValue(), "Field Scout");
	assert.equal(await page.locator("#robot-mission").inputValue(), "");
	assert.equal(await page.locator('input[name="emitters"][value="notification"]').isChecked(), false);
	await page.waitForFunction(() => !document.querySelector(".capability-body code").textContent.includes("emit_notification"));
	const functions = await panel.locator("code").textContent();
	for (const width of [360, 1280]) {
		await page.setViewportSize({ width, height: 900 });
		assert.ok(await panel.evaluate(el => el.getBoundingClientRect().right <= innerWidth && document.documentElement.scrollWidth <= innerWidth));
	}
	await page.locator("#create-robot-submit").click();
	await page.waitForURL(/robot\.html\?name=Field%20Scout/);
	await page.waitForSelector(".capability-body code", { state: "attached" });
	assert.equal(await panel.locator("code").textContent(), functions);
	const summary = panel.locator(":scope > summary");
	assert.equal(await summary.textContent(), "Robot capabilities");
	assert.equal(await panel.evaluate(el => el.open), false);
	await page.locator("#robot-tools > summary").click();
	await page.getByRole("link", { name: "Robot capabilities", exact: true }).click();
	await panel.getByText(/A change to the text of a watched page/).waitFor();
	for (const width of [1280, 360]) {
		await page.setViewportSize({ width, height: 900 });
		const report = await panel.boundingBox(), banks = await page.locator(".robot-peripherals").boundingBox();
		assert.equal(report.x, banks.x);
		assert.equal(report.width, banks.width);
		assert.ok(report.y + report.height <= banks.y);
		assert.ok(report.x + report.width <= width);
	}
	await summary.click();
	await page.getByText("Manage robot inputs", { exact: true }).click();
	const sourceInput = page.locator('#robot-input-choices input[value="web-source"]');
	await sourceInput.check();
	await summary.filter({ hasText: "Robot capabilities · 1 needs setup" }).waitFor();
	await sourceInput.uncheck();
	await page.waitForFunction(() => document.querySelector("#robot-capabilities > summary").textContent === "Robot capabilities");
	const data = await page.evaluate(async () => JSON.parse(await (await vfsReady).getasync("/Agents/Field Scout/agent.json")));
	assert.deepEqual(data.robot.emitters, ["action_log"]);
	assert.deepEqual(data.sensors, ["web-text"]);
	assert.equal(data.mission, undefined);
	const checks = await page.evaluate(async () => {
		const vfs = await vfsReady, context = await readRobotRequirements(vfs);
		const data = { sensors: [], robot: { emitters: ["speech"] }, tools: ["calculator", "mcp_retired", "read_file"] };
		const probe = changes => robotCapabilityReport(vfs, "Automation/scout", data, { ...context, ...changes }, new AbortController().signal);
		const compatibility = await probe({ model: { chatProvider: "api", model: "gpt-6.2-sol", apihost: "https://api.openai.com" } });
		const blocked = await probe({ model: { defaultWorker: "empty", workers: { empty: { models: [] } } } });
		const noVoice = await probe({ speech: undefined, saved: { ...context.saved, pages: { speechOutput: { provider: "off" } } } });
		return { compatibility, noVoice, blocked };
	});
	assert.deepEqual(checks.compatibility.functions, []);
	assert.match(checks.compatibility.modelNote[0], /tool-capable model/);
	assert.deepEqual(checks.blocked.functions, []);
	assert.match(checks.blocked.modelNote[0], /Add a model/);
	assert.ok(checks.noVoice.functions.includes("emit_speech"));
	assert.match(checks.noVoice.rows.find(row => row.title === "Speech Emitter").help[0], /Turn on speech output/);
	assert.match(checks.noVoice.rows.find(row => row.title === "mcp_retired").help[0], /MCP Connections/);
	for (const name of ["read_file", "write_file", "run_bash", "run_python", "run_javascript"]) assert.ok(checks.noVoice.functions.includes(name));
	await page.goto(url("robot_profiles") + "?archetype=companion");
	for (const name of ["read_file", "write_file", "list_files", "search_files"]) {
		const box = page.locator("#profile-tool-" + name);
		await box.waitFor();
		assert.ok(await box.isChecked());
		assert.ok(await box.isDisabled());
	}
	const catalog = await page.evaluate(() => WorkstationToolRegistry.configurableTools().map(tool => tool.function.name));
	for (const name of catalog) assert.ok(await page.locator("#profile-tool-" + name).isVisible(), name);
	const checked = await page.locator("#tool-choices input:visible:checked").count();
	assert.equal(await page.locator("#tool-count").textContent(), "(" + checked + " enabled)");
	await page.goto(url("robot_profiles") + "?archetype=scout");
	await page.waitForSelector(".capability-body code", { state: "attached" });
	assert.equal(await page.locator("#profile-scope").inputValue(), "robots");
	assert.equal(await page.locator("#profile-rows input:visible").count(), 10);
	await panel.locator("summary").first().click();
	await panel.getByText(/A change to the text of a watched page/).waitFor();
	await page.goto(url("robot_profiles") + "?profile=builtin%3Achat");
	await page.waitForFunction(() => document.getElementById("profile-title").textContent === "chat");
	assert.equal(await page.locator("#profile-scope").inputValue(), "all");
	assert.ok(await panel.isHidden());
	assert.deepEqual(errors, []);
});
