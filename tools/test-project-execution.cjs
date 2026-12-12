"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");
const { pathToFileURL } = require("node:url");
let chromium;
try { ({ chromium } = require("playwright")); } catch (error) { if (error.code !== "MODULE_NOT_FOUND") throw error; }

const docs = path.resolve(__dirname, "../docs");
const url = name => pathToFileURL(path.join(docs, name + ".html")).href;

for (const root of ["/Apps/Example/", "/Agents/Scout/Mind/"]) {
	test(root + " resolves aliases once, preserves literal paths and closes an interrupted reply", async () => {
		const events = [];
		const signal = new AbortController().signal;
		const guard = root.startsWith("/Apps/") ? { runId: "app" } : { robotId: "robot" };
		const vfs = {
			checkRun(active, project) {
				assert.equal(project, root);
				assert.deepEqual({ ...active }, { ...guard, signal });
			},
			runPython: (project, script) => [project, script],
			runJavaScript: (project, script) => [project, script]
		};
		const env = vm.createContext({ loadBuilderScript() {}, susiLinuxClient: {
			run(storage, project, command, options) {
				assert.equal(storage, vfs);
				assert.equal(project, root);
				assert.equal(options.signal, signal);
				events.push(command);
				if (command === "stop") throw new Error("Interrupted");
			},
			finishRun(storage, project, fence) {
				assert.equal(project, root);
				assert.deepEqual({ ...fence }, guard);
				events.push("closed");
			}
		} });
		for (const file of ["vfs-projects", "project-execution"]) {
			vm.runInContext(fs.readFileSync(path.join(docs, "js", file + ".js"), "utf8"), env);
		}
		for (const invalid of ["/", "/.webstation/", root + "../", ""]) {
			assert.throws(() => env.createProjectExecutionContext({ root: invalid, guard, vfs }));
		}
		const execution = env.createProjectExecutionContext({ vfs, root, guard });
		const files = await execution.files({ signal });
		for (const prefix of ["", "./", root, "~/susi/", "/home/user/susi/"]) {
			assert.equal(files.projectPath(prefix + "workspace/test"), "./workspace/test");
			assert.deepEqual(await files.runPython(prefix + "test.py", signal), [root, "test.py"]);
			assert.deepEqual(await files.runJavaScript(prefix + "test.js", signal), [root, "test.js"]);
			assert.throws(() => files.projectPath(prefix + "../test"), /leaves the project/);
		}
		for (const literal of ["./home/user/susi/x", "./~/susi/x", "./Mind/x", "./Example/x", "./workspace/x"]) {
			assert.equal(files.projectPath(literal), literal);
		}
		assert.equal(files.projectPath("home/user/susi/x"), "./home/user/susi/x");
		assert.equal(files.projectPath("home/user/susi"), "./home/user/susi");
		assert.deepEqual(await files.runPython("home/user/susi/test.py", signal), [root, "home/user/susi/test.py"]);
		assert.deepEqual(await files.runJavaScript("home/user/susi/test.js", signal), [root, "home/user/susi/test.js"]);
		assert.equal(files.projectPath("/workspace/x"), "./workspace/x");
		assert.equal(files.projectPath("/home/user/susi"), "./");
		assert.equal(files.projectPath("~/susi2/file"), "./~/susi2/file");
		const cmd = "printf '%s' '~/susi' > ./output";
		try {
			await execution.runBash(cmd, { signal });
			await assert.rejects(execution.runBash("stop", { signal }), /Interrupted/);
			assert.deepEqual(events, [cmd, "stop"]);
		} finally { await execution.close(); }
		await execution.close();
		assert.deepEqual(events, [cmd, "stop", "closed"]);
		await assert.rejects(execution.files({ signal }), /ended/);
	});
}

async function browserPage(t) {
	const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ["--disable-gpu"] });
	t.after(() => browser.close());
	const page = await browser.newPage();
	page.setDefaultTimeout(10000);
	await page.goto(url("robot"));
	return page;
}

test("app and Mind file tools distinguish a relative home directory from Linux shortcuts", { skip: !chromium }, async t => {
	const page = await browserPage(t);
	const results = await page.evaluate(async () => {
		const vfs = await vfsReady, signal = AbortSignal.timeout(10000);
		const results = [];
		for (const root of ["/Apps/Example/", "/Apps/home/", "/Agents/Scout/Mind/"]) {
			const files = createProjectVfs(vfs, root);
			const registry = new WorkstationToolRegistry({ vfs: () => files, profile: { tools: [
				"read_file", "write_file", "edit_file", "mkdir", "list_files", "file_exists",
				"copy_file", "rename_file", "delete_file", "search_files"
			] } });
			const call = (name, args) => registry.runTool({ function: { name, arguments: JSON.stringify(args) } }, { signal });
			const dir = "home/user/susi/", path = dir + "notes.txt";
			await vfs.put(root + "notes.txt", "original");
			await vfs.put(root + path, "nested");
			const read = await call("read_file", { path });
			await call("write_file", { path, content: "updated" });
			const afterWrite = await vfs.getasync(root + "notes.txt");
			await call("edit_file", { filename: path, edits: [{ oldText: "updated", newText: "edited" }] });
			const search = await call("search_files", { path: dir, pattern: "edited" });
			await call("mkdir", { path: dir + "sub" });
			await call("copy_file", { from: path, to: dir + "sub/copy.txt" });
			await call("rename_file", { from: dir + "sub/copy.txt", to: dir + "sub/moved.txt" });
			const listed = (await call("list_files", { path: dir + "sub" })).split("\n").filter(entry => !entry.endsWith("/"));
			const exists = await call("file_exists", { path: dir + "sub/moved.txt" });
			await call("delete_file", { path: dir + "sub/moved.txt" });
			const removed = await call("file_exists", { path: "./" + dir + "sub/moved.txt" });
			const absolute = await call("read_file", { path: "/home/user/susi/notes.txt" });
			await call("write_file", { path: "~/susi/notes.txt", content: "root" });
			results.push({ read, afterWrite, search: search.output, listed, exists, removed, absolute,
				rootFile: await vfs.getasync(root + "notes.txt"), nested: await vfs.getasync(root + path) });
		}
		return results;
	});
	for (const result of results) assert.deepEqual(result, {
		read: "nested", afterWrite: "original", search: "./home/user/susi/notes.txt:1:edited",
		listed: ["./home/user/susi/sub/moved.txt"], exists: "true", removed: "false",
		absolute: "original", rootFile: "root", nested: "edited"
	});
});

test("VFS and Linux host check both project owners before boot and runners save under the selected root", { skip: !chromium }, async t => {
	const page = await browserPage(t);
	// Optional local copy of the exact Pyodide distribution. No network downloads in tests.
	const pyodide = process.env.PYODIDE_DIR;
	if (pyodide) await page.route("https://cdn.jsdelivr.net/pyodide/v314.0.8/full/*", route => {
		const name = path.basename(new URL(route.request().url()).pathname);
		return route.fulfill({ path: path.join(pyodide, name), headers: { "Access-Control-Allow-Origin": "*" },
			contentType: name.endsWith(".mjs") ? "text/javascript" : name.endsWith(".wasm") ? "application/wasm" : "application/octet-stream" });
	});
	const outcomes = await page.evaluate(async python => {
		await loadBuilderScripts("workstation-state.js", "linux-runtime.js", "file-search.js");
		const vfs = await window.vfsReady, robots = new AutomationStorage(vfs), runs = new WorkspaceRunStore(vfs);
		const agent = await robots.createInstance("Automation/Scout", { systemPrompt: "Keep", mission: "", useCase: "Test",
			knowledge: "", sensors: [], tools: [] }, "Scout");
		const app = "/Apps/Example/", mind = robots.root(agent.name) + "Mind/";
		await vfs.fileSystem.mkdir(app + "workspace", { recursive: true });
		const run = await runs.start({ project: app, profile: "builder", prompt: "Test" });
		const robotGuard = { path: robots.definitionPath(agent.name), robotId: agent.data.instanceId, stopVersion: 0 };
		const signal = AbortSignal.timeout(60000);
		const rejected = async (operation, expected) => {
			try { await operation(); } catch (error) { if (expected.test(error.message)) return; throw error; }
			throw new Error("Expected rejection: " + expected);
		};
		const outcomes = [];
		for (const [root, guard, other] of [[app, runs.fence(run.id), mind], [mind, robotGuard, app]]) {
			await rejected(() => createProjectExecutionContext({ vfs, root: other, guard }).files({ signal }), /does not belong/);
			for (const [project, fence] of [[other, guard], [root, undefined], [null, guard]]) {
				await rejected(() => susiLinux.use(vfs, project, fence, signal, () => {}, () => {}), /does not belong|requires an active run|needs a project/);
			}
			const review = createChatFileReview(vfs, root);
			const execution = createProjectExecutionContext({ vfs, root, guard, review });
			const files = await execution.files({ signal });
			await files.put("./workspace/details/", "");
			await files.put("~/susi/workspace/details/input.txt", root);
			const search = await searchAgentFiles(() => files, { pattern: "Example|Scout", path: "/home/user/susi/workspace/details" }, signal);
			if (root === mind) await rejected(() => files.put("~/susi/instructions.md", "bad"), /human operator/);
			await files.put("workspace/run.js", 'import { readFile, writeFile } from "node:fs/promises"; await writeFile("./js.txt", await readFile("./workspace/details/input.txt"));');
			const js = await files.runJavaScript("~/susi/workspace/run.js", signal);
			if (js.exit_code) throw new Error(js.stderr);
			if (python) {
				await files.put("workspace/run.py", 'from pathlib import Path\nPath("py.txt").write_text(Path("js.txt").read_text())');
				const py = await files.runPython("./workspace/run.py", signal);
				if (py.exit_code) throw new Error(py.stderr);
			}
			const changed = (await review.summarize()).files.map(file => file.path);
			outcomes.push({ root, content: await files.getasync(python ? "py.txt" : "js.txt"), search, changed });
			await execution.close();
		}
		await runs.finish(run.id, "completed");
		await rejected(() => vfs.checkRun(runs.fence(run.id), app), /expired or stopped/);
		await rejected(() => vfs.checkRun({ ...robotGuard, stopVersion: 1 }, mind), /stopped or replaced/);
		return outcomes;
	}, !!pyodide);
	for (const { root, content, search, changed } of outcomes) {
		assert.equal(content, root);
		assert.equal(search.output, "./workspace/details/input.txt:1:" + root);
		assert.ok(changed.includes("js.txt"));
		if (pyodide) assert.ok(changed.includes("py.txt"));
	}
});

test("robot reviews follow committed writes and omit concurrent operator edits", { skip: !chromium }, async t => {
	const page = await browserPage(t);
	const result = await page.evaluate(async () => {
		const vfs = await vfsReady, other = await VirtualFileSystem.open();
		const store = new AutomationStorage(vfs);
		const agent = await store.create("Automation/scout", "Reporter");
		const root = store.root(agent.name) + "Mind/";
		const guard = { path: store.definitionPath(agent.name), robotId: agent.data.instanceId, stopVersion: 0 };
		const review = createChatFileReview(vfs, root);
		const execution = createProjectExecutionContext({ vfs, root, guard, review });
		const signal = AbortSignal.timeout(15000);
		const files = await execution.files({ signal });
		try {
			await vfs.put(root + "read.js", 'console.log("done")');
			await vfs.put(root + "write.js", 'import {writeFile} from "node:fs/promises"; await writeFile("result.txt", "robot");');
			await vfs.put(root + "abort.js", 'import {writeFile} from "node:fs/promises"; await writeFile("attempt.txt", "never"); await writeFile("instructions.md", "blocked");');
			// A second connection writes after the runner takes its input snapshot.
			const edited = new Promise((resolve, reject) => {
				const observer = new MutationObserver(() => {
					if (!document.querySelector('iframe[title*="interpreter"]')) return;
					observer.disconnect();
					Promise.all(["instructions.md", "plan.md", "human.txt"].map(path =>
						other.put(root + path, "operator only"))).then(resolve, reject);
				});
				observer.observe(document.body, { childList: true });
				signal.addEventListener("abort", () => { observer.disconnect(); reject(signal.reason); }, { once: true });
			});
			const [run] = await Promise.all([files.runJavaScript("read.js", signal), edited]);
			const readOnly = await review.summarize();
			let blocked;
			try { await files.runJavaScript("abort.js", signal); } catch (error) { blocked = error.message; }
			const aborted = await review.summarize();
			await files.runJavaScript("write.js", signal);
			await files.cp("result.txt", "copy.txt");
			await files.mv("copy.txt", "moved.txt");
			await files.put("temp.txt", "temporary");
			await files.rm("temp.txt");
			await files.put("shared.txt", "first");
			await other.put(root + "shared.txt", "operator only");
			await files.put("shared.txt", "last");
			await other.put(root + "result.txt", "operator only");
			return { run, readOnly, blocked, aborted, saved: await review.summarize(),
				current: await vfs.getasync(root + "result.txt") };
		} finally { await execution.close(); other.close(); }
	});
	assert.equal(result.run.exit_code, 0);
	assert.equal(result.readOnly, undefined);
	assert.match(result.blocked, /human operator/);
	assert.equal(result.aborted, undefined);
	assert.equal(result.current, "operator only");
	assert.equal(result.saved.partial, true);
	assert.deepEqual(result.saved.files.map(file => file.path), ["moved.txt", "result.txt"]);
	for (const file of result.saved.files) assert.match(file.patch, /\+robot/);
	assert.doesNotMatch(JSON.stringify(result.saved), /operator only|instructions\.md|human\.txt|attempt\.txt/);
});

test("the dashboard, Automation and Coding Agent show scoped file changes and keep patches out of prompts", { skip: !chromium }, async t => {
	const page = await browserPage(t);
	const endpoint = "http://localhost:11434";
	const rounds = [], errors = [];
	page.on("pageerror", error => errors.push(error.message));
	await page.route(endpoint + "/**", route => {
		const messages = route.request().postDataJSON()?.messages;
		if (!messages) return route.fulfill({ json: { data: [{ id: "review" }] } });
		rounds.push(messages);
		const edit = messages.at(-1).content === "Save";
		const tool_calls = edit ? [{ id: "write", type: "function", function: { name: "write_file",
			arguments: JSON.stringify({ path: "~/susi/report.txt", content: "Updated" }) } }] : undefined;
		return route.fulfill({ json: { choices: [{ finish_reason: edit ? "tool_calls" : "stop",
			message: { role: "assistant", content: edit ? "" : "Finished", tool_calls } }] } });
	});
	await page.evaluate(async endpoint => {
		const vfs = await window.vfsReady, robots = new AutomationStorage(vfs);
		await robots.createInstance("Automation/Scout", { systemPrompt: "Custom rules.", useCase: "Testing", mission: "", knowledge: "",
			sensors: [], tools: [] }, "Scout", { customInstructions: true });
		await vfs.put("/Agents/Scout/Mind/report.txt", "Previous content");
		await vfs.fileSystem.mkdir("/Apps/Example/", { recursive: true });
		await vfs.put("/Apps/Example/index.html", "Test");
		await llmClient.createConfigStore(vfs).write({ chatProvider: "api", apihost: endpoint, model: "review", workerEdit: { action: "add" } });
	}, endpoint);
	async function checkReview(selector, expected) {
		const review = page.locator(selector).first();
		await review.locator("summary").first().click();
		await review.locator("li summary").click();
		assert.match(await review.locator("pre").textContent(), /\+Updated/);
		assert.equal(new URL(await review.locator("a").getAttribute("href"), page.url()).searchParams.get("file"), expected);
		for (const width of [360, 1280]) {
			await page.setViewportSize({ width, height: 900 });
			const rect = await review.boundingBox();
			assert.ok(rect.x >= 0 && rect.x + rect.width <= width + 1, JSON.stringify(rect));
		}
	}
	await page.goto(url("robot") + "?name=Scout");
	await page.getByRole("button", { name: "Activate Robot" }).click();
	await page.locator("#robot-message-input").fill("Save");
	await page.click("#robot-message-send");
	const file = "/Agents/Scout/Mind/report.txt";
	await checkReview("#robot-file-review", file);
	assert.match(rounds[0][0].content, /Mind folder/);
	assert.match(rounds[0][0].content, /Custom rules/);
	await page.goto(url("robot_build_automation") + "?name=Scout");
	await checkReview(".chat-file-review", file);
	await page.locator("#chat-input").fill("Next turn");
	await page.click("#chat-send");
	await page.locator(".chat-reply").nth(1).getByText("Finished").waitFor();
	assert.ok(!JSON.stringify(rounds.at(-1)).includes("Previous content"));
	assert.ok(!rounds.at(-1).some(message => message.fileReview));
	await page.goto(url("app_build_codingagent") + "?project=/Apps/Example/&profile=builder");
	await page.locator("#chat-input:enabled").fill("Save");
	await page.click("#chat-send");
	await checkReview(".chat-file-review", "/Apps/Example/report.txt");
	assert.deepEqual(errors, []);
});
