"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");
const { pathToFileURL } = require("node:url");
let chromium;
try { ({ chromium } = require("playwright")); } catch (error) { if (error.code !== "MODULE_NOT_FOUND") throw error; }

test("camera delta uses a baseline, rejects noise and detects changed edges", () => {
	const source = fs.readFileSync(path.resolve(__dirname, "../docs/js/camera-sensor.js"), "utf8");
	const delta = vm.runInNewContext(source + "\ncameraFrameDelta", { EventTarget });
	const frame = values => Uint8Array.from(values.flatMap(value => [value, value, value, 255]));
	const baseline = delta(frame([100, 200, 100, 200]), null, 2);
	assert.equal(baseline.percent, null);
	assert.equal(delta(frame([100, 200, 100, 200]), baseline.luma, 2).percent, 0);
	assert.equal(delta(frame([103, 199, 101, 202]), baseline.luma, 2).percent, 0);
	// Opposing 18-level differences each fall below the luminance cutoff,
	// but the horizontal gradient has changed by 36 at two of four pixels.
	assert.equal(delta(frame([118, 182, 118, 182]), baseline.luma, 2).percent, 50);
	assert.equal(delta(frame([255, 0, 255, 0]), baseline.luma, 2).percent, 100);
});

test("camera queues the two sampled frames at each threshold crossing and releases capture", { skip: !chromium, timeout: 45000 }, async t => {
	const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
		args: ["--disable-gpu", "--single-process", "--no-zygote", "--autoplay-policy=no-user-gesture-required"] });
	t.after(() => browser.close());
	const context = await browser.newContext();
	const page = await context.newPage();
	const errors = [];
	page.on("pageerror", error => errors.push(error.message));
	await page.addInitScript(() => {
		navigator.mediaDevices.getUserMedia = async constraints => {
			if (!constraints.video || constraints.audio !== false) throw new Error("Expected camera-only capture");
			const canvas = document.createElement("canvas");
			canvas.width = 640;
			canvas.height = 480;
			const ctx = canvas.getContext("2d");
			const stream = canvas.captureStream(0);
			const [track] = stream.getTracks();
			const draw = fraction => {
				ctx.fillStyle = "#141414";
				ctx.fillRect(0, 0, 640, 480);
				ctx.fillStyle = "#ddd";
				ctx.fillRect(0, 0, 640 * fraction, 480);
				track.requestFrame();
			};
			const timer = setInterval(() => draw(0), 50);
			window.testCamera = { track, draw: fraction => { clearInterval(timer); draw(fraction); } };
			return stream;
		};
	});
	await page.goto(pathToFileURL(path.resolve(__dirname, "../docs/robot_configuration_sensors.html")).href);
	const field = id => page.locator("#camera-" + id);
	const draw = fraction => page.evaluate(fraction => testCamera.draw(fraction), fraction);
	for (const width of [1200, 360]) {
		await page.setViewportSize({ width, height: 900 });
		const [input, interval, button] = await Promise.all(["threshold", "interval", "toggle"].map(id => field(id).boundingBox()));
		for (const control of [interval, button]) {
			assert.ok(control.x + control.width <= width);
			if (width === 1200) assert.deepEqual([control.y, control.height], [input.y, input.height]);
			else assert.deepEqual([control.x, control.width], [input.x, input.width]);
		}
	}
	assert.equal(await field("interval").inputValue(), "250");
	await field("interval").fill("0");
	await field("toggle").click();
	assert.equal(await field("interval").evaluate(input => input.validity.rangeUnderflow), true);
	assert.equal(await field("activity").textContent(), "Off");
	await field("interval").fill("600");
	await page.evaluate(() => {
		const readPixels = CanvasRenderingContext2D.prototype.getImageData;
		window.frameReadTimes = [];
		CanvasRenderingContext2D.prototype.getImageData = function (...args) {
			frameReadTimes.push(performance.now());
			return readPixels.apply(this, args);
		};
	});
	await field("threshold").fill("20");
	await field("toggle").click();
	await field("level").filter({ hasText: "Image changed · 0.0%" }).waitFor();
	await page.waitForFunction(() => frameReadTimes.length >= 3);
	const times = await page.evaluate(() => frameReadTimes.slice(0, 3));
	for (const i of [1, 2]) assert.ok(times[i] - times[i - 1] >= 599, "wait the configured interval between frame reads");
	await draw(0.05);
	await field("level").filter({ hasText: /[456]\.\d%/ }).waitFor();
	assert.match(await field("delivery").textContent(), /Queue empty/);

	const observer = await context.newPage();
	const requests = [];
	const endpoint = "http://localhost:11434";
	await observer.route(endpoint + "/**", route => {
		const body = route.request().postDataJSON();
		if (!body?.messages) return route.fulfill({ json: { data: [{ id: "example" }] } });
		requests.push(body.messages);
		return route.fulfill({ json: { choices: [{ message: { role: "assistant", content: "Motion received." }, finish_reason: "stop" }] } });
	});
	await observer.goto(new URL("robot_build_automation.html", page.url()).href);
	await observer.evaluate(async endpoint => {
		const vfs = await window.vfsReady;
		const definitions = await AgentDefinitions.open(new WorkspaceConfigStore(vfs));
		await definitions.create("Automation/Watcher", { useCase: "Monitor camera changes", systemPrompt: "Describe changes.",
			mission: "Watch for motion.", knowledge: "", sensors: ["camera"], tools: [] });
		await llmClient.createConfigStore(vfs).write({ chatProvider: "api", apihost: endpoint, model: "example", workerEdit: { action: "add" } });
		const queue = new SensorDeliveryQueue(await window.vfsReady, "camera");
		window.delivered = new Promise(resolve => queue.addEventListener("deliver", async ({ detail }) => {
			const file = await queue.readSnapshot(detail);
			resolve(file?.size && detail.id);
		}, { once: true }));
	}, endpoint);
	await observer.evaluate(async () => {
		const store = new AutomationStorage(await vfsReady);
		try { await store.create("Automation/Watcher"); }
		finally { store.channel?.close(); }
	});
	await observer.getByRole("button", { name: "Start robot" }).click();
	await observer.locator("#agent-state").filter({ hasText: "Subscriptions: Camera" }).waitFor();
	const waitingAgent = await observer.evaluate(async () => {
		const store = new AutomationStorage(await vfsReady);
		try { return (await store.create("Automation/Watcher")).name; }
		finally { store.channel?.close(); }
	});
	assert.equal(requests.length, 0);
	await draw(0.5);
	await field("delivery").filter({ hasText: "1 camera reading" }).waitFor();
	const readings = () => page.evaluate(async () => JSON.parse(await (await window.vfsReady).getasync("/Sensors/camera.json")));
	const [first] = await readings();
	assert.ok(first.changedPercent >= 44 && first.changedPercent <= 48);
	assert.equal(first.thresholdPercent, 20);
	assert.equal(first.sensor, "camera");
	assert.equal(await observer.evaluate(() => window.delivered), first.id);
	const openLog = observer.getByRole("button", { name: "Open latest sensor log" });
	await openLog.waitFor();
	for (const width of [1280, 360]) {
		await observer.setViewportSize({ width, height: 900 });
		const box = await openLog.boundingBox();
		assert.ok(box.x >= 0 && box.x + box.width <= width);
	}
	await openLog.click();
	await observer.getByText("Motion received.", { exact: true }).waitFor();
	assert.equal(requests.length, 1);
	assert.deepEqual(requests[0].at(-1).content.map(part => part.type), ["text", "text", "image_url", "image_url"]);
	await observer.getByRole("img", { name: "After the camera change" }).waitFor();
	assert.equal(first.imagePath, `/Sensors/camera/${first.id}.jpg`);
	const images = field("readings").locator("img");
	assert.equal(await images.count(), 2);
	const samples = [];
	for (const image of await images.all()) {
		await image.scrollIntoViewIfNeeded();
		await page.waitForFunction(el => el.src && el.complete && el.naturalWidth, await image.elementHandle());
		samples.push(await image.evaluate(img => {
			const ctx = document.createElement("canvas").getContext("2d");
			ctx.drawImage(img, 120, 100, 1, 1, 0, 0, 1, 1);
			return [img.naturalWidth, img.naturalHeight, ctx.getImageData(0, 0, 1, 1).data[0]];
		}));
	}
	assert.deepEqual(samples.map(([w, h]) => [w, h]), [[480, 360], [480, 360]]);
	assert.ok(samples[0][2] < 30 && samples[1][2] > 200, "The same location changes from dark to light in capture order");
	await draw(1);
	await field("level").filter({ hasText: /50\.\d%/ }).waitFor();
	assert.equal((await readings()).length, 1, "continuous change stays latched");
	await draw(1);
	await field("level").filter({ hasText: "Image changed · 0.0%" }).waitFor();
	await draw(0);
	await field("delivery").filter({ hasText: "2 camera readings" }).waitFor();
	assert.match(await page.locator("#sensor-delivery").textContent(), /Queue empty/);
	await field("toggle").click();
	assert.equal(await page.evaluate(() => testCamera.track.readyState), "ended");

	await page.reload();
	await field("delivery").filter({ hasText: "2 camera readings" }).waitFor();
	assert.equal(await field("threshold").inputValue(), "20");
	assert.equal(await field("interval").inputValue(), "600");
	assert.equal(await field("activity").textContent(), "Off");
	const stack = field("readings");
	const [older, newer] = await readings();
	await stack.locator("li").first().filter({ hasText: "100.0%" }).getByRole("button", { name: "Delete reading" }).click();
	await page.waitForFunction(() => document.querySelectorAll("#camera-readings li").length === 1);
	assert.equal((await readings())[0].id, older.id);
	for (const path of [newer.beforeImagePath, newer.imagePath]) {
		assert.ok(await page.evaluate(async path => {
			try { await (await vfsReady).getasync(path); return false; }
			catch (error) { return error === "Key not found"; }
		}, path), "Deleting a camera reading removes both snapshots");
	}
	assert.equal((await readings())[0].id, first.id, "A stopped subscribed agent can still collect the image.");
	const chat = await context.newPage();
	await chat.goto(new URL("chat.html", page.url()).href);
	await chat.evaluate(async () => {
		window.connection = new AbortController();
		chatSensorInput.open(await vfsReady, "camera", () => {}, connection.signal);
	});
	await observer.setViewportSize({ width: 1280, height: 900 });
	await observer.getByRole("button", { name: waitingAgent, exact: true }).click();
	await observer.getByRole("button", { name: "Start robot" }).click();
	await observer.getByRole("button", { name: "Open latest sensor log" }).click();
	await observer.getByText("Motion received.", { exact: true }).waitFor();
	assert.equal((await readings())[0].agentReceipts.length, 2, "The connected Chat can still collect the image.");
	// Delivery is immediate. Automatic cleanup starts when the shared retention grace ends.
	await chat.clock.setFixedTime(new Date(first.graceUntil));
	await chat.evaluate(() => connection.abort());
	await page.evaluate(() => window.dispatchEvent(new Event("focus")));
	await page.waitForFunction(() => !document.querySelector("#camera-readings li"));
	assert.equal((await readings()).length, 0);
	for (const path of [first.beforeImagePath, first.imagePath]) {
		assert.ok(await page.evaluate(async path => {
			try { await (await vfsReady).getasync(path); return false; }
			catch (error) { return error === "Key not found"; }
		}, path));
	}
	const copies = requests.map(messages => messages.at(-1).content).filter(parts => parts[1].text.includes(first.capturedAt));
	assert.equal(copies.length, 2);
	assert.deepEqual(copies[1], copies[0]);
	await chat.close();
	await observer.close();

	await page.evaluate(() => {
		navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("Denied", "NotAllowedError"));
	});
	await field("toggle").click();
	await field("error").filter({ hasText: "Allow camera access" }).waitFor();
	assert.equal(await field("activity").textContent(), "Off");
	// Cancelling a pending permission request must release a stream granted later.
	await page.evaluate(() => {
		navigator.mediaDevices.getUserMedia = () => new Promise(resolve => {
			const canvas = document.createElement("canvas");
			const stream = canvas.captureStream();
			window.lateTrack = stream.getVideoTracks()[0];
			window.grantCamera = () => resolve(stream);
		});
	});
	await field("toggle").click();
	await page.waitForFunction(() => window.grantCamera);
	await field("toggle").click();
	await page.evaluate(() => window.grantCamera());
	await page.waitForFunction(() => lateTrack.readyState === "ended");
	assert.equal(await field("activity").textContent(), "Off");
	assert.deepEqual(errors, []);
});
