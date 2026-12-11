"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const { test } = require("node:test");
const { pathToFileURL } = require("node:url");
let chromium;
try { ({ chromium } = require("playwright")); } catch (error) { if (error.code !== "MODULE_NOT_FOUND") throw error; }

test("profile sensor checkboxes store stable tags independently of tool grants and capture", { skip: !chromium }, async t => {
	const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
		args: ["--disable-gpu", "--single-process", "--no-zygote"] });
	t.after(() => browser.close());
	const page = await browser.newPage();
	const open = file => page.goto(pathToFileURL(path.resolve(__dirname, "../docs", file + ".html")).href);
	await open("robot_configuration_sensors");
	await page.waitForSelector("#terminal-toggle:enabled");
	const tags = await page.locator("h2 .sensor-tag").allTextContents();
	assert.equal(new Set(tags).size, 10);
	await open("robot_profiles");
	const tagBox = tag => page.locator('#profile-sensors input[value="' + tag + '"]');
	const select = async id => {
		if (!id.startsWith("custom:Automation/")) await page.locator("#profile-scope").selectOption("all");
		await page.locator('input[name="selected-profile"][value="' + id + '"]').check();
		await page.waitForSelector("#profile-editor:enabled");
	};
	const save = async () => {
		await page.locator("#profile-save").click();
		await page.getByText("Profile saved.", { exact: true }).waitFor();
	};
	const config = () => page.evaluate(async () => new WorkspaceConfigStore(await vfsReady).read());
	const assertBadge = async label => {
		assert.equal(await page.locator("#selected-profile-type").innerText(), label);
		assert.equal(await page.locator("tr:has(input:checked) .profile-type").innerText(), label);
	};
	await page.waitForSelector("#profile-editor:enabled");
	assert.deepEqual(await page.locator("#profile-sensors input").evaluateAll(boxes => boxes.map(box => box.value)), tags);
	for (const width of [1280, 360]) {
		await page.setViewportSize({ width, height: 900 });
		assert.ok(await page.locator("#profile-sensors").evaluate(list => list.scrollWidth <= list.clientWidth));
	}
	const sensorBoxes = page.locator("#profile-sensors input");
	const assertDisabled = async () => {
		assert.equal(await sensorBoxes.count(), tags.length);
		assert.equal(await sensorBoxes.filter({ visible: true }).count(), tags.length);
		assert.equal(await page.locator("#profile-sensors input:disabled").count(), tags.length);
	};
	const create = async (type, name, duplicate = false) => {
		await page.locator('input[name="kind"][value="' + type + '"]').check();
		await page.locator("#profile-name").fill(name);
		await page.locator(duplicate ? "#profile-copy" : "#profile-create button[type=submit]:first-of-type").click();
		await page.getByText(type === "automation" ? "Robot profile created." : "Profile created. Choose it in Coding Agent.", { exact: true }).waitFor();
	};
	for (const id of ["builtin:builder", "builtin:planner", "builtin:chat", "prompt:expert", "prompt:coding"]) {
		await select(id);
		await assertDisabled();
	}
	await create("interactive", "reviewer");
	await assertDisabled();
	// The type radio selects what to create next, not what the open editor can change.
	await page.locator('input[name="kind"][value="automation"]').check();
	await assertBadge("Coding Agent");
	await assertDisabled();
	await create("automation", "status-watch");
	await assertBadge("Robot");
	for (const width of [1280, 360]) {
		await page.setViewportSize({ width, height: 900 });
		for (const badge of await page.locator(".profile-type:visible").all()) {
			const box = await badge.boundingBox();
			assert.ok(box.width > 0 && box.x >= 0 && box.x + box.width <= width);
		}
	}
	assert.equal(await page.locator("#profile-sensors input:enabled").count(), tags.length);
	assert.equal(await tagBox("continuation").isChecked(), false);
	await tagBox("terminal").check();
	await select("custom:reviewer");
	await assertDisabled();
	assert.equal(await tagBox("terminal").isChecked(), false);
	await select("custom:Automation/status-watch");
	assert.ok(await tagBox("terminal").isChecked());
	await tagBox("web-text").check();
	await save();
	await page.reload();
	await select("custom:Automation/status-watch");
	assert.ok(await tagBox("web-text").isChecked());
	await create("automation", "second-watch", true);
	assert.ok(await tagBox("terminal").isChecked());
	await tagBox("terminal").uncheck();
	await save();
	await create("interactive", "reviewer-copy", true);
	await assertDisabled();
	const records = (await config()).agentDefinitions;
	assert.equal(records.reviewer.kind, "coding");
	assert.equal(records["reviewer-copy"].kind, "coding");
	assert.equal(records["Automation/status-watch"].kind, "automation");
	assert.equal(records["Automation/second-watch"].kind, "automation");
	assert.deepEqual(records["Automation/status-watch"].sensors, ["terminal", "web-text"]);
	assert.deepEqual(records["Automation/second-watch"].sensors, ["web-text"]);
	assert.ok(!records["Automation/status-watch"].tools.includes("sensor_terminal"));
	assert.equal(records["reviewer-copy"].sensors, undefined);

	// Older non-Automation definitions may have stored tags. Editing their prompt
	// preserves the record, and duplicating them cannot activate those old tags.
	await page.evaluate(async () => new WorkspaceConfigStore(await vfsReady).update(data => {
		data.agentDefinitions.reviewer.sensors = ["camera"];
		delete data.agentDefinitions.reviewer.kind;
		delete data.agentDefinitions["Automation/status-watch"].kind;
		return data;
	}));
	await page.reload();
	await select("custom:Automation/status-watch");
	await assertBadge("Robot");
	assert.equal((await config()).agentDefinitions["Automation/status-watch"].kind, undefined);
	await select("custom:reviewer");
	await assertBadge("Coding Agent");
	assert.equal((await config()).agentDefinitions.reviewer.kind, undefined);
	await assertDisabled();
	await page.fill("#profile-prompt", "Review documents.");
	await save();
	assert.deepEqual((await config()).agentDefinitions.reviewer.sensors, ["camera"]);
	await create("automation", "from-reviewer", true);
	assert.deepEqual((await config()).agentDefinitions["Automation/from-reviewer"].sensors, []);
});
