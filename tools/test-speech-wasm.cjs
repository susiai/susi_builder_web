"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");

function browser(respond) {
	const workers = [], sources = [];
	class Worker {
		requests = [];
		constructor() { workers.push(this); }
		postMessage(payload, transfer) {
			this.requests.push(structuredClone(payload, { transfer }));
			const response = respond(payload);
			if (response) queueMicrotask(() => this.onmessage?.({ data: response }));
		}
		terminate() { this.terminated = true; }
	}
	class AudioContext {
		currentTime = 0;
		async resume() {}
		async close() { this.state = "closed"; }
		createBuffer() { return { duration: 1, copyToChannel() {} }; }
		createBufferSource() {
			const source = { connect() {}, disconnect() {}, start() {} };
			sources.push(source);
			return source;
		}
	}
	const context = vm.createContext({
		document: { currentScript: { src: "https://susi.ai/js/stt.js" } }, window: {}, URL, Blob, Worker,
		AbortController, AbortSignal, DOMException, navigator: { hardwareConcurrency: 20 }, crossOriginIsolated: true,
		AudioContext, OfflineAudioContext: class {
			async decodeAudioData() { return { length: 1, duration: 1 / 16000, numberOfChannels: 1, getChannelData: () => [0.25] }; }
		}
	});
	for (const name of ["transformer-model-assets", "stt", "tts"]) {
		vm.runInContext(fs.readFileSync(path.join(__dirname, "../docs/js", name + ".js"), "utf8"), context);
	}
	const assets = vm.runInContext("transformerModelAssets", context);
	const readRuntime = assets.readSpeechRuntime;
	let reads = 0;
	assets.readSpeechRuntime = async () => ({ modules: {}, wasm: new Blob(["runtime"]) });
	assets.read = async (_, files) => { reads++; return files.map(() => new Blob(["model file"])); };
	const { stt, tts } = vm.runInContext("({ stt, tts })", context);
	const settings = { provider: "browser", model: stt.models[0], device: "wasm", language: "en" };
	const file = new Blob(["audio"]);
	return { workers, sources, assets, readRuntime, context, reads: () => reads,
		transcribe: (signal, report) => stt.transcribe(null, settings, file, report, signal),
		play: (text, signal) => tts.play(null, settings, text, signal), close: () => { stt.close(); tts.close(); } };
}

test("isolated WASM requests every reported logical processor, including on dual-core devices", () => {
	const { context, assets } = browser(() => {});
	const counts = device => [...assets.wasmThreadCounts(device)];
	assert.deepEqual(counts("wasm"), [20, 1]);
	assert.deepEqual(counts("webgpu"), [1]);
	context.crossOriginIsolated = false;
	assert.deepEqual(counts("wasm"), [1]);
	context.crossOriginIsolated = true;
	context.navigator.hardwareConcurrency = 2;
	assert.deepEqual(counts("wasm"), [2, 1]);
	for (const cores of [1, 0, undefined, NaN, 2.5]) {
		context.navigator.hardwareConcurrency = cores;
		assert.deepEqual(counts("wasm"), [1]);
	}
	context.navigator.hardwareConcurrency = 20;
	context.SharedArrayBuffer = undefined;
	assert.deepEqual(counts("wasm"), [1]);
});

test("WASM prefers the complete CPU runtime and can open an older speech installation offline", async () => {
	const { assets, readRuntime, context } = browser(() => {});
	const sharedFactory = new Blob(["shared factory"]);
	context.susiTransformersModules = { factory: sharedFactory };
	context.document.createElement = () => ({ remove() {} });
	context.document.head = { append: script => script.onload() };
	const stored = new Map();
	const vfs = { getasync: key => stored.get(key) };
	function install(asset, text) {
		const blob = new Blob([text]);
		Object.defineProperty(blob, "size", { value: asset.size });
		stored.set(asset.path, blob);
		return blob;
	}
	const shared = install(assets.runtime, "shared WASM");
	const [cpuWasm, cpuFactory] = assets.cpuRuntime;
	const cpu = install(cpuWasm, "CPU WASM");
	const weights = { path: "/Models/test", size: 12 };
	assert.deepEqual([...(await assets.missingSpeechAssets(vfs, [weights], "wasm", true))], [weights]);
	install(weights, "weights");
	assert.deepEqual([...(await assets.missingSpeechAssets(vfs, [weights], "wasm"))], [cpuFactory]);
	const legacy = await readRuntime(vfs, "wasm");
	assert.equal(legacy.wasm, shared);
	assert.equal(legacy.modules.factory, sharedFactory);
	install(cpuFactory, "CPU factory");
	const preferred = await readRuntime(vfs, "wasm");
	assert.equal(preferred.wasm, cpu);
	assert.equal(await preferred.modules.factory.text(), "CPU factory");
	assert.equal(preferred.modules.factory.type, "text/javascript");
	const gpu = await readRuntime(vfs, "webgpu");
	assert.equal(gpu.wasm, shared);
	assert.equal(gpu.modules.factory, sharedFactory);
});

test("a missing speech file downloads once, reports progress and reopens offline", async () => {
	const { assets, context } = browser(() => {});
	const files = ["cached", "missing"].map(name => ({ name, path: "/Models/" + name, size: 3, url: "https://example.test/" + name }));
	const stored = new Map([[files[0].path, new Blob(["one"])]]);
	const vfs = { fileSystem: { mkdir: async () => {} }, getasync: async path => stored.get(path),
		put: async (path, value) => stored.set(path, value) };
	const requests = [], progress = [];
	Object.assign(context, { Response, TransformStream, fetch: async url => {
		requests.push(url);
		return new Response("two");
	} });
	assets.read = (vfs, files) => Promise.all(files.map(file => vfs.getasync(file.path)));
	const load = () => assets.loadSpeechModel(vfs, files, "wasm", "Voice", message => progress.push(message), new AbortController().signal);
	const first = await load();
	assert.equal(await first.files.cached.text(), "one");
	assert.equal(await first.files.missing.text(), "two");
	assert.ok(progress.some(message => /Downloading Voice.*100%/.test(message)));
	assert.match(progress.at(-1), /Loading Voice/);
	progress.length = 0;
	await load();
	assert.equal(progress.length, 1);
	assert.deepEqual(requests, [files[1].url]);
});

test("unavailable automatic system speech falls back locally, explicit voice choices and permission failures do not", async () => {
	const { assets, context } = browser(() => {});
	const tts = vm.runInContext("tts", context);
	let failure = "voice-unavailable", loads = 0;
	context.window.SpeechSynthesisUtterance = class {};
	context.window.speechSynthesis = { getVoices: () => [], speak: speech => speech.onerror({ error: failure }) };
	context.pageSettings = { read: async () => ({}) };
	context.navigator.language = "de-DE";
	assets.loadSpeechModel = async () => { loads++; throw new Error("local model requested"); };
	const settings = await tts.activeSettings();
	const speak = choice => tts.play(null, choice, "Guten Tag", new AbortController().signal);
	await assert.rejects(speak(settings), /local model requested/);
	await assert.rejects(speak({ ...settings, automatic: false }), /voice-unavailable/);
	failure = "not-allowed";
	await assert.rejects(speak(settings), /blocked/);
	assert.equal(loads, 1);
});

test("Whisper retries setup with the same files, then transfers each recording once", async () => {
	const app = browser(data => data.modules ? (data.wasmThreads > 1 ? { error: "pool failure" } : { ready: true }) : { text: "Hello" });
	assert.equal(await app.transcribe(), "Hello");
	assert.equal(await app.transcribe(), "Hello");
	assert.equal(app.reads(), 1);
	const [first, second] = app.workers;
	assert.equal(first.requests[0].wasmThreads, 20);
	assert.equal(first.terminated, true);
	assert.equal(first.requests.length, 1);
	assert.equal(first.requests[0].audio, undefined);
	assert.equal(second.requests[0].wasmThreads, 1);
	assert.deepEqual(first.requests[0].files, second.requests[0].files);
	assert.deepEqual(second.requests.slice(1).map(request => request.audio[0]), [0.25, 0.25]);
	app.close();
});

test("aborting threaded speech setup releases its worker and skips the retry", async () => {
	const controller = new AbortController();
	const app = browser(() => { controller.abort(); });
	await assert.rejects(app.transcribe(controller.signal), { name: "AbortError" });
	assert.equal(app.workers.length, 1);
	assert.equal(app.workers[0].terminated, true);
});

test("Chatterbox retries setup, prepares one part ahead and cancels queued playback", async () => {
	const app = browser(data => {
		if (data.modules) return data.wasmThreads > 1 ? { error: "pool failure" } : { ready: true };
		return { audio: Float32Array.of(0.1), rate: 24000 };
	});
	const controller = new AbortController();
	const playing = app.play("Hello. Good morning. Goodbye.", controller.signal);
	await new Promise(setImmediate);
	assert.equal(app.workers.length, 2);
	const [failed, active] = app.workers;
	assert.equal(failed.terminated, true);
	assert.deepEqual([failed, active].map(worker => worker.requests[0].wasmThreads), [20, 1]);
	assert.deepEqual(active.requests.slice(1).map(data => data.text), ["Hello.", "Good morning."]);
	assert.equal(app.sources.length, 2);
	app.sources[0].onended();
	await new Promise(setImmediate);
	assert.equal(active.requests.at(-1).text, "Goodbye.");
	assert.equal(active.requests.at(-1).voiceProfile, undefined);
	controller.abort();
	await assert.rejects(playing, { name: "AbortError" });
	app.close();
});
