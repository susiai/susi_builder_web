"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const { test } = require("node:test");
const { pathToFileURL } = require("node:url");
let chromium;
try { ({ chromium } = require("playwright")); } catch (error) { if (error.code !== "MODULE_NOT_FOUND") throw error; }

test("robot tool bookmarks follow the selection and a broken soul can be repaired in Code Studio", { skip: !chromium }, async t => {
	const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
		args: ["--disable-gpu", "--single-process", "--no-zygote"] });
	t.after(() => browser.close());
	const context = await browser.newContext();
	const page = await context.newPage();
	page.setDefaultTimeout(7500);
	const url = file => pathToFileURL(path.resolve(__dirname, "../docs", file + ".html")).href;
	const beta = "Beta & Co";
	await page.goto(url("robot"));
	const identity = await page.evaluate(async name => {
		const vfs = await vfsReady, store = new AutomationStorage(vfs);
		await store.create("Automation/companion", "Alpha");
		const robot = await store.create("Automation/lookout", name);
		store.channel?.close();
		return robot.data.instanceId;
	}, beta);
	for (const [file, picker] of [["robot_build_automation", null], ["robot_build_wireframe", "#wireframe-robot"], ["robot_configuration_emitter", "#emitter-target"]]) {
		await page.goto(url(file) + "?name=Alpha");
		if (picker) await page.locator(picker + ":enabled").selectOption({ label: beta });
		else await page.locator("#chat-project-list button").filter({ hasText: beta }).click();
		await page.waitForFunction(value => new URL(location.href).searchParams.get("name") === value, beta);
		await page.reload();
		if (picker) await page.waitForFunction(([selector, id]) => document.querySelector(selector)?.value === id, [picker, identity]);
		else await page.waitForFunction(value => document.querySelector("#active-name")?.textContent === value, beta);
	}
	for (const width of [360, 1280]) {
		await page.setViewportSize({ width, height: 900 });
		assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
	}
	const designer = await page.context().newPage();
	await designer.goto(url("robot_build_wireframe") + "?" + new URLSearchParams({ name: beta }));
	await designer.locator("#wireframe-robot:enabled").waitFor();
	await page.evaluate(async id => {
		const store = new AutomationStorage(await vfsReady);
		await store.rename((await store.instances()).find(robot => robot.data.instanceId === id), "New name");
		store.channel?.close();
	}, identity);
	for (const tab of [page, designer]) await tab.waitForFunction(() => new URL(location.href).searchParams.get("name") === "New name");
	await designer.close();

	await page.goto(url("robot_profiles") + "?archetype=lookout");
	await page.locator('input[value="custom:Automation/scout"]').check();
	await page.waitForFunction(() => location.search === "?archetype=scout");
	await page.reload();
	await page.waitForFunction(() => document.getElementById("profile-title").textContent === "Scout");
	await page.locator("#profile-create-robot").click();
	await page.locator(".creator-templates summary").click();
	await page.getByRole("button", { name: /Lookout/ }).click();
	await page.waitForFunction(() => location.search === "?archetype=lookout");

	await page.goto(url("robot"));
	const source = await page.evaluate(async () => {
		const vfs = await vfsReady;
		const file = "/Agents/New name/agent.json";
		const original = await vfs.getasync(file);
		await vfs.update(file, () => "{broken");
		await vfs.addFolderTree("Other", [{ path: "agent.json", value: "{}" }], { parent: "/Agents/" });
		return original;
	});
	await page.reload();
	const repair = page.getByRole("link", { name: "Open agent.json for New name" });
	await repair.waitFor();
	assert.equal(await page.locator(".robot-repair").count(), 1);
	assert.ok(await repair.evaluate(link => link.closest("li").nextElementSibling.classList.contains("workspace-new-tile")));
	await repair.click();
	await page.waitForFunction(() => document.getElementById("studio-path")?.textContent.includes("/Agents/New name/agent.json"));
	await page.evaluate(text => ace.edit(document.querySelector(".ace_editor")).setValue(text, -1), source);
	await page.locator("#studio-save").click();
	await page.waitForFunction(async text => await (await vfsReady).getasync("/Agents/New name/agent.json") === text, source);
	await page.goto(url("robot"));
	await page.getByRole("button", { name: "Pin New name to Home" }).waitFor();
	assert.equal(await page.locator(".robot-repair").count(), 0);
	assert.equal(await page.evaluate(async () => (await AutomationStorage.instances(await vfsReady)).find(r => r.name === "New name").data.instanceId), identity);
});
