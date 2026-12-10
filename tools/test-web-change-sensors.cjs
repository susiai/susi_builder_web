"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const { test } = require("node:test");
const { pathToFileURL } = require("node:url");
let chromium;
try { ({ chromium } = require("playwright")); } catch (error) { if (error.code !== "MODULE_NOT_FOUND") throw error; }

test("web watches compare complete fetches, recover from failures and persist separate delivery queues", { skip: !chromium, timeout: 45000 }, async t => {
	const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
		args: ["--disable-gpu", "--single-process", "--no-zygote"] });
	t.after(() => browser.close());
	const page = await browser.newPage();
	const errors = [];
	page.on("pageerror", error => errors.push(error.message));
	const release = "https://watch.example/releases", feed = "https://watch.example/status";
	const prefix = "A".repeat(33000);
	let version = "Version 2 available", href = "/old", status = 200, feedText = "Open", large = false;
	let holdRequest;
	await page.route("https://watch.example/**", async route => {
		const isFeed = route.request().url() === feed;
		if (isFeed && holdRequest) { holdRequest(); return; }
		await route.fulfill({ status: isFeed ? status : 200, contentType: isFeed ? "text/plain" : "text/html",
			headers: { "Access-Control-Allow-Origin": "*" }, body: isFeed ? feedText : large ? "x".repeat(524289) :
				`<title>Releases</title><main>${prefix}<p>${version}</p><a href="${href}">Download</a></main>` });
	});
	await page.clock.install();
	await page.goto(pathToFileURL(path.resolve(__dirname, "../docs/robot_configuration_sensors.html")).href);
	const field = (mode, id) => page.locator("#web-" + mode + "-" + id);
	const wait = (mode, id, text) => field(mode, id).filter({ hasText: text }).waitFor();
	const poll = () => page.clock.fastForward(300000);
	for (const width of [1200, 360]) {
		await page.setViewportSize({ width, height: 900 });
		const [input, button] = await Promise.all(["interval", "toggle"].map(id => field("text", id).boundingBox()));
		assert.ok(button.x + button.width <= width);
		if (width === 1200) assert.deepEqual([input.y, input.height], [button.y, button.height]);
		else assert.deepEqual([input.x, input.width], [button.x, button.width]);
	}
	await field("text", "urls").fill("file:///bad");
	await field("text", "toggle").click();
	await wait("text", "error", "HTTP or HTTPS");
	for (const [mode, urls] of [["text", [release, release + "#news", feed]], ["source", [release]]]) {
		await field(mode, "urls").fill(urls.join("\n"));
		await field(mode, "interval").fill("300");
		await field(mode, "toggle").click();
		await wait(mode, "pages", "Baseline set");
	}
	await field("text", "pages").getByText(feed, { exact: false }).filter({ hasText: "Baseline set" }).waitFor();
	assert.equal(await field("text", "pages").locator("li").count(), 2);
	assert.match(await field("text", "delivery").textContent(), /Queue empty/);

	href = "/new";
	status = 503;
	await poll();
	await wait("source", "delivery", "1 page source reading");
	await wait("text", "pages", "HTTP 503");
	await wait("text", "pages", "No change");
	assert.match(await field("text", "delivery").textContent(), /Queue empty/);
	assert.match(await field("source", "readings").locator(".sensor-reading").first().textContent(), /After · .*href="\/new"/s);

	large = true;
	await poll();
	await wait("text", "pages", "512 KiB");
	await wait("source", "pages", "512 KiB");
	assert.match(await field("source", "delivery").textContent(), /1 page source reading/);
	large = false;
	version = "Version 3 available";
	feedText = "";
	status = 200;
	await poll();
	await wait("text", "delivery", "2 page text readings");
	await wait("source", "delivery", "2 page source readings");
	const readings = await page.evaluate(async () => JSON.parse(await (await vfsReady).getasync("/Sensors/web-text.json")));
	const releaseChange = readings.find(item => item.url === release);
	assert.match(releaseChange.before, /Version 2/);
	assert.match(releaseChange.after, /Version 3/);
	assert.equal(readings.find(item => item.url === feed).after, "(empty)");

	await poll();
	await wait("source", "pages", "No change");
	await wait("text", "pages", "No change");
	assert.match(await field("text", "delivery").textContent(), /2 page text readings/);
	// The agent tool retains its shorter presentation limit even while the sensors see the tail.
	const agentResult = await page.evaluate(url => fetchAgentPage(url), release);
	assert.equal(agentResult.output.length, 32000);
	assert.equal(agentResult.truncated, true);
	assert.equal(agentResult.title, "Releases");

	const started = new Promise(resolve => { holdRequest = resolve; });
	const failed = page.waitForEvent("requestfailed", { predicate: req => req.url() === feed });
	await poll();
	await started;
	await field("text", "toggle").click();
	await failed;
	holdRequest = undefined;
	await page.reload();
	await wait("text", "delivery", "2 page text readings");
	await wait("source", "delivery", "2 page source readings");
	assert.equal(await field("text", "activity").textContent(), "Off");
	assert.equal(await field("text", "urls").inputValue(), [release, feed].join("\n"));
	assert.equal(await field("text", "interval").inputValue(), "300");
	await field("text", "dismiss").click();
	await wait("text", "delivery", "1 page text reading");
	assert.deepEqual(errors, []);
});
