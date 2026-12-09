"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const { test } = require("node:test");
const { pathToFileURL } = require("node:url");
let chromium;
try { ({ chromium } = require("playwright")); } catch (error) { if (error.code !== "MODULE_NOT_FOUND") throw error; }

test("microphone captures across pauses, transcribes in order, and keeps completed deliveries", { skip: !chromium, timeout: 45000 }, async t => {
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
	await page.goto(pathToFileURL(path.resolve(__dirname, "../docs/configuration_sensors.html")).href);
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
	await observer.goto(pathToFileURL(path.resolve(__dirname, "../docs/build_automation.html")).href);
	await observer.evaluate(async () => {
		const vfs = await vfsReady, automation = new AutomationStorage(vfs);
		const library = await AgentDefinitions.open(new WorkspaceConfigStore(vfs));
		await library.create("Automation/Listener", { useCase: "", systemPrompt: "", mission: "", knowledge: "", sensors: ["microphone"] });
		await automation.setAwake(await automation.create("Automation/Listener"), true);
	});
	await observer.goto(page.url());
	await observer.evaluate(async () => {
		const queue = new SensorDeliveryQueue(await window.vfsReady, "microphone");
		window.firstDelivery = new Promise(resolve => queue.addEventListener("deliver", async ({ detail }) => {
			const [first] = await queue.readings();
			resolve(first.id === detail.id && first.text);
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
	await field("transcripts").getByText(/Received by 1 automation agent/).waitFor();
	await observer.close();

	await phrase();
	await waitRequest(2);
	await reply(2, "   ");
	await page.waitForFunction(() => !document.getElementById("sensor-pending").textContent);
	assert.equal(await field("delivery").textContent(), "Ready to deliver · 1 microphone reading");
	await phrase();
	await waitRequest(3);
	await field("toggle").click();
	await state("Off");
	assert.equal(await page.evaluate(() => microphoneTest.track.readyState), "ended");
	await page.reload();
	await field("delivery").filter({ hasText: "1 microphone reading" }).waitFor();
	assert.equal(await field("pause").inputValue(), "250");
	await field("dismiss").click();
	await field("transcripts").getByText(/Dismissed from Chat/).waitFor();
	await field("transcripts").getByRole("button", { name: "Delete transcript" }).click();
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
