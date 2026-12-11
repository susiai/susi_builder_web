"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const { test } = require("node:test");
const { pathToFileURL } = require("node:url");
let chromium;
try { ({ chromium } = require("playwright")); } catch (error) { if (error.code !== "MODULE_NOT_FOUND") throw error; }

test("portable robot journals retain questions and resume an interrupted emitter without replay", { skip: !chromium }, async t => {
	const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
		args: ["--disable-gpu", "--single-process", "--no-zygote"] });
	t.after(() => browser.close());
	const page = await browser.newPage();
	await page.goto(pathToFileURL(path.resolve(__dirname, "../docs/robot.html")).href);
	const result = await page.evaluate(async () => {
		const vfs = await vfsReady, store = new AutomationStorage(vfs), output = new RobotEmitterStore(vfs);
		const robot = await store.createInstance("Automation/Absent", { useCase: "Assist", systemPrompt: "Listen.", mission: "", knowledge: "",
			sensors: [], tools: [], robot: { emitters: ["question", "action_log", "sound"], wireframe: "wireframe.obj" } }, "Original");
		const root = store.root(robot.name);
		const mesh = "# custom mesh\nv 0 0 0\nv 2 0 0\nv 0 1 0\nf 1 2 3\n";
		await vfs.put(root + "wireframe.obj", mesh);
		const descriptor = { tag: "microphone", gain: 7 };
		await vfs.update(store.definitionPath(robot.name), raw => {
			const data = JSON.parse(raw);
			delete data.schemaVersion;
			delete data.knowledge;
			data.sensors = [descriptor, "future-input"];
			data.extra = { future: true };
			return JSON.stringify(data);
		});
		const owner = robot.data.instanceId;
		const question = { kind: "question", text: "Which way?", options: ["Left", "Right"], createdAt: Date.now(),
			instanceId: owner, agent: robot.name, id: "original-question" };
		await vfs.put(emitterActivityPath, JSON.stringify([question]));
		for (let i = 0; i < 205; i++) await output.emit("action_log", { text: "Test " + i }, {});
		await Promise.all([output.read(owner), output.read(owner)]);

		const config = llmClient.createConfigStore(vfs);
		await config.write({ chatProvider: "api", apihost: "http://localhost:11434", model: "test", workerEdit: { action: "add" } });
		const stamp = await store.newLog(robot);
		const stop = new AbortController();
		let played = 0, requests = 0;
		const runtime = new AutomationRuntime(store, output, () => { played++; stop.abort(); });
		runtime.client = {
			selectModel: () => ({ options: {} }), supportsImages: () => false,
			async streamChat({ messages }) {
				requests++;
				if (messages.at(-1).role === "tool") return { message: { role: "assistant", content: "Finished" } };
				return { message: { role: "assistant", content: "", tool_calls: [
					{ id: "a", type: "function", function: { name: "emit_action_log", arguments: '{"text":"Started"}' } },
					{ id: "b", type: "function", function: { name: "emit_sound", arguments: "{}" } }
				] } };
			}
		};
		let aborted;
		try { await runtime.runReply(robot, stamp, { prompt: "Start", signal: stop.signal }); }
		catch (error) { aborted = error.name; }
		const interrupted = JSON.parse(await vfs.getasync(store.logPath(robot, stamp)));
		await new WorkspaceConfigStore(vfs).update(config => {
			(config.pages.emitters ??= {}).sound = { path: "/Sounds/bell.wav" };
			return config;
		});
		const { blob } = await extractRobotSoul(store, robot);
		const notes = [];
		const name = await importRobotSoul(store, new File([blob], "Original.zip"), notes);
		const copy = (await store.instances()).find(item => item.name === name);
		for (const agent of [robot, copy]) await runtime.runReply(agent, stamp, { signal: new AbortController().signal });
		await output.answer(question.id, "Left", owner);
		await output.answer(question.id, "Right", copy.data.instanceId);
		const originalEvents = await output.read(owner), clonedEvents = await output.read(copy.data.instanceId);
		const rejected = [];
		for (const issue of ["future schema", "foreign event"]) {
			const archived = await vfs.archive.readFolder(new File([blob], "Check.zip"), "agent.json");
			const file = archived.entries.find(entry => entry.path === (issue === "future schema" ? "agent.json" : RobotEmitterStore.journalFile));
			const value = JSON.parse(file.value);
			if (issue === "future schema") value.schemaVersion = 2;
			else value[0].instanceId = "foreign";
			file.value = JSON.stringify(value);
			const invalid = await vfs.archive.writeFolder("Check", archived.entries, "Check/");
			try { await importRobotSoul(store, new File([invalid.blob], "Check.zip")); }
			catch (error) { rejected.push(error.message); }
		}
		return { rejected, rawSensors: JSON.parse(await vfs.getasync(store.definitionPath(name))).sensors, count: (await store.instances()).length, aborted, played, requests, interrupted: interrupted.at(-1).tool_call_id, notes, copy: copy.data, name,
			freshId: copy.data.instanceId !== owner, mesh: await vfs.getasync(store.root(name) + "wireframe.obj") === mesh,
			results: [originalEvents, clonedEvents].map(rows => rows.map(row => [row.kind, row.id, row.answer])),
			legacyRows: (await RobotEmitterStore.rows(vfs, emitterActivityPath)).some(row => row.instanceId),
			answers: await Promise.all([owner, copy.data.instanceId].map(id => output.readAnswer(question.id, id))) };
	});
	assert.equal(result.aborted, "AbortError");
	assert.equal(result.interrupted, "a");
	assert.equal(result.played, 1);
	assert.equal(result.requests, 3);
	assert.equal(result.results[0].length, 3);
	assert.deepEqual(result.results[0].map(row => row.slice(0, 2)), result.results[1].map(row => row.slice(0, 2)));
	assert.deepEqual(result.answers.map(row => row.answer), ["Left", "Right"]);
	assert.equal(result.legacyRows, true);
	assert.equal(result.name, "Original (2)");
	assert.ok(result.mesh && result.freshId);
	assert.equal(result.copy.awake, false);
	assert.equal(result.copy.source, "Automation/Absent");
	assert.equal(result.copy.schemaVersion, undefined);
	assert.equal(result.copy.knowledge, "");
	assert.deepEqual(result.copy.extra, { future: true });
	assert.deepEqual(result.copy.sensors, ["microphone", "future-input"]);
	assert.deepEqual(result.rawSensors, [{ tag: "microphone", gain: 7 }, "future-input"]);
	assert.match(result.notes.join(" "), /future-input/);
	assert.match(result.notes.join(" "), /Voice Models/);
	assert.match(result.notes.join(" "), /Sounds\/bell.wav/);
	assert.match(result.rejected[0], /Unsupported agent schema version 2/);
	assert.match(result.rejected[1], /owner/);
	assert.equal(result.count, 2);
});
