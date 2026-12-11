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
		const [robot] = await store.instances();
		const root = store.root(robot.name) + "Mind/";
		const guard = { path: store.definitionPath(robot.name), robotId: robot.data.instanceId, stopVersion: 0 };
		const project = createProjectVfs(vfs, root, { guard });
		await project.put("plan.md", "Check the garden.");
		for (const change of [() => project.put("instructions.md", "changed"), () => project.rm("instructions.md"),
			() => project.mv("instructions.md", "old.md"), () => project.cp("plan.md", "instructions.md")]) {
			try { await change(); } catch (error) {
				if (/Only the human operator/.test(error.message)) continue;
				throw error;
			}
			throw new Error("Robot changed its instructions.");
		}
		await llmClient.createConfigStore(vfs).write({ chatProvider: "api", apihost: endpoint, model: "mind-test", workerEdit: { action: "add" } });
		store.channel?.close();
	}, endpoint);
	for (const tab of [page, other]) {
		await tab.goto(url + "?name=Nova");
		await tab.getByText("Robot mind definition", { exact: true }).click();
	}
	const help = page.getByRole("button", { name: "Why is messaging disabled?" });
	const activation = page.getByRole("dialog", { name: "Activate your robot to send a message" });
	for (const width of [1280, 360]) {
		await page.setViewportSize({ width, height: 900 });
		for (const id of ["input", "send"]) {
			const control = page.locator("#robot-message-" + id);
			assert.ok(await control.isDisabled());
			await control.scrollIntoViewIfNeeded();
			const box = await control.boundingBox();
			await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
			await activation.getByRole("button", { name: "Cancel" }).click();
		}
	}
	await help.focus();
	await page.keyboard.press("Enter");
	await activation.getByRole("button", { name: "Activate Robot" }).click();
	await help.waitFor({ state: "hidden" });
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
	assert.equal(prompts[1], "# Instructions\n\nNew instructions.\nKeep it short.\n\n# Mission\n\nNew mission.\n\n# Plan\n\nCheck the garden.");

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

test("the manifest and project tools use the same file-backed Mind", async () => {
	const fs = require("node:fs"), vm = require("node:vm");
	const context = vm.createContext({ structuredClone, WorkspaceConfigStore: { defaultChatProfile: {} },
		llmClient: { requiresToolFreeChat: () => false }, registerRobotEmitterTools() {} });
	for (const file of ["automation-storage", "tool-registry", "workstation-tools", "agent-settings", "vfs-projects", "automation-runtime"]) {
		vm.runInContext(fs.readFileSync(path.resolve(__dirname, "../docs/js/" + file + ".js"), "utf8"), context);
	}
	const Storage = vm.runInContext("AutomationStorage", context);
	const paths = ["Mind/Workspace/", "Mind/workspace/", "Mind/Workspace/demo.js", "Mind/workspace/demo.js",
		"Mind/workspace/demo (1).js", "Mind/Knowledge/knowledge.md", "Mind/workspace/extra.js"];
	const changes = Storage.mindPathChanges(paths);
	assert.equal(changes.get("Mind/Workspace/"), null);
	assert.equal(changes.get("Mind/Workspace/demo.js"), "Mind/workspace/demo.js");
	assert.equal(changes.get("Mind/workspace/demo.js"), "Mind/workspace/demo (2).js");
	assert.equal(changes.get("Mind/Knowledge/knowledge.md"), "Mind/knowledge/knowledge.md");
	assert.ok(!changes.has("Mind/workspace/extra.js"));
	const oldInstructions = Storage.mindInstructions.replaceAll("workspace/", "Workspace/").replaceAll("knowledge/", "Knowledge/");
	assert.equal(Storage.updateMindInstructions("Human instructions.\n" + oldInstructions), "Human instructions.\n" + Storage.mindInstructions);
	const root = "/Agents/Scout/";
	const data = { source: "Automation/Scout", instanceId: "scout", sensors: [], tools: [],
		systemPrompt: Storage.initialInstructions("Observe."), mission: "Watch.", knowledge: "Front door." };
	const manifest = Storage.manifest(data);
	for (const field of Object.keys(Storage.mindFiles)) assert.ok(!Object.hasOwn(JSON.parse(manifest), field));
	const files = new Map(Storage.mindEntries(data).map(entry => [root + entry.path, entry.value]));
	const vfs = { getasync: key => files.get(key), put: (key, value) => files.set(key, value),
		fileSystem: { readRobotMind: (root, names) => [manifest, ...names.map(file => files.get(root + "Mind/" + file))] } };
	const store = { root: () => root, definitionPath: () => root + "agent.json" };
	const signal = new AbortController().signal;
	vm.runInContext("agentSettings = () => ({ toolDescriptions: {} })", context);
	const { registry, tools } = await context.buildRobotReplyTools({ tools: [] }, data, {}, {}, vfs, signal,
		{ store, agent: { name: "Scout", data } });
	const offered = tools.map(tool => tool.function.name);
	for (const name of ["search_agent_knowledge", "list_agent_files", "read_agent_file", "write_agent_file", "update_agent_definition"]) assert.ok(!offered.includes(name));
	for (const tool of ["read_file", "edit_file", "write_file", "search_files", "run_python", "run_javascript", "run_bash"]) assert.ok(offered.includes(tool));
	const write = (path, content) => registry.runTool({ function: { name: "write_file", arguments: JSON.stringify({ path, content }) } }, { signal });
	const mind = await Storage.loadMind(vfs, root);
	const instructions = "# Instructions\n\n" + data.systemPrompt;
	assert.equal(context.robotSystemPrompt({ ...mind, mission: "" }), instructions);
	assert.equal(context.robotSystemPrompt({ ...mind, mission: " \n\t", plan: "- Observe." }), instructions + "\n\n# Plan\n\n- Observe.");
	const basePrompt = instructions + "\n\n# Mission\n\nWatch.";
	assert.equal(context.robotSystemPrompt(mind), basePrompt);
	assert.equal(context.robotSystemPrompt({ ...mind, plan: " \n\t" }), basePrompt);
	assert.equal(context.robotSystemPrompt({ ...mind, plan: "- Observe." }), basePrompt + "\n\n# Plan\n\n- Observe.");
	assert.equal(await write("./plan.md", "Check the door."), "OK");
	assert.equal(await write("workspace/report.js", "console.log(1)"), "OK");
	assert.equal(await write("../agent.json", "bad"), "Unable to write file.");
	const loaded = await Storage.loadMind(vfs, root);
	assert.equal(loaded.plan, "Check the door.");
	assert.equal(loaded.knowledge, "Front door.");
	assert.match(loaded.systemPrompt, /Leave this file unchanged/);
	assert.ok(files.has(root + "Mind/workspace/report.js"));
});
