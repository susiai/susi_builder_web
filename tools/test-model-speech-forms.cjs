"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const { test } = require("node:test");
const { pathToFileURL } = require("node:url");
let chromium;
try { ({ chromium } = require("playwright")); } catch (error) { if (error.code !== "MODULE_NOT_FOUND") throw error; }

test("first-run Chat, Companion and voice settings stay idle until a request, with cancellable model progress", { skip: !chromium }, async t => {
	const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
		args: ["--disable-gpu", "--autoplay-policy=no-user-gesture-required"] });
	t.after(() => browser.close());
	const page = await browser.newPage();
	page.setDefaultTimeout(10000);
	const url = file => pathToFileURL(path.resolve(__dirname, "../docs", file)).href;
	const requests = [];
	page.on("request", request => {
		if (/huggingface\.co|cdn\.jsdelivr\.net|transformers-.*browser\.js/.test(request.url())) requests.push(request.url());
	});
	await page.addInitScript(() => {
		Object.defineProperty(window, "speechSynthesis", { value: undefined });
		const original = window.fetch;
		window.fetch = (url, options) => {
			if (!/huggingface\.co|cdn\.jsdelivr\.net/.test(url)) return original(url, options);
			window.downloadSignal = options.signal;
			return new Promise((resolve, reject) => {
				options.signal.addEventListener("abort", () => reject(options.signal.reason), { once: true });
			});
		};
	});
	await page.goto(url("chat.html"));
	await page.locator("#chat-input:enabled").waitFor();
	assert.deepEqual(await page.evaluate(async () => {
		const vfs = await vfsReady, input = await stt.activeSettings(vfs), output = await tts.activeSettings(vfs);
		return [input.model.id, input.device, input.language, output.provider, output.device, output.voice];
	}), ["whisper-tiny", "wasm", "auto", "browser", "wasm", "default"]);
	assert.equal(await page.evaluate(() => Boolean(window.downloadSignal)), false);
	await page.goto(url("create_robot.html") + "?archetype=companion");
	await page.locator("#robot-preview-geometry").filter({ hasText: "edges" }).waitFor();
	assert.equal(await page.evaluate(() => Boolean(window.downloadSignal)), false);
	await page.locator('input[name="name"]').fill("FirstRobot");
	await page.locator("#create-robot-submit").click();
	await page.waitForURL(/robot\.html\?name=FirstRobot$/);
	await page.locator("#robot-power:enabled").click();
	await page.locator("#robot-message-input:enabled").fill("Hello");
	assert.equal(await page.evaluate(() => Boolean(window.downloadSignal)), false);
	await page.locator("#robot-message-send").click();
	await page.locator("#robot-run-state").filter({ hasText: /Downloading .*%/ }).waitFor();
	await page.locator("#robot-power").click();
	await page.waitForFunction(() => window.downloadSignal?.aborted);
	await page.goto(url("configuration_voice_models.html"));
	await page.locator("#speech-test-run:enabled").waitFor();
	await page.locator("#speech-output-test-run:enabled").waitFor();
	assert.equal(await page.locator("#speech-model").inputValue(), "whisper-tiny");
	assert.equal(await page.locator("#speech-device").inputValue(), "wasm");
	assert.deepEqual(requests, []);
	assert.equal(await page.evaluate(() => Boolean(window.downloadSignal)), false);
	for (const [prefix, model] of [["speech", "Whisper Tiny"], ["speech-output", "Chatterbox"]]) {
		const field = name => page.locator("#" + prefix + "-test-" + name);
		await field("run").click();
		await field("status").filter({ hasText: "Downloading " + model }).waitFor();
		assert.equal(await page.evaluate(() => window.downloadSignal.aborted), false);
		await field("stop").click();
		await field("status").filter({ hasText: "Test stopped" }).waitFor();
		assert.equal(await page.evaluate(() => window.downloadSignal.aborted), true);
	}
	assert.deepEqual(await page.evaluate(async () => [await pageSettings.read("speech"), await pageSettings.read("speechOutput")]), [{}, {}]);
});

test("speech tests submit the displayed model and credentials without changing saved settings", { skip: !chromium }, async t => {
	const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
		args: ["--disable-gpu", "--disable-breakpad", "--single-process", "--no-zygote", "--autoplay-policy=no-user-gesture-required"] });
	t.after(() => browser.close());
	const page = await browser.newPage();
	const calls = [];
	const endpoint = "https://brain.example/v1";
	await page.route("https://brain.example/api/v1/compute/*/models", route => route.fulfill({ status: 404 }));
	await page.route(endpoint + "/**", async route => {
		const request = route.request();
		if (request.url().endsWith("/models")) return route.fulfill({ json: { data: [{ id: "small" }, { id: "smart" }] } });
		calls.push({ url: request.url(), auth: await request.headerValue("authorization"), body: request.postDataBuffer() });
		const json = request.url().endsWith("/client_secrets") ? { value: "temporary-token" } : { text: "My fellow Americans." };
		await route.fulfill({ json, headers: { "Access-Control-Allow-Origin": "*" } });
	});
	let narration;
	function readAloud(socket) {
		socket.onMessage(message => {
			narration = JSON.parse(message).response.input[0].content[0].text;
			socket.send(JSON.stringify({ type: "response.output_audio.delta", delta: "AAAAAA==" }));
			socket.send(JSON.stringify({ type: "response.done", response: { status: "completed" } }));
		});
		socket.send(JSON.stringify({ type: "session.created" }));
	}
	await page.routeWebSocket("wss://brain.example/v1/realtime?model=smart", readAloud);
	await page.routeWebSocket("ws://127.0.0.1:8042/v1/realtime?model=small", readAloud);
	await page.goto(pathToFileURL(path.resolve(__dirname, "../docs/configuration_voice_models.html")).href);
	for (const [prefix, apiPath] of [["speech", "/audio/transcriptions"], ["speech-output", "/realtime"]]) {
		const field = name => page.locator("#" + prefix + "-" + name);
		await field("form").getByLabel("Via API").check();
		await field("api-endpoint").fill(endpoint + apiPath);
		assert.ok(await field("api-model").isDisabled());
		await field("api-key").fill("saved-key");
		await field("api-load").click();
		await field("api-model").selectOption("small");
		await field("form").getByRole("button", { name: "Save API settings" }).click();
		await field("status").filter({ hasText: "settings saved" }).waitFor();


		await field("api-key").fill(prefix === "speech" ? "" : "trial-key");
		assert.ok(await field("test-run").isDisabled());
		await field("api-load").click();
		await field("api-model").selectOption("smart");
		if (prefix === "speech-output") await field("test-input").fill("Read this sentence.");
		await field("test-run").click();
		await field("test-status").filter({ hasText: prefix === "speech" ? "My fellow Americans." : "test finished" }).waitFor();
	}
	assert.equal(calls.length, 2);
	assert.equal(calls[0].auth, null);
	assert.match(calls[0].body.toString("latin1"), /name="model"\r\n\r\nsmart/);
	assert.match(calls[0].body.toString("latin1"), /name="response_format"\r\n\r\njson\r\n/);
	assert.ok(calls[0].body.includes(Buffer.from("WAVE")));
	assert.equal(calls[1].auth, "Bearer trial-key");
	assert.equal(JSON.parse(calls[1].body).session.model, "smart");
	assert.equal(narration, "Read this sentence.");

	await page.reload();
	for (const prefix of ["speech", "speech-output"]) {
		await page.locator("#" + prefix + "-provider-options:enabled").waitFor();
		assert.equal(await page.locator("#" + prefix + "-api-key").inputValue(), "saved-key");
		await page.locator("#" + prefix + "-api-load").click();
		await page.locator("#" + prefix + "-api-model:enabled").waitFor();
		assert.equal(await page.locator("#" + prefix + "-api-model").inputValue(), "small");
	}

	const form = page.locator("#speech-form");
	await page.route("http://127.0.0.1:8042/api/v1/compute/*/models", route => route.fulfill({ json: { data: [{ id: "small", voices: { "0": "First speaker", "1": "Second speaker" }, default_voice: "1" }, { id: "pocket", voices: { alba: "Alba" } }] } }));
	const brainUrl = "http://127.0.0.1:8042/v1/audio/transcriptions";
	await form.getByRole("button", { name: "Use OpenAI" }).click();
	assert.equal(await form.getByLabel("Endpoint URL").inputValue(), "https://api.openai.com/v1/audio/transcriptions");
	assert.ok(await form.getByLabel("Model ID").isDisabled());
	await form.getByLabel("API key", { exact: true }).fill("openai-trial-key");
	await form.getByRole("button", { name: "Use SUSI Brain" }).click();
	assert.equal(await form.getByLabel("Endpoint URL").inputValue(), brainUrl);
	await form.getByRole("button", { name: "Load models" }).click();
	await form.getByLabel("Model ID").selectOption("small");
	assert.equal(await form.getByLabel("API key", { exact: true }).inputValue(), "");
	await page.route(brainUrl, route => route.fulfill({ json: { text: "Local transcript." }, headers: { "Access-Control-Allow-Origin": "*" } }));
	const request = page.waitForRequest(brainUrl);
	await page.locator("#speech-test-run").click();
	const transcription = await request;
	assert.equal(await transcription.headerValue("authorization"), null);
	assert.match(transcription.postDataBuffer().toString("latin1"), /name="model"\r\n\r\nsmall/);
	await page.locator("#speech-test-status").filter({ hasText: "Local transcript." }).waitFor();
	await form.getByRole("button", { name: "Save API settings" }).click();
	await page.locator("#speech-status").filter({ hasText: "settings saved" }).waitFor();

	const output = page.locator("#speech-output-form");
	const realtimeUrl = "http://127.0.0.1:8042/v1/realtime";
	await output.getByRole("button", { name: "Use OpenAI" }).click();
	assert.equal(await output.getByLabel("Realtime endpoint URL").inputValue(), "https://api.openai.com/v1/realtime");
	await output.getByLabel("API key", { exact: true }).fill("openai-trial-key");
	const apiVoice = output.getByRole("group", { name: "Realtime API" }).getByLabel("Voice", { exact: true });
	assert.ok(await apiVoice.isDisabled());
	await output.getByRole("button", { name: "Use SUSI Brain" }).click();
	assert.equal(await output.getByLabel("Realtime endpoint URL").inputValue(), realtimeUrl);
	await output.getByRole("button", { name: "Load models" }).click();
	await output.getByLabel("Model ID").selectOption("pocket");
	assert.equal(await apiVoice.inputValue(), "alba");
	await output.getByLabel("Model ID").selectOption("small");
	assert.equal(await output.getByLabel("API key", { exact: true }).inputValue(), "");
	const secretUrl = realtimeUrl + "/client_secrets";
	await page.route(secretUrl, route => route.fulfill({ json: { value: "temporary-token" }, headers: { "Access-Control-Allow-Origin": "*" } }));
	const sessionRequest = page.waitForRequest(secretUrl);
	await page.locator("#speech-output-test-run").click();
	const secret = await sessionRequest;
	assert.equal(await secret.headerValue("authorization"), null);
	assert.equal(secret.postDataJSON().session.model, "small");
	assert.equal(secret.postDataJSON().session.audio.output.voice, "1");
	await page.locator("#speech-output-test-status").filter({ hasText: "test finished" }).waitFor();
	await output.getByRole("button", { name: "Save API settings" }).click();
	await page.locator("#speech-output-status").filter({ hasText: "settings saved" }).waitFor();
	await page.reload();
	await page.locator("#speech-provider-options:enabled").waitFor();
	assert.equal(await form.getByLabel("Endpoint URL").inputValue(), brainUrl);
	await form.getByRole("button", { name: "Load models" }).click();
	await form.locator("select[id$='-api-model']:enabled").waitFor();
	assert.equal(await form.getByLabel("Model ID").inputValue(), "small");
	await page.locator("#speech-output-provider-options:enabled").waitFor();
	assert.equal(await output.getByLabel("Realtime endpoint URL").inputValue(), realtimeUrl);
	await output.getByRole("button", { name: "Load models" }).click();
	await output.locator("select[id$='-api-model']:enabled").waitFor();
	assert.equal(await output.getByLabel("Model ID").inputValue(), "small");
});

test("Voice Models and robot speech share the selected German system voice and respect Off on replay", { skip: !chromium }, async t => {
	const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
		args: ["--disable-gpu", "--single-process", "--no-zygote"] });
	t.after(() => browser.close());
	const context = await browser.newContext();
	await context.addInitScript(() => {
		const engine = new EventTarget();
		const voices = [
			{ name: "English", lang: "en-US", voiceURI: "english" },
			{ name: "German A", lang: "de-DE", voiceURI: "german-a" },
			{ name: "German B", lang: "de-AT", voiceURI: "german-b" }
		];
		window.spoken = [];
		let available = location.pathname.endsWith("/configuration_voice_models.html");
		engine.getVoices = () => {
			if (available) return voices;
			setTimeout(() => { available = true; engine.dispatchEvent(new Event("voiceschanged")); }, 25);
			return [];
		};
		engine.speak = speech => {
			spoken.push([speech.text, speech.lang, speech.voice?.voiceURI]);
			queueMicrotask(() => speech.onend?.());
		};
		engine.cancel = () => {};
		Object.defineProperty(window, "speechSynthesis", { value: engine });
		Object.defineProperty(window, "SpeechSynthesisUtterance", { value: class { constructor(text) { this.text = text; } } });
	});
	const url = file => pathToFileURL(path.resolve(__dirname, "../docs", file)).href;
	const settings = await context.newPage(), emitter = await context.newPage();
	await settings.goto(url("configuration_voice_models.html"));
	const field = name => settings.locator("#speech-output-" + name);
	await field("provider-options").getByLabel("System voices (in the browser)").check();
	await field("system-language").selectOption("de");
	await field("system-voice").selectOption("german-b");
	for (const width of [1280, 360]) {
		await settings.setViewportSize({ width, height: 900 });
		const [language, voice] = await Promise.all(["system-language", "system-voice"].map(name =>
			field(name).evaluate(select => select.getBoundingClientRect().toJSON())));
		if (width === 1280) assert.equal(language.bottom, voice.bottom);
		else assert.deepEqual([language.left, language.right], [voice.left, voice.right]);
	}
	await field("test-run").click();
	await field("test-status").getByText("Speech output test finished.").waitFor();
	assert.deepEqual(await settings.evaluate(() => spoken), [["Hallo! Dies ist ein Sprachtest.", "de-AT", "german-b"]]);
	await field("enable").click();
	await field("status").getByText("System voice saved for Chat and robots.").waitFor();
	await settings.reload();
	await field("provider-options").locator("input[value=system]:checked").waitFor();
	assert.equal(await field("system-voice").inputValue(), "german-b");

	await emitter.goto(url("robot_configuration_emitter.html"));
	await emitter.getByText("Test emitter output", { exact: true }).click();
	await emitter.locator("#emitter-test-text").fill("Guten Morgen.");
	await emitter.locator("#emitter-test-send").click();
	await emitter.locator("[data-emitter-status]").getByText("Audio finished.").waitFor();
	assert.deepEqual(await emitter.evaluate(() => spoken), [["Guten Morgen.", "de-AT", "german-b"]]);

	await field("provider-options").getByLabel("Off", { exact: true }).check();
	await field("enable").click();
	await field("status").getByText("Speech output is off.").waitFor();
	// Historical entries may still carry the removed emitter-only override.
	await emitter.evaluate(async () => {
		const store = new RobotEmitterStore(await vfsReady);
		await store.vfs.update(emitterActivityPath, source => JSON.stringify(JSON.parse(source).map(entry => ({ ...entry, voice: "browser" }))));
		store.changed();
		store.channel?.close();
	});
	await emitter.getByRole("button", { name: "Play", exact: true }).click();
	await emitter.locator("[data-emitter-status]").getByText(/Voice Models/).waitFor();
	assert.equal(await emitter.evaluate(() => spoken.length), 1);
});

test("voice model discovery uses the service catalog and only returns advertised IDs", async () => {
	const vm = require("node:vm");
	const requests = [];
	let response = { data: [{ id: "piper/de", voices: { "0": "Speaker A" }, default_voice: "0" },
		{ id: "pocket", voices: { alba: "Alba" }, default_voice: "alba" }, {}, { id: "" }] };
	const context = vm.createContext({ URL, navigator: { gpu: { requestAdapter: () => new Promise(() => {}) } },
		fetch: async (url, options) => {
			requests.push([url.href, options.headers.Authorization]);
			if (url.hostname === "proxy.example" && url.pathname.includes("/compute/")) return new Response(null, { status: 404 });
			return Response.json(response);
		} });
	vm.runInContext(require("node:fs").readFileSync(path.resolve(__dirname, "../docs/js/voice-model-settings.js"), "utf8"), context);
	const list = context.fetchVoiceModelCatalog;
	for (const [service, expected] of [["realtime", "tts"], ["audio/transcriptions", "stt"]]) {
		const ids = await list("http://127.0.0.1:8042/v1/" + service, "", service);
		assert.deepEqual([...ids.keys()], ["piper/de", "pocket"]);
		assert.equal(ids.get("piper/de").voices["0"], "Speaker A");
		assert.equal(ids.get("pocket").defaultVoice, "alba");
		assert.deepEqual(requests.at(-1), ["http://127.0.0.1:8042/api/v1/compute/" + expected + "/models", undefined]);
	}
	await list("https://proxy.example/stack/v1/realtime", "token", "realtime");
	assert.deepEqual(requests.at(-1), ["https://proxy.example/stack/v1/models", "Bearer token"]);
	response = { data: [] };
	await assert.rejects(list("https://api.openai.com/v1/realtime", "key", "realtime"), /no models/);
	response = {};
	await assert.rejects(list("https://api.openai.com/v1/realtime", "key", "realtime"), /invalid model list/);
});
