"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");

const brain = "http://127.0.0.1:8042/v1/realtime";

function setup(response = () => new Response(null, { status: 503 })) {
	const secrets = new Map(), preferences = {}, requests = [];
	const context = vm.createContext({
		window: {}, document: { currentScript: { src: "https://susi.ai/js/tts.js" } }, URL, AbortSignal,
		sessionStorage: {
			getItem: name => secrets.get(name) ?? null,
			setItem: (name, value) => secrets.set(name, value),
			removeItem: name => secrets.delete(name)
		},
		pageSettings: {
			save: async (_, settings) => { Object.assign(preferences, settings); return true; },
			read: async () => preferences
		},
		AudioContext: class { async resume() {} async close() {} },
		fetch: async (url, options) => { requests.push({ url, options }); return response(); }
	});
	const tts = vm.runInContext(fs.readFileSync(path.join(__dirname, "../docs/js/tts.js"), "utf8") + "\ntts", context);
	async function requestHeaders() {
		const settings = await tts.activeSettings();
		await assert.rejects(tts.play(null, settings, "Hello", new AbortController().signal), /HTTP 503/);
		assert.equal(requests.at(-1).url, brain + "/client_secrets");
		return requests.at(-1).options.headers;
	}
	return { tts, secrets, preferences, requests, requestHeaders, pageSettings: context.pageSettings };
}

test("the speech output error includes the Realtime server's reason", async () => {
	const { tts } = setup(() => Response.json({
		status: 503, code: "speech_unavailable", detail: "No synthesis model is enabled."
	}, { status: 503, headers: { "Content-Type": "application/problem+json" } }));
	const settings = tts.apiFormSettings(brain, "small", "marin", "");
	await assert.rejects(tts.play(null, settings, "Hallo", new AbortController().signal), {
		message: "Speech output API returned HTTP 503. No synthesis model is enabled."
	});
});

test("Brain speaker IDs survive saving and reach the Realtime session", async () => {
	const { tts, requestHeaders, requests } = setup();
	await tts.saveApiSettings(brain, "piper/de", "0", "");
	assert.equal((await tts.activeSettings()).voice, "0");
	await requestHeaders();
	assert.equal(JSON.parse(requests.at(-1).options.body).session.audio.output.voice, "0");
});

test("clearing a broker key enables speech output without Authorization, including in another tab", async () => {
	const { tts, secrets, preferences, requestHeaders } = setup();
	await tts.saveApiSettings(brain, "small", "marin", "tab-key");
	assert.equal((await requestHeaders()).Authorization, "Bearer tab-key");
	const previousTab = new Map(secrets);
	await tts.saveApiSettings(brain, "smart", "marin", "");
	assert.equal(preferences.apiRequiresKey, false);
	assert.equal(secrets.size, 0);
	assert.equal(Object.hasOwn(await requestHeaders(), "Authorization"), false);
	for (const [name, value] of previousTab) secrets.set(name, value);
	assert.equal(Object.hasOwn(await requestHeaders(), "Authorization"), false);
});

test("direct OpenAI and previously keyed endpoints require a tab key", async () => {
	const { tts, secrets, preferences, pageSettings } = setup();
	const { endpoint, model, voice } = tts.apiDefaults;
	await assert.rejects(tts.saveApiSettings(endpoint, model, voice, ""), /OpenAI API key/);
	await tts.saveApiSettings(brain, "small", voice, "tab-key");
	pageSettings.save = async () => false;
	await assert.rejects(tts.saveApiSettings(brain, "small", voice, ""), /Could not save/);
	assert.equal(tts.readApiKey(brain), "tab-key");
	secrets.clear();
	assert.equal(await tts.activeSettings(), undefined);
	delete preferences.apiRequiresKey;
	assert.equal(await tts.activeSettings(), undefined);
});
