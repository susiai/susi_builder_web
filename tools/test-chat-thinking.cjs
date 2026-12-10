"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const { test } = require("node:test");
const { pathToFileURL } = require("node:url");
let chromium;
try { ({ chromium } = require("playwright")); } catch (error) { if (error.code !== "MODULE_NOT_FOUND") throw error; }

test("Thinking opens before a token, follows live chunks, and reopens from Chat and Automation history", {
	skip: !chromium, timeout: 60000
}, async t => {
	const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
		args: ["--disable-gpu", "--single-process", "--no-zygote"] });
	t.after(() => browser.close());
	const page = await browser.newPage();
	page.setDefaultTimeout(7500);
	const url = file => pathToFileURL(path.resolve(__dirname, "../docs", file + ".html")).href;
	const endpoint = "http://localhost:11434";
	await page.addInitScript(endpoint => {
		const fetch = window.fetch;
		window.fetch = async (input, init) => {
			if (!String(input).startsWith(endpoint)) return fetch(input, init);
			if (!String(input).endsWith("/chat/completions")) return Response.json({ data: [{ id: "example" }] });
			if (!JSON.parse(init.body).stream) return Response.json({ choices: [{ message: { content: "Test" }, finish_reason: "stop" }] });
			return new Response(new ReadableStream({
				start(controller) {
					const write = data => controller.enqueue(new TextEncoder().encode("data: " + data + "\n\n"));
					window.sendDelta = delta => write(JSON.stringify({ choices: [{ delta }] }));
					window.endReply = () => { write("[DONE]"); controller.close(); };
				}
			}), { headers: { "Content-Type": "text/event-stream" } });
		};
	}, endpoint);
	await page.goto(url("robot_build_automation"));
	await page.evaluate(async endpoint => {
		const vfs = await vfsReady, workspace = new WorkspaceConfigStore(vfs);
		await llmClient.createConfigStore(vfs).write({ chatProvider: "api", apihost: endpoint, model: "example",
			thinking: true, workerEdit: { action: "add" } });
		await workspace.update(config => {
			const worker = config.workers[config.defaultWorker];
			worker.models = worker.models.filter(item => item.model === "example");
			return config;
		});
		const definitions = await AgentDefinitions.open(workspace);
		await definitions.create("Automation/ThinkingTest", { useCase: "Test", mission: "", knowledge: "", systemPrompt: "Reply briefly.", tools: [], sensors: [] });
		const store = new AutomationStorage(vfs);
		await store.create("Automation/ThinkingTest");
		store.channel?.close();
	}, endpoint);

	for (const file of ["chat", "app_build_codingagent", "robot_build_automation"]) {
		await page.setViewportSize({ width: file === "robot_build_automation" ? 375 : 1280, height: 800 });
		await page.goto(url(file));
		if (file === "app_build_codingagent") {
			await page.click("#chat-project-new");
			await page.fill("#chat-project-name", "ThinkingTest");
			await page.click("#chat-project-create");
		}
		await page.locator("#chat-input:enabled").fill("Test the stream.");
		await page.click("#chat-send");
		await page.waitForFunction(() => !!window.sendDelta);
		const box = page.locator("#chat-log .chat-reasoning").last();
		const summary = box.locator("summary");
		assert.equal(await summary.innerText(), "Thinking…");
		await summary.focus();
		await summary.press("Enter");
		await box.getByText("Waiting for reasoning text…").waitFor();
		await page.evaluate(() => sendDelta({ reasoning_content: "Chunk A" }));
		await box.locator("pre").getByText("Chunk A", { exact: true }).waitFor();
		await summary.click();
		await page.evaluate(() => sendDelta({ reasoning: " <chunk B>" }));
		await page.waitForFunction(() => document.querySelector(".chat-reasoning pre")?.textContent === "Chunk A <chunk B>");
		assert.equal(await box.getAttribute("open"), null);
		await summary.click();
		assert.equal(await box.locator("pre").innerText(), "Chunk A <chunk B>");
		assert.equal(await page.locator(".chat-round").count(), 0);
		await page.evaluate(() => { sendDelta({ content: "Answer." }); endReply(); });
		await page.locator(".chat-round").getByText("Answer.", { exact: true }).waitFor();
		await box.getByText("Model reasoning").waitFor();
		assert.equal(await box.locator("pre").isVisible(), true);
		await page.locator("#chat-stop").waitFor({ state: "hidden" });
		if (file === "app_build_codingagent") continue;
		await page.reload();
		const saved = page.locator("#chat-log .chat-reasoning");
		await saved.locator("summary").click();
		assert.equal(await saved.locator("pre").innerText(), "Chunk A <chunk B>");
		assert.equal(await page.locator(".chat-round").innerText(), "Answer.");
	}
});

test("the browser decoder worker separates thinking across split delimiters and prefills", { skip: !chromium }, async t => {
	const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
		args: ["--disable-gpu", "--single-process", "--no-zygote"] });
	t.after(() => browser.close());
	const page = await browser.newPage();
	await page.goto(pathToFileURL(path.resolve(__dirname, "../docs/configuration_chat_models.html")).href);
	// Replace only model assets and decoded output. Run the actual Blob worker, parser,
	// worker transport and LLM client without downloading model weights.
	const results = await page.evaluate(async () => {
		const module = new Blob([`
			export const env = { backends: { onnx: { wasm: {} } } };
			export class Tensor {}
			export class InterruptableStoppingCriteria { interrupt() {} }
			export class TextStreamer { constructor(tokenizer, options) { Object.assign(this, options); } }
			export const AutoTokenizer = { from_pretrained: () => ({
				apply_chat_template: () => ({ input_ids: { dims: [1, 1], data: [1n] } })
			}) };
			export const AutoModelForCausalLM = { from_pretrained: id => ({
				config: {},
				generate({ streamer }) {
					const chunks = id.includes("qwen3.5") ? [] : ["<thi", "nk>"];
					for (const text of [...chunks, "Chunk A", " and B</th", "ink>Answer."]) streamer.callback_function(text);
				}
			}) };
		`], { type: "text/javascript" });
		transformerModelAssets.missing = async () => [];
		transformerModelAssets.read = async (_, files) => files.map(() => new Blob([]));
		transformerModelAssets.loadModules = async () => ({ transformers: module, factory: module });
		const results = [];
		for (const model of ["lfm2.5-350m-wasm", "qwen3.5-0.8b-wasm"]) {
			const events = [];
			const result = await llmClient.create().streamChat({ provider: "browser", device: "wasm", model,
				messages: [{ role: "user", content: "Test" }], thinking: true, cacheConversation: false,
				onReasoning: chunk => events.push(["thinking", chunk]), onToken: chunk => events.push(["answer", chunk]) });
			results.push({ events, reasoning: result.message.reasoningText, answer: result.message.content });
			llmLocal.close();
		}
		return results;
	});
	for (const result of results) {
		assert.deepEqual(result.events, [["thinking", "Chunk A"], ["thinking", " and B"], ["answer", "Answer."]]);
		assert.equal(result.reasoning, "Chunk A and B");
		assert.equal(result.answer, "Answer.");
	}
});
