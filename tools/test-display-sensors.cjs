"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const { test } = require("node:test");
const { pathToFileURL } = require("node:url");
let chromium;
try { ({ chromium } = require("playwright")); } catch (error) { if (error.code !== "MODULE_NOT_FOUND") throw error; }

test("screen and window capture deliver the previous and triggering frames from the selected surface", { skip: !chromium, timeout: 45000 }, async t => {
	const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
		args: ["--disable-gpu", "--single-process", "--no-zygote", "--autoplay-policy=no-user-gesture-required"] });
	t.after(() => browser.close());
	const page = await browser.newPage();
	const errors = [];
	page.on("pageerror", error => errors.push(error.message));
	await page.addInitScript(() => {
		window.sources = {};
		window.picked = "browser";
		navigator.mediaDevices.getDisplayMedia = async options => {
			if (!navigator.userActivation.isActive || options.audio !== false) throw new Error("Expected user-initiated video sharing.");
			const surface = options.video.displaySurface;
			const canvas = document.createElement("canvas");
			canvas.width = 320;
			canvas.height = 180;
			const ctx = canvas.getContext("2d");
			const stream = canvas.captureStream(0);
			const [track] = stream.getTracks();
			track.getSettings = () => ({ displaySurface: window.sources[surface].type });
			const source = { track, type: window.picked === "requested" ? surface : window.picked, fraction: 0 };
			window.sources[surface] = source;
			const timer = setInterval(() => {
				if (track.readyState === "ended") return clearInterval(timer);
				if (source.hold) return;
				ctx.fillStyle = "#111";
				ctx.fillRect(0, 0, canvas.width, canvas.height);
				ctx.fillStyle = "#eee";
				ctx.fillRect(0, 0, canvas.width * source.fraction, canvas.height);
				track.requestFrame();
				source.hold = source.freezeAfterDraw;
			}, 50);
			return stream;
		};
	});
	await page.goto(pathToFileURL(path.resolve(__dirname, "../docs/robot_configuration_sensors.html")).href);
	const field = (name, id) => page.locator("#" + name + "-" + id);
	const toggle = name => field(name, "toggle").click();
	const wait = (name, id, text) => field(name, id).filter({ hasText: text }).waitFor();
	const names = ["screen", "window"];
	for (const width of [1200, 360]) {
		await page.setViewportSize({ width, height: 900 });
		for (const name of names) {
			const [input, interval, button] = await Promise.all(["threshold", "interval", "toggle"].map(id => field(name, id).boundingBox()));
			for (const control of [interval, button]) {
				assert.ok(control.x + control.width <= width);
				if (width === 1200) assert.deepEqual([control.y, control.height], [input.y, input.height]);
				else assert.deepEqual([control.x, control.width], [input.x, input.width]);
			}
		}
	}
	for (const [name, surface] of [["screen", "monitor"], ["window", "window"]]) {
		await toggle(name);
		await wait(name, "error", "in the sharing picker");
		assert.equal(await page.evaluate(key => sources[key].track.readyState, surface), "ended");
		assert.match(await field(name, "delivery").textContent(), /Queue empty/);
	}
	await page.evaluate(() => { window.picked = "requested"; });
	await field("screen", "threshold").fill("10");
	await field("window", "threshold").fill("40");
	await field("screen", "interval").fill("350");
	await field("window", "interval").fill("500");
	for (const name of names) {
		await toggle(name);
		await wait(name, "level", "Image changed · 0.0%");
	}
	await page.evaluate(() => { sources.monitor.fraction = sources.window.fraction = 0.25; });
	await wait("screen", "delivery", "1 screen reading");
	assert.match(await field("window", "delivery").textContent(), /Queue empty/);
	await page.evaluate(() => { sources.window.fraction = 1; sources.window.freezeAfterDraw = true; });
	await wait("window", "delivery", "1 window reading");
	for (const name of names) {
		const [reading] = await page.evaluate(async key => JSON.parse(await (await vfsReady).getasync("/Sensors/" + key + ".json")), name);
		assert.equal(reading.sensor, name);
		assert.equal(reading.thresholdPercent, name === "screen" ? 10 : 40);
		assert.equal(reading.imagePath, `/Sensors/${name}/${reading.id}.jpg`);
		assert.equal(reading.beforeImagePath, `/Sensors/${name}/${reading.id}-before.jpg`);
		for (const phase of ["Before", "After"]) {
			const image = field(name, "readings").getByRole("img", { name: phase + " the " + name + " change" });
			await image.scrollIntoViewIfNeeded();
			await page.waitForFunction(img => img.complete && img.naturalWidth, await image.elementHandle());
		}
		const turn = await page.evaluate(async row => {
			const queue = new SensorDeliveryQueue(await vfsReady, row.sensor);
			try {
				const signal = new AbortController().signal;
				const entry = await sensorInputEntry(row, row.automationPrompt, signal);
				entry.attachments = await queue.imageAttachments(row, signal);
				const messages = chatTurnMessages([entry], true), [user] = messages;
				const samples = [];
				for (const part of user.content.filter(part => part.type === "image_url")) {
					const image = new Image();
					image.src = part.image_url.url;
					await image.decode();
					const ctx = document.createElement("canvas").getContext("2d");
					const x = image.naturalWidth * (row.sensor === "screen" ? 0.1 : 0.75);
					ctx.drawImage(image, x, 20, 1, 1, 0, 0, 1, 1);
					samples.push(ctx.getImageData(0, 0, 1, 1).data[0]);
				}
				return { prompt: user.content[0].text, samples, roles: messages.map(message => message.role) };
			} finally { queue.channel?.close(); }
		}, reading);
		assert.equal(turn.prompt, await page.locator("#" + name + "-agent-prompt").inputValue());
		assert.match(turn.prompt, name === "screen" ? /shared monitor/ : /selected application window/);
		assert.deepEqual(turn.roles, ["user"]);
		assert.equal(turn.samples.length, 2);
		assert.ok(turn.samples[0] < 30 && turn.samples[1] > 220);
	}

	// Simulate the browser ending screen sharing. The window sensor keeps watching.
	await page.evaluate(() => sources.monitor.track.dispatchEvent(new Event("ended")));
	await wait("screen", "activity", "Off");
	assert.equal(await page.evaluate(() => sources.window.track.readyState), "live");
	await wait("window", "level", "Image changed · 0.0%");
	await page.evaluate(() => { sources.window.hold = false; sources.window.fraction = 0; });
	await wait("window", "delivery", "2 window readings");
	await toggle("window");
	assert.equal(await page.evaluate(() => sources.window.track.readyState), "ended");
	await page.reload();
	await wait("window", "delivery", "2 window readings");
	await wait("screen", "delivery", "1 screen reading");
	assert.equal(await field("window", "threshold").inputValue(), "40");
	assert.equal(await field("screen", "interval").inputValue(), "350");
	assert.equal(await field("window", "interval").inputValue(), "500");
	await field("screen", "dismiss").click();
	await wait("screen", "delivery", "Queue empty");
	assert.match(await field("window", "delivery").textContent(), /2 window readings/);
	assert.deepEqual(errors, []);
});
