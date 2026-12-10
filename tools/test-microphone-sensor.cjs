"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const { test } = require("node:test");
const { pathToFileURL } = require("node:url");
let chromium;
try { ({ chromium } = require("playwright")); } catch (error) { if (error.code !== "MODULE_NOT_FOUND") throw error; }

test("microphone captures across pauses, transcribes in order, and drains completed deliveries", { skip: !chromium, timeout: 45000 }, async t => {
	const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
		args: ["--disable-gpu", "--single-process", "--no-zygote", "--autoplay-policy=no-user-gesture-required"] });
	t.after(() => browser.close());
	const context = await browser.newContext();
	const page = await context.newPage();
	const errors = [];
	page.on("pageerror", error => errors.push(error.message));
	await page.addInitScript(() => {
		// Supply a controllable audio stream. The production worklet, PCM encoder,
		// threshold detector, API client and workspace queue all run normally.
		navigator.mediaDevices.getUserMedia = async () => {
			const source = new AudioContext();
			const destination = source.createMediaStreamDestination();
			const tone = source.createOscillator(), gain = source.createGain();
			gain.gain.value = 0;
			tone.connect(gain).connect(destination);
			tone.start();
			await source.resume();
			window.microphoneTest = { source, gain, track: destination.stream.getAudioTracks()[0] };
			return destination.stream;
		};
	});
	await page.goto(pathToFileURL(path.resolve(__dirname, "../docs/robot_configuration_sensors.html")).href);
	const field = name => page.locator("#sensor-" + name);
	const state = text => field("activity").getByText(text, { exact: true }).waitFor();
	const start = () => field("toggle").click();
	const signal = level => page.evaluate(level => { microphoneTest.gain.gain.value = level; }, level);
	const phrase = async () => {
		await signal(0.35);
		await state("Recording");
		await signal(0);
		await state("Listening");
	};
	await field("controls").locator("button:enabled").waitFor();
	for (const width of [1200, 360]) {
		await page.setViewportSize({ width, height: 900 });
		const boxes = await Promise.all(["threshold", "pause", "toggle"].map(name => field(name).boundingBox()));
		const [first] = boxes;
		for (const box of boxes.slice(1)) {
			assert.ok(box.x + box.width <= width);
			if (width === 1200) assert.deepEqual([box.y, box.height], [first.y, first.height]);
			else assert.deepEqual([box.x, box.width], [first.x, first.width]);
		}
	}
	await start();
	await field("error").filter({ hasText: "Configure speech to text" }).waitFor();
	const endpoint = "https://sensor.example/v1/audio/transcriptions";
	await page.evaluate(endpoint => pageSettings.save("speech", {
		provider: "api", apiEndpoint: endpoint, apiModel: "sensor-test" }), endpoint);
	const requests = [];
	await page.route(endpoint, route => { requests.push(route); });
	async function reply(index, text) {
		assert.ok(requests[index], "expected queued API request");
		const route = requests[index];
		assert.ok(route.request().postDataBuffer().includes(Buffer.from("WAVE")));
		await route.fulfill({ json: { text }, headers: { "Access-Control-Allow-Origin": "*" } });
	}
	const waitRequest = async index => {
		const deadline = Date.now() + 5000;
		while (!requests[index] && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 20));
		assert.ok(requests[index], "expected a transcription request");
	};

	await field("pause").fill("250");
	await start();
	await state("Listening");
	await signal(0.001);
	await page.waitForTimeout(500);
	await state("Listening");
	assert.equal(requests.length, 0);
	// A separate consumer gets the delivery event only after the reading is durable.
	const observer = await context.newPage();
	await observer.goto(pathToFileURL(path.resolve(__dirname, "../docs/robot_build_automation.html")).href);
	await observer.evaluate(async () => {
		const vfs = await vfsReady, automation = new AutomationStorage(vfs);
		const library = await AgentDefinitions.open(new WorkspaceConfigStore(vfs));
		await library.create("Automation/Listener", { useCase: "", systemPrompt: "", mission: "", knowledge: "", sensors: ["microphone"] });
		await automation.setAwake(await automation.create("Automation/Listener"), true);
	});
	await observer.goto(page.url());
	await observer.evaluate(async () => {
		const queue = new SensorDeliveryQueue(await window.vfsReady, "microphone");
		window.firstDelivery = new Promise(resolve => queue.addEventListener("deliver", ({ detail }) => {
			resolve(detail.text);
		}, { once: true }));
	});
	await phrase();
	await waitRequest(0);
	await phrase();
	assert.equal(requests.length, 1, "only one transcription runs at a time");
	await reply(0, " First reading. ");
	await waitRequest(1);
	await reply(1, "Second reading.");
	await field("delivery").filter({ hasText: "2 in review" }).waitFor();
	assert.deepEqual(await field("transcripts").locator(".sensor-reading").allTextContents(), ["Second reading.", "First reading."]);
	for (const width of [1200, 360]) {
		await page.setViewportSize({ width, height: 900 });
		const item = field("transcripts").locator("li").first();
		const text = await item.locator("div").boundingBox(), button = await item.locator("button").boundingBox();
		assert.ok(button.x + button.width <= width);
		if (width === 1200) assert.equal(button.y, text.y);
		else assert.deepEqual([text.x, text.width], [button.x, button.width]);
	}
	const newest = observer.locator("#sensor-transcripts li").filter({ hasText: "Second reading." });
	await newest.waitFor();
	await observer.evaluate(async () => {
		const vfs = await vfsReady, automation = new AutomationStorage(vfs), queue = new SensorDeliveryQueue(vfs, "microphone");
		await automation.collect(queue, new AbortController().signal);
		if ((await queue.readings()).length || (await queue.retained()).some(row => row.agentReceipts.length)) throw new Error("Delivered during review");
	});
	await newest.getByRole("button", { name: "Delete transcript" }).click();
	await field("delivery").filter({ hasText: "1 in review" }).waitFor();
	assert.equal(await observer.evaluate(() => window.firstDelivery), "First reading.");
	await field("delivery").filter({ hasText: "Queue empty" }).waitFor();
	const delivered = await observer.evaluate(async () => {
		const store = new AutomationStorage(await vfsReady);
		const [agent] = await store.instances(), logs = await store.logs(agent);
		return JSON.parse(await store.vfs.getasync(store.logPath(agent, logs[0])));
	});
	assert.ok(delivered.some(message => message.role === "tool" && JSON.parse(message.content).text === "First reading."));
	await observer.close();

	await phrase();
	await waitRequest(2);
	await reply(2, "   ");
	await page.waitForFunction(() => !document.getElementById("sensor-pending").textContent);
	await field("delivery").filter({ hasText: "Queue empty" }).waitFor();
	await phrase();
	await waitRequest(3);
	await field("toggle").click();
	await state("Off");
	assert.equal(await page.evaluate(() => microphoneTest.track.readyState), "ended");
	await page.reload();
	await field("delivery").filter({ hasText: "Queue empty" }).waitFor();
	assert.equal(await field("pause").inputValue(), "250");
	await field("next").waitFor({ state: "hidden" });
	await field("delivery").filter({ hasText: "Queue empty" }).waitFor();
	// Turning off while browser permission is pending also releases a late stream.
	await page.evaluate(() => {
		const acquire = navigator.mediaDevices.getUserMedia;
		navigator.mediaDevices.getUserMedia = () => new Promise(resolve => {
			window.finishPermission = async () => resolve(await acquire());
		});
	});
	await start();
	await state("Waiting for microphone access");
	await field("toggle").click();
	await page.evaluate(() => window.finishPermission());
	await page.waitForFunction(() => microphoneTest.track.readyState === "ended");
	await state("Off");
	assert.deepEqual(errors, []);
});

test("robot microphone stacks expire old speech and drain separately for each subscriber", { skip: !chromium }, async t => {
	const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
		args: ["--disable-gpu", "--single-process", "--no-zygote"] });
	t.after(() => browser.close());
	const page = await browser.newPage();
	const url = pathToFileURL(path.resolve(__dirname, "../docs/robot.html")).href;
	await page.clock.install();
	await page.goto(url);
	await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 1000)));
	const logCopies = await page.evaluate(async () => {
		const vfs = await vfsReady, store = new AutomationStorage(vfs);
		const definition = { useCase: "", systemPrompt: "", mission: "", knowledge: "", sensors: ["microphone"] };
		const first = await store.createInstance("Automation/Listener", definition, "First");
		await store.createInstance("Automation/Listener", definition, "Second");
		const queue = new SensorDeliveryQueue(vfs, "microphone");
		const stale = Array.from({ length: 24 }, () => ({
			id: crypto.randomUUID(), sensor: "microphone", text: "Old speech", agentReceipts: [],
			capturedAt: new Date(Date.now() - 300000).toISOString(), expiresAt: Date.now() + 3300000
		}));
		await vfs.update(queue.path, () => JSON.stringify(stale));
		await queue.deliver("Recent speech", new Date().toISOString());
		await vfs.update(queue.path, source => {
			const rows = JSON.parse(source);
			rows.at(-1).reviewUntil = Date.now() - 1;
			return JSON.stringify(rows);
		});
		await queue.releaseReviewed();
		await store.setAwake(first, true);
		await store.collect(queue, new AbortController().signal);
		// The first robot now owns a pending turn, so only the second can take the next transcript.
		await queue.deliver("Speech while busy", new Date().toISOString());
		await vfs.update(queue.path, source => {
			const rows = JSON.parse(source);
			rows.at(-1).reviewUntil = Date.now() - 1;
			return JSON.stringify(rows);
		});
		await queue.releaseReviewed();
		await store.setAwake(first, false);
		const [recent] = await queue.retained();
		const log = JSON.parse(await vfs.getasync(store.logPath(first, recent.agentReceipts[0].log)));
		queue.channel?.close();
		store.channel?.close();
		return log.filter(message => message.role === "tool").map(message => JSON.parse(message.content).text);
	});
	assert.deepEqual(logCopies, ["Recent speech"]);
	await page.goto(url + "?name=First");
	await page.getByRole("button", { name: "Microphone data stack, 0 readings" }).waitFor();
	await page.goto(url + "?name=Second");
	await page.getByRole("button", { name: "Microphone data stack, 2 readings" }).click();
	await page.getByText("Recent speech", { exact: true }).waitFor();
	await page.getByText("Speech while busy", { exact: true }).waitFor();
	await page.clock.fastForward(70001);
	await page.getByText("No pending transcripts", { exact: true }).waitFor();
	assert.deepEqual(await page.evaluate(async () => JSON.parse(await (await vfsReady).getasync("/Sensors/microphone.json"))), []);

	const remaining = await page.evaluate(async () => {
		const vfs = await vfsReady, queue = new SensorDeliveryQueue(vfs, "microphone");
		await pageSettings.save("sensorRetention", { microphone: 600 });
		const now = Date.now();
		await vfs.update(queue.path, () => JSON.stringify([{ id: crypto.randomUUID(), sensor: "microphone",
			capturedAt: new Date(now - 300000).toISOString(), text: "Custom retention", expiresAt: now + 300000 }]));
		await queue.deliver("New custom retention", new Date(now).toISOString());
		const rows = await queue.retained();
		queue.channel?.close();
		return rows.map(row => row.expiresAt - (row.reviewUntil ?? now));
	});
	assert.deepEqual(remaining, [300000, 600000]);
});

test("one transcription setting controls Chat, Code Studio and shared robot microphones", { skip: !chromium }, async t => {
	const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
		args: ["--disable-gpu", "--single-process", "--no-zygote", "--autoplay-policy=no-user-gesture-required"] });
	t.after(() => browser.close());
	const context = await browser.newContext();
	await context.addInitScript(() => {
		window.recognizers = [];
		window.SpeechRecognition = class {
			constructor() { recognizers.push(this); this.starts = 0; }
			start(track) { this.starts++; this.track = track; this.onstart?.(); }
			stop() {
				this.onresult({ resultIndex: 0, results: [{ isFinal: true, 0: { transcript: "Guten Morgen." } }] });
				this.onend();
			}
			abort() { this.aborted = true; this.onend(); }
		};
		navigator.mediaDevices.getUserMedia = () => { throw new Error("Unexpected second microphone"); };
	});
	const url = file => pathToFileURL(path.resolve(__dirname, "../docs", file)).href;
	const settings = await context.newPage();
	await settings.goto(url("configuration_voice_models.html"));
	const system = settings.getByRole("radio", { name: "System speech recognition (in the browser)" });
	assert.ok(await system.isVisible());
	await settings.evaluate(async () => pageSettings.save("speech", { provider: "off", robotMicrophoneMethod: "system", robotMicrophoneLanguage: "de" }));
	await settings.reload();
	await settings.locator("#speech-provider-options:enabled").waitFor();
	assert.ok(await system.isChecked());
	assert.equal(await settings.locator("#speech-system-language").inputValue(), "de");
	await system.check();
	const methods = settings.locator("#speech-provider-options input[type=radio]");
	assert.deepEqual(await methods.evaluateAll(inputs => inputs.map(input => input.value)), ["off", "system", "browser", "api"]);
	await settings.locator("#speech-system-language").selectOption("de");
	for (const width of [1280, 360]) {
		await settings.setViewportSize({ width, height: 900 });
		const box = await settings.locator("#speech-system-language").boundingBox();
		assert.ok(box.x >= 0 && box.x + box.width <= width);
	}
	await settings.locator("#speech-download").click();
	await settings.locator("#speech-status").getByText(/recognition saved/).waitFor();
	const saved = await settings.evaluate(() => pageSettings.read("speech"));
	assert.equal(saved.provider, "system");
	assert.ok(!Object.hasOwn(saved, "robotMicrophoneMethod"));
	await settings.reload();
	await settings.locator("#speech-provider-options:enabled").waitFor();
	assert.ok(await system.isChecked());
	assert.equal(await settings.locator("#speech-system-language").inputValue(), "de");
	assert.deepEqual(await settings.evaluate(async () => stt.activeSettings(await vfsReady)), { provider: "system", language: "de" });
	await settings.locator("#speech-test-run").click();
	await settings.waitForFunction(() => recognizers[0]?.starts);
	await settings.evaluate(() => recognizers[0].stop());
	await settings.locator("#speech-test-status").getByText("Transcript: Guten Morgen.").waitFor();

	await settings.evaluate(async () => (await vfsReady).update("/dictation-test.txt", () => ""));
	const chat = await context.newPage(), studio = await context.newPage();
	for (const [page, file, prefix] of [[chat, "chat.html", "chat"], [studio, "app_build_codestudio.html", "studio"]]) {
		await page.goto(url(file) + (prefix === "studio" ? "?file=/dictation-test.txt" : ""));
		await page.locator("#" + prefix + "-record").click();
		await page.locator("#" + prefix + "-stop-recording").click();
		assert.equal(await page.evaluate(() => recognizers[0].lang), "de");
		if (prefix === "chat") assert.equal(await page.inputValue("#chat-input"), "Guten Morgen.");
		else await page.getByText("Transcript inserted at the cursor.").waitFor();
	}
	// Files use a supplied audio track without opening a second microphone.
	const fileText = await chat.evaluate(async () => {
		const samples = new Int16Array(1600);
		const wav = stt.microphoneWave([samples], samples.byteLength, 16000);
		const vfs = await vfsReady;
		return stt.transcribe(vfs, await stt.activeSettings(vfs), wav);
	});
	assert.equal(fileText, "Guten Morgen.");
	assert.equal(await chat.evaluate(() => recognizers.at(-1).track.readyState), "ended");
	const robot = await context.newPage(), follower = await context.newPage();
	await robot.goto(url("robot.html"));
	await robot.evaluate(async () => {
		const store = new AutomationStorage(await vfsReady);
		await store.createInstance("Automation/Listener", { useCase: "", mission: "", systemPrompt: "", knowledge: "",
			sensors: ["microphone"], tools: [] }, "Listener");
		store.channel?.close();
	});
	await robot.goto(url("robot.html") + "?name=Listener");
	await robot.getByRole("button", { name: "Activate Robot" }).click();
	await robot.waitForFunction(() => window.recognizers[0]?.starts === 1);
	assert.equal(await robot.evaluate(() => recognizers[0].lang), "de");
	await follower.goto(url("robot_configuration_sensors.html"));
	await follower.getByRole("button", { name: "Join microphone" }).click();
	await robot.evaluate(() => {
		const recognizer = recognizers[0];
		recognizer.onspeechstart();
		const final = { isFinal: true, 0: { transcript: "Guten Morgen." } };
		recognizer.onresult({ resultIndex: 0, results: [{ isFinal: false, 0: { transcript: "Guten" } }, final] });
		recognizer.onresult({ resultIndex: 2, results: [null, final] });
	});
	await follower.locator("#sensor-transcripts .sensor-reading").getByText("Guten Morgen.", { exact: true }).waitFor();
	assert.equal(await follower.locator("#sensor-transcripts .sensor-reading").count(), 1);
	assert.equal(await follower.evaluate(() => recognizers.length), 0);
	await robot.evaluate(() => recognizers[0].onend());
	await robot.waitForFunction(() => recognizers[0].starts === 2);
	await follower.getByRole("button", { name: "Leave microphone" }).click();
	await robot.getByRole("button", { name: "Terminate Robot" }).click();
	await robot.waitForFunction(() => recognizers[0].aborted);
	await robot.getByRole("button", { name: "Activate Robot" }).click();
	await robot.waitForFunction(() => recognizers.length === 2);
	await robot.evaluate(() => recognizers[1].onerror({ error: "not-allowed" }));
	await robot.getByText(/Allow microphone and speech recognition access/).waitFor();
	assert.equal(await robot.evaluate(() => recognizers[1].aborted), true);
	await robot.getByRole("button", { name: "Turn on microphone", exact: true }).click();
	await robot.waitForFunction(() => recognizers.length === 3);
	await settings.addInitScript(() => {
		window.SpeechRecognition = window.webkitSpeechRecognition = undefined;
	});
	await settings.reload();
	await settings.locator("#speech-system-support").waitFor();
	assert.equal(await system.isDisabled(), true);
	await settings.locator("#speech-provider-options").getByLabel("Off", { exact: true }).check();
	await settings.locator("#speech-download").click();
	await settings.locator("#speech-status").getByText(/is off/).waitFor();
	assert.equal(await settings.evaluate(async () => Boolean(await stt.activeSettings(await vfsReady))), false);
	await robot.waitForFunction(() => recognizers[2].aborted);
	await chat.locator("#chat-record").waitFor({ state: "hidden" });
	await studio.locator("#studio-record").waitFor({ state: "hidden" });
});
