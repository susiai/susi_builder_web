"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const { test } = require("node:test");
const { pathToFileURL } = require("node:url");
let chromium;
try { ({ chromium } = require("playwright")); } catch (error) { if (error.code !== "MODULE_NOT_FOUND") throw error; }

test("robot power starts assigned sensors and releases capture after the last subscriber terminates", { skip: !chromium, timeout: 90000 }, async t => {
	const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
		args: ["--disable-gpu", "--single-process", "--no-zygote", "--autoplay-policy=no-user-gesture-required"] });
	t.after(() => browser.close());
	const context = await browser.newContext();
	const errors = [];
	context.on("page", page => page.on("pageerror", error => errors.push(error.message)));
	await context.addInitScript(() => {
		if (!navigator.mediaDevices) return;
		window.openedTracks = [];
		window.captures = { camera: 0, microphone: 0, screen: 0 };
		function video(name) {
			captures[name]++;
			const canvas = document.createElement("canvas");
			canvas.width = 160;
			canvas.height = 120;
			const ctx = canvas.getContext("2d"), stream = canvas.captureStream(0), [track] = stream.getTracks();
			window.openedTracks.push(track);
			track.getSettings = () => ({ displaySurface: "monitor" });
			const timer = setInterval(() => {
				if (track.readyState === "ended") return clearInterval(timer);
				ctx.fillStyle = name === "camera" && window.bright ? "white" : "black";
				ctx.fillRect(0, 0, canvas.width, canvas.height);
				track.requestFrame();
			}, 50);
			return stream;
		}
		navigator.mediaDevices.getDisplayMedia = async () => {
			if (!navigator.userActivation.isActive) throw new Error("Missing display-sharing gesture");
			return video("screen");
		};
		navigator.mediaDevices.getUserMedia = async options => {
			if (!options.audio) return video("camera");
			captures.microphone++;
			const audio = new AudioContext();
			const destination = audio.createMediaStreamDestination(), tone = audio.createOscillator();
			const gain = audio.createGain();
			gain.gain.value = 0;
			tone.connect(gain).connect(destination);
			tone.start();
			await audio.resume();
			const stream = destination.stream;
			window.microphoneGain = gain;
			window.openedTracks.push(...stream.getTracks());
			return stream;
		};
	});
	const endpoint = "http://localhost:11434";
	await context.route(endpoint + "/**", route => {
		const body = route.request().postDataJSON();
		return route.fulfill({ json: body?.messages ? { choices: [{ finish_reason: "stop", message: { role: "assistant", content: "Reading received." } }] } :
			{ data: [{ id: "test-model" }] } });
	});
	const url = file => pathToFileURL(path.resolve(__dirname, "../docs", file)).href;
	const first = await context.newPage(), second = await context.newPage();
	await first.goto(url("robot.html"));
	await first.evaluate(async endpoint => {
		const vfs = await vfsReady, store = new AutomationStorage(vfs);
		try {
			for (const name of ["First", "Second"]) await store.createInstance("Automation/Scout", {
				kind: "automation", useCase: "Watch", systemPrompt: "Summarize.", mission: "", knowledge: "",
				sensors: ["camera", "screen", "microphone", "terminal"], tools: [], robot: { emitters: [] }
			}, name);
			await llmClient.createConfigStore(vfs).write({ chatProvider: "api", apihost: endpoint, model: "test-model", workerEdit: { action: "add" } });
			await new WorkspaceConfigStore(vfs).update(config => {
				const worker = config.workers[config.defaultWorker];
				worker.models = worker.models.filter(item => item.model === "test-model");
				return config;
			});
			await pageSettings.save("speech", { provider: "api", apiEndpoint: "https://sensor.example/v1/audio/transcriptions", apiModel: "test" });
		} finally { store.channel?.close(); }
	}, endpoint);
	await Promise.all([first.goto(url("robot.html") + "?name=First"), second.goto(url("robot.html") + "?name=Second")]);
	const card = (page, heading) => page.locator(".robot-sensor-card").filter({ has: page.getByRole("heading", { name: heading, exact: true }) });
	const source = (page, tag) => card(page, { camera: "Camera", screen: "Screen", microphone: "Microphone", terminal: "Terminal" }[tag]);
	const button = (page, tag, action) => source(page, tag).getByRole("button", { name: action + " " + tag, exact: true });
	const leader = first, follower = second;
	const power = (page, action) => page.getByRole("button", { name: action + " Robot", exact: true });
	const sum = async tag => (await Promise.all([first, second].map(page => page.evaluate(key => captures[key], tag)))).reduce((a, b) => a + b, 0);
	for (const page of [first, second]) {
		await power(page, "Activate").waitFor();
		assert.ok(await button(page, "camera", "Turn on").isDisabled());
		assert.ok(await page.getByLabel("Send a message").isDisabled());
	}
	await power(leader, "Activate").click();
	for (const [tag, state] of [["camera", "Watching"], ["microphone", "Listening"], ["screen", "Watching"], ["terminal", "Listening"]]) {
		await source(leader, tag).getByText(state, { exact: true }).waitFor();
	}
	await power(follower, "Activate").click();
	for (const tag of ["screen", "microphone", "camera"]) {
		await source(follower, tag).locator('.sensor-switch[aria-pressed="true"][aria-label^="Leave "]').waitFor({ state: "attached" });
		assert.equal(await sum(tag), 1);
	}
	// Pausing the capture owner leaves the same camera stream running for the other robot.
	await source(leader, "camera").getByRole("button", { name: "Pause Camera input for this robot" }).click();
	await source(leader, "camera").getByText("Capturing for another tab").waitFor();
	await source(follower, "camera").getByText("Watching · shared").waitFor();
	assert.equal(await sum("camera"), 1);
	await source(leader, "camera").getByRole("button", { name: "Resume Camera input for this robot" }).click();
	await source(leader, "camera").getByText("Watching", { exact: true }).waitFor();
	assert.equal(await sum("camera"), 1);
	const animation = (page, tag, pseudo) => source(page, tag).locator(".sensor-dial").evaluate(
		(dial, pseudo) => getComputedStyle(dial, pseudo).animationName, pseudo);
	await source(follower, "microphone").getByText("Listening · shared", { exact: true }).waitFor();
	assert.equal(await animation(leader, "microphone", "::after"), "microphone-wave");
	assert.equal(await animation(follower, "camera", "::before"), "sensor-orbit");
	await context.route("https://sensor.example/v1/audio/transcriptions", route => route.fulfill({ json: { text: "" } }));
	await leader.evaluate(() => { microphoneGain.gain.value = .35; });
	await source(leader, "microphone").getByText("Recording", { exact: true }).waitFor();
	await source(follower, "microphone").getByText("Recording · shared", { exact: true }).waitFor();
	assert.equal(await source(follower, "microphone").locator(".sensor-dial").evaluate(dial => getComputedStyle(dial, "::after").animationDuration), "1s");
	await follower.emulateMedia({ reducedMotion: "reduce" });
	assert.equal(await animation(follower, "microphone", "::after"), "none");
	assert.equal(await animation(follower, "camera", "::before"), "none");
	await follower.emulateMedia({ reducedMotion: "no-preference" });
	await leader.evaluate(() => { microphoneGain.gain.value = 0; });
	await source(follower, "microphone").getByText("Listening · shared", { exact: true }).waitFor();
	await leader.evaluate(() => { window.bright = true; });
	for (const page of [leader, follower]) {
		await source(page, "camera").getByRole("button", { name: "Camera data stack, 1 reading" }).click();
		await source(page, "camera").locator(".sensor-stack li img").nth(1).waitFor();
		assert.equal(await source(page, "camera").locator(".sensor-stack li").count(), 1);
	}
	// A correction made on the follower also removes the shared event on the owner.
	await source(follower, "camera").getByRole("button", { name: "Delete reading" }).click();
	await source(leader, "camera").locator(".sensor-stack li").waitFor({ state: "detached" });
	for (const page of [first, second]) {
		await source(page, "camera").getByRole("button", { name: "Close" }).click();
		await source(page, "terminal").getByRole("button", { name: "Terminal data stack, 0 readings" }).click();
	}
	await source(follower, "terminal").getByLabel("Terminal input", { exact: true }).fill("One shared reading");
	await source(follower, "terminal").getByRole("button", { name: "Send line" }).click();
	for (const page of [first, second]) await source(page, "terminal").getByText("One shared reading", { exact: true }).waitFor();

	for (const page of [first, second]) {
		await page.locator("#robot-latest-reply").getByText("Reading received.", { exact: true }).waitFor();
		await source(page, "terminal").getByText(/Received by 2 automation agents/).waitFor();
		await page.keyboard.press("Escape");
	}

	// Opening configuration after capture is running must not request any device.
	const settings = await context.newPage();
	await settings.goto(url("robot_configuration_sensors.html"));
	await settings.locator("#camera-activity").getByText("Shared from another tab").waitFor();
	await settings.locator("#terminal-readings").getByText("One shared reading").waitFor();
	assert.deepEqual(await settings.evaluate(() => captures), { camera: 0, microphone: 0, screen: 0 });
	await settings.locator("#camera-threshold").fill("24");
	await settings.locator("#camera-threshold").press("Tab");
	await settings.waitForFunction(async () => (await pageSettings.read("sensors")).cameraThresholdPercent === 24);
	// Terminating the capture owner preserves the same stream and display
	// selection for the other robot. Terminating the last user releases both.
	await power(leader, "Terminate").click();
	await power(leader, "Activate").waitFor();
	for (const tag of ["screen", "microphone", "camera"]) {
		await source(leader, tag).getByText("Capturing for another tab").waitFor();
		assert.equal(await sum(tag), 1);
	}
	await source(leader, "terminal").getByText("Off", { exact: true }).waitFor();
	await power(follower, "Terminate").click();
	for (const tag of ["screen", "microphone", "camera"]) {
		await source(leader, tag).getByText("Off", { exact: true }).waitFor();
		await source(follower, tag).getByText("Off", { exact: true }).waitFor();
		assert.equal(await animation(follower, tag, "::before"), "none");
	}
	assert.ok(await leader.evaluate(() => window.openedTracks.every(track => track.readyState === "ended")));
	await power(leader, "Activate").click();
	await source(leader, "screen").getByText("Watching", { exact: true }).waitFor();
	await power(follower, "Activate").click();
	await source(follower, "screen").locator('.sensor-switch[aria-pressed="true"][aria-label^="Leave "]').waitFor({ state: "attached" });
	await leader.close();
	await source(follower, "camera").getByText("Watching", { exact: true }).waitFor();
	await source(follower, "microphone").getByText("Listening", { exact: true }).waitFor();
	await button(follower, "screen", "Choose").waitFor();
	assert.deepEqual(await follower.evaluate(() => captures), { camera: 1, microphone: 1, screen: 0 });
	await button(follower, "screen", "Choose").click();
	await source(follower, "screen").getByText("Watching", { exact: true }).waitFor();
	await follower.evaluate(() => { window.bright = true; });
	await follower.waitForFunction(async () => {
		const rows = JSON.parse(await (await vfsReady).getasync("/Sensors/camera.json"));
		return rows.some(row => row.thresholdPercent === 24);
	});
	await source(follower, "terminal").getByRole("button", { name: "Terminal data stack, 1 reading" }).click();
	for (const width of [1280, 360]) {
		await follower.setViewportSize({ width, height: 900 });
		const tile = await source(follower, "terminal").boundingBox();
		assert.ok(Math.abs(tile.width - tile.height) < 1);
		const input = await source(follower, "terminal").getByLabel("Terminal input", { exact: true }).boundingBox();
		const send = await source(follower, "terminal").getByRole("button", { name: "Send line" }).boundingBox();
		if (width === 1280) {
			assert.equal(input.y, send.y);
			assert.equal(input.height, send.height);
		} else {
			assert.equal(input.x, send.x);
			assert.equal(input.width, send.width);
			assert.ok(send.y >= input.y + input.height);
		}
	}
	await follower.keyboard.press("Escape");
	for (const tag of ["screen", "camera", "microphone"]) await source(follower, tag).getByRole("button", { name: /^Pause .* input for this robot$/ }).click();
	await settings.locator("#camera-activity").getByText("Off", { exact: true }).waitFor();
	// Turning off while a browser permission dialog is open must not allow a
	// second device request before the first dialog settles and releases its track.
	await follower.evaluate(() => {
		const open = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
		navigator.mediaDevices.getUserMedia = constraints => new Promise(resolve => {
			window.allowCamera = async () => {
				const stream = await open(constraints);
				window.lateTrack = stream.getTracks()[0];
				resolve(stream);
			};
		});
	});
	await source(follower, "camera").getByRole("button", { name: "Resume Camera input for this robot" }).click();
	await follower.waitForFunction(() => Boolean(window.allowCamera));
	await settings.getByRole("button", { name: "Join camera", exact: true }).click();
	await power(follower, "Terminate").click();
	await power(follower, "Activate").waitFor();
	assert.equal(await settings.evaluate(() => captures.camera), 0);
	await follower.evaluate(() => allowCamera());
	await settings.locator("#camera-activity").getByText("Watching", { exact: true }).waitFor();
	assert.equal(await follower.evaluate(() => lateTrack.readyState), "ended");
	assert.equal(await settings.evaluate(() => captures.camera), 1);
	assert.deepEqual(errors, []);
});

test("an Automation robot can keep a shared source after its capturing robot terminates", { skip: !chromium, timeout: 60000 }, async t => {
	const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
		args: ["--disable-gpu", "--single-process", "--no-zygote"] });
	t.after(() => browser.close());
	const context = await browser.newContext();
	const dashboard = await context.newPage(), automation = await context.newPage();
	const url = file => pathToFileURL(path.resolve(__dirname, "../docs", file)).href;
	await dashboard.goto(url("robot.html"));
	await dashboard.evaluate(async () => {
		const store = new AutomationStorage(await vfsReady);
		try {
			const definition = { kind: "automation", useCase: "Observe", systemPrompt: "Summarize.", mission: "", knowledge: "",
				sensors: ["broadcast"], tools: [], robot: { emitters: [] } };
			await store.createInstance("Automation/Scout", definition, "Observer");
			await store.createInstance("Automation/Scout", { ...definition, sensors: ["broadcast", "terminal"] }, "Collector");
		} finally { store.channel?.close(); }
	});
	await dashboard.goto(url("robot.html") + "?name=Collector");
	const power = action => dashboard.getByRole("button", { name: action + " Robot", exact: true });
	await power("Activate").click();
	const channel = dashboard.locator(".robot-sensor-card").filter({ has: dashboard.getByRole("heading", { name: "Channel messages" }) });
	await channel.getByText("Listening", { exact: true }).waitFor();
	await automation.goto(url("robot_build_automation.html"));
	await automation.getByRole("button", { name: "Observer", exact: true }).click();
	await automation.getByRole("button", { name: "Start robot" }).click();
	await automation.getByRole("button", { name: "Stop robot" }).waitFor();
	await power("Terminate").click();
	await channel.getByText("Capturing for another tab").waitFor();
	await dashboard.locator(".robot-sensor-card").filter({ has: dashboard.getByRole("heading", { name: "Terminal" }) }).getByText("Off", { exact: true }).waitFor();
	await automation.evaluate(() => {
		const messages = new BroadcastChannel("webstation.runs.v1");
		messages.postMessage({ type: "changed", message: "Observer still listening" });
		messages.close();
	});
	await channel.getByRole("button", { name: "Channel messages data stack, 1 reading" }).waitFor();
	await automation.getByRole("button", { name: "Stop robot" }).click();
	await channel.getByText("Off", { exact: true }).waitFor();
});
