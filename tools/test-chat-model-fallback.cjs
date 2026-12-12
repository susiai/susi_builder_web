"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "../docs/js/llm-local.js"), "utf8");
const model = "lfm3-1.7b-webgpu", fallbackModel = "lfm2.5-350m-wasm";

function browser({ webgpu = true, webgl2 = true, failedGeneration = [], isolated = false, rejectThreadPool = false, mobile = false } = {}) {
	const loaded = [], threads = [], reads = {}, requests = [];
	const file = new Blob(["test weights"]);
	class ModelWorker {
		postMessage(payload) {
			if (payload.setup) {
				this.device = payload.setup.device;
				loaded.push(this.device);
				threads.push(payload.setup.wasmThreads);
			} else requests.push(payload);
			const error = payload.setup ? rejectThreadPool && payload.setup.wasmThreads > 1 : failedGeneration.includes(this.device);
			const result = payload.setup || { message: { content: "reply" } };
			queueMicrotask(() => this.onmessage({ data: error ? { error: "device lost" } : { result } }));
		}
		terminate() {}
	}
	const context = vm.createContext({
		window: { addEventListener() {} }, vfsReady: {}, AbortController, AbortSignal, Blob, URL, performance,
		setTimeout, clearTimeout, Worker: ModelWorker, DOMException,
		document: { currentScript: { src: "https://susi.ai/js/transformer-model-assets.js" } },
		crossOriginIsolated: isolated, navigator: { userAgentData: { mobile }, hardwareConcurrency: 8, gpu: webgpu && { requestAdapter: async () => ({
			features: new Set(["shader-f16"]), limits: { maxBufferSize: 2 ** 28, maxStorageBufferBindingSize: 2 ** 28 }
		}) } || undefined },
		modelWebGLContext() {
			if (!webgl2) throw new Error("WebGL2 unavailable");
			return { getExtension() { return null; } };
		},
		createWebGLTextModel() {},
		mockModelAssets: {
			runtime: { path: "/runtime/webgpu" }, cpuRuntime: [{ path: "/runtime/wasm" }, { path: "/runtime/factory" }],
			missing: async () => [], loadModules: async () => ({ factory: file, transformers: file }),
			read: async (_, manifest) => {
				reads[loaded.length] = manifest.map(asset => asset.path);
				return manifest.map(() => file);
			}
		}
	});
	vm.runInContext(fs.readFileSync(path.join(__dirname, "../docs/js/transformer-model-assets.js"), "utf8"), context);
	vm.runInContext("Object.assign(transformerModelAssets, mockModelAssets)", context);
	vm.runInContext(source, context);
	const send = extra => context.llmLocal.generate({
		model, fallbackModel, messages: [{ role: "user", content: "Hello" }], ...extra
	});
	return { context, backend: context.llmLocal, loaded, threads, reads, requests, send, close: context.llmLocal.close };
}

test("status checks stay idle and stopping the last request cancels its download", async () => {
	const { backend, loaded, send, context } = browser();
	const assets = vm.runInContext("transformerModelAssets", context);
	let checks = 0, downloadSignal;
	assets.missing = async () => { checks++; return [{ size: 100 }]; };
	const controller = new AbortController();
	assets.download = async (_, files, report, signal) => {
		downloadSignal = signal;
		report("weights", 33, 100);
		await new Promise(resolve => signal.addEventListener("abort", resolve, { once: true }));
	};
	assert.equal((await backend.status({ model, fallbackModel })).pending, true);
	assert.equal(checks, 0);
	const messages = [];
	await assert.rejects(send({ signal: controller.signal, onStatus(message) {
		messages.push(message);
		if (message.includes("33%")) controller.abort();
	} }), { name: "AbortError" });
	assert.match(messages.at(-1), /Downloading LFM3.*33%/);
	assert.equal(downloadSignal.aborted, true);
	assert.deepEqual(loaded, []);
});

test("desktop and mobile default to LFM3 on both GPU backends and honor saved selections", () => {
	const seed = JSON.parse(fs.readFileSync(path.join(__dirname, "../vfs-preload/config.json"), "utf8"));
	for (const mobile of [false, true]) {
		const { backend } = browser({ mobile });
		const key = mobile ? "chatLocalPrimaryMobile" : "chatLocalPrimaryDesktop";
		assert.equal(backend.primaryConfigKey, key);
		for (const config of [{}, seed]) {
			const defaults = backend.localConfig(config);
			assert.equal(defaults.chatLocalPrimary, model);
			assert.equal(defaults.chatLocalWebGL2, "lfm3-1.7b-webgl2");
			assert.equal(defaults.chatLocalFallback, fallbackModel);
		}
		const saved = backend.localConfig({ ...seed, [key]: "lfm2.5-350m-webgpu", chatLocalWebGL2: "llama-3.2-1b-instruct-webgl2" });
		assert.equal(saved.chatLocalPrimary, "lfm2.5-350m-webgpu");
		assert.equal(saved.chatLocalWebGL2, "llama-3.2-1b-instruct-webgl2");
	}
});

test("a browser with WebGPU runs only the configured primary", async () => {
	const chat = browser({ isolated: true });
	assert.equal((await chat.send()).model, model);
	assert.deepEqual(chat.loaded, ["webgpu"]);
	assert.deepEqual(chat.threads, [1]);
	chat.close();
});

test("local workers receive the form and mask invalid tokens before sampling", async () => {
	const format = { type: "json_schema", json_schema: { name: "assessment", strict: true, schema: {
		type: "object", properties: { score: { type: "number", minimum: 0, maximum: 1 } },
		required: ["score"], additionalProperties: false
	} } };
	const pieces = ['{"', 'score":', '0', '1', '.', '25', '0}', '}', '1.01', '2', '1.0}', '}extra', '<eos>'];
	const tokenizer = { all_special_ids: [12], get_vocab: () => new Map(pieces.map((p, id) => [p, id])),
		decode: ([id]) => pieces[id] };
	for (const devices of [{}, { webgpu: false }, { webgpu: false, webgl2: false }]) {
		const chat = browser(devices);
		try {
			await chat.send({ responseFormat: format });
			const compile = vm.runInContext("compileScoreFormat", chat.context);
			const start = compile(chat.requests[0].responseFormat, tokenizer);
			const stride = chat.loaded[0] === "webgl2" ? 4 : 1;
			for (const value of [["0", ".", "25", "}"], ["1", ".", "0}"], ["0", "}"], ["1.0}"]]) {
				const cursor = start();
				for (const piece of ['{"', 'score":', ...value]) {
					const scores = new Float32Array(pieces.length * stride).fill(1);
					cursor.mask(scores, stride);
					for (const invalid of ["1.01", "}extra", "<eos>"]) {
						assert.equal(scores[pieces.indexOf(invalid) * stride], -Infinity);
					}
					const id = pieces.indexOf(piece);
					assert.equal(scores[id * stride], 1);
					cursor.advance(id);
				}
				assert.equal(cursor.complete, true);
			}
			const afterOne = start();
			for (const piece of ['{"', 'score":', "1", "."]) afterOne.advance(pieces.indexOf(piece));
			const scores = new Float32Array(pieces.length * stride).fill(1);
			afterOne.mask(scores, stride);
			assert.equal(scores[pieces.indexOf("25") * stride], -Infinity);
			assert.equal(scores[pieces.indexOf("}") * stride], -Infinity);
			assert.throws(() => compile({ type: "json_object" }, tokenizer), /Unsupported JSON response schema/);
		} finally { chat.close(); }
	}
});

test("overlapping browser entries use separate decoder workers", async () => {
	const chat = browser();
	const other = "qwen3.5-0.8b-webgpu";
	try {
		const replies = await Promise.all([chat.send(), chat.send({ model: other })]);
		assert.deepEqual(replies.map(reply => reply.model), [model, other]);
		assert.deepEqual(chat.loaded, ["webgpu", "webgpu"]);
	} finally { chat.close(); }
});

test("WebGL2 reuses the pinned LFM3 weights and survives consecutive requests", async () => {
	const primary = browser();
	await primary.send();
	const chat = browser({ webgpu: false });
	assert.equal((await chat.send()).model, "lfm3-1.7b-webgl2");
	assert.equal((await chat.send()).model, "lfm3-1.7b-webgl2");
	assert.deepEqual(chat.loaded, ["webgl2"]);
	assert.deepEqual(Array.from(chat.reads[0]), Array.from(primary.reads[0]).slice(1));
	primary.close();
	chat.close();
});

test("WebGL2 lists the four models by size and resolves legacy settings to LFM3", () => {
	const { backend } = browser();
	const ids = Array.from(backend.models.filter(model => model.device === "webgl2"), model => model.id);
	assert.deepEqual(ids, ["lfm2.5-350m-webgl2", "qwen3.5-0.8b-webgl2", "llama-3.2-1b-instruct-webgl2", "lfm3-1.7b-webgl2"]);
	assert.equal(backend.localConfig({ chatLocalPrimary: model, chatLocalFallback: fallbackModel }).chatLocalWebGL2, "lfm3-1.7b-webgl2");
	assert.throws(() => backend.modelPair(model, fallbackModel, model), /WebGL2/);
});

test("changing only the WebGL2 selection replaces the loaded model and uses the matching WebGPU weights", async () => {
	const primary = browser();
	const chat = browser({ webgpu: false });
	assert.equal((await chat.send()).model, model.replace("webgpu", "webgl2"));
	for (const [i, id] of ["lfm2.5-350m", "qwen3.5-0.8b", "llama-3.2-1b-instruct"].entries()) {
		await primary.send({ model: id + "-webgpu" });
		const options = { webgl2Model: id + "-webgl2" };
		assert.equal((await chat.send(options)).model, options.webgl2Model);
		const shared = Array.from(primary.reads[i]).slice(1).filter(path => !path.includes("/onnx/embed_tokens_"));
		assert.deepEqual(Array.from(chat.reads[i + 1]), shared);
		assert.equal((await chat.send(options)).model, options.webgl2Model);
	}
	assert.deepEqual(chat.loaded, Array(4).fill("webgl2"));
	primary.close();
	chat.close();
});

test("a saved fallback change supersedes a chat override and reaches inference", async () => {
	const { context, backend, loaded, close } = browser({ webgpu: false });
	const llama = "llama-3.2-1b-instruct-webgl2", wasm = "qwen3.5-0.8b-wasm";
	let source = JSON.stringify(backend.defaultConfig);
	context.vfs = {
		async getasync() { return source; },
		async update(_, edit) { return source = edit(source); }
	};
	context.window.vfsReady = Promise.resolve(context.vfs);
	context.isWorkspaceRecovering = () => false;
	for (const script of ["workspace-config-store", "llm-client", "page-settings", "chat-services"]) {
		vm.runInContext(fs.readFileSync(path.join(__dirname, "../docs/js", script + ".js"), "utf8"), context);
	}
	const settings = context.llmClient.createConfigStore(context.vfs);
	const chat = vm.runInContext('createChatServices(() => vfs, { modelPreferences: "chatTimelineModels", followDefaultChanges: true, readApiKey: () => "" })', context);
	const infer = async () => {
		const config = chat.resolveChatModel(await chat.readModelConfig(), "conversation");
		const selection = chat.selectModel(config);
		return context.llmClient.create().streamChat({ ...selection.options, messages: [{ role: "user", content: "Hello" }] });
	};
	const defaults = await settings.read();
	await chat.saveChatModel("conversation", { provider: "browser", id: "qwen3.5-0.8b-webgpu" }, defaults);
	assert.equal((await infer()).model, "lfm3-1.7b-webgl2");
	const saved = await settings.write({ chatLocalWebGL2: llama });
	assert.equal(chat.chatModelChoice(saved, "conversation"), null);
	assert.equal(saved.chatLocalPrimary, model);
	const pending = await chat.selectModel(saved).status({ prepare: false });
	assert.ok(pending.pending);
	assert.ok(pending.modelOrder.includes("Llama 3.2 1B Instruct · WebGL2"));
	assert.equal((await infer()).message.model, llama);
	assert.deepEqual(loaded, ["webgl2", "webgl2"]);
	const same = await settings.write({ chatLocalWebGL2: llama, thinking: true });
	assert.equal(same.chatDefaultModelVersion, saved.chatDefaultModelVersion);
	const changed = await settings.write({ chatLocalFallback: wasm });
	assert.equal(changed.chatDefaultModelVersion, saved.chatDefaultModelVersion + 1);
	context.modelWebGLContext = () => { throw new Error("WebGL2 unavailable"); };
	assert.equal((await infer()).message.model, wasm);
	close();
});

test("model downloads verify the streamed bytes before caching a Blob", async () => {
	const bytes = new Uint8Array([1, 2, 3]);
	const asset = { path: "/Models/test.onnx", name: "test.onnx", url: "https://model.invalid/test",
		size: bytes.length, digest: "039058c6f2c0cb492c533b0a4d14ef77cc0f78abccced5287d84a1a2011cfb81" };
	const context = vm.createContext({
		window: {}, document: { currentScript: { src: "https://susi.ai/js/transformer-model-assets.js" } },
		URL, Blob, crypto, TransformStream, fetch: async () => new Response(bytes),
		Response: class extends Response { async blob() { throw new TypeError("Failed to fetch"); } }
	});
	const file = path.join(__dirname, "../docs/js/transformer-model-assets.js");
	const assets = vm.runInContext(fs.readFileSync(file, "utf8") + "\ntransformerModelAssets", context);
	const cached = new Map();
	const vfs = { getasync: key => cached.get(key), fileSystem: { mkdir() {} }, put: (key, value) => cached.set(key, value) };
	const download = file => assets.download(vfs, [file], () => {}, new AbortController().signal);
	await assert.rejects(download({ ...asset, size: 4 }), /Incomplete download/);
	await assert.rejects(download({ ...asset, digest: "invalid" }), /Integrity check failed/);
	assert.equal(cached.size, 0);
	await download(asset);
	assert.deepEqual(new Uint8Array(await cached.get(asset.path).arrayBuffer()), bytes);
});

test("unavailable GPU devices skip their downloads and reach WASM", async () => {
	const chat = browser({ webgpu: false, webgl2: false });
	assert.equal((await chat.send()).model, fallbackModel);
	assert.deepEqual(chat.loaded, ["wasm"]);
	assert.deepEqual(chat.threads, [1]);
	chat.close();
});

test("isolated WASM sessions use a thread pool and retry the selected build if it cannot start", async () => {
	for (const rejectThreadPool of [false, true]) {
		const chat = browser({ webgpu: false, webgl2: false, isolated: true, rejectThreadPool });
		const selected = "qwen3.5-0.8b-wasm";
		assert.equal((await chat.send({ fallbackModel: selected })).model, selected);
		assert.equal((await chat.send({ fallbackModel: selected })).model, selected);
		assert.deepEqual(chat.threads, rejectThreadPool ? [8, 1] : [8]);
		assert.equal(Object.keys(chat.reads).length, 1);
		chat.close();
	}
});

test("device losses during generation restart through the remaining backends in order", async () => {
	const chat = browser({ failedGeneration: ["webgpu", "webgl2"] });
	let restarts = 0;
	const llama = "llama-3.2-1b-instruct-webgl2", wasm = "qwen3.5-0.8b-wasm";
	assert.equal((await chat.send({ webgl2Model: llama, fallbackModel: wasm, onRestart() { restarts++; } })).model, wasm);
	assert.ok(chat.reads[1].some(path => path.includes("/llama-3.2-1b-instruct/")));
	assert.equal(restarts, 2);
	assert.deepEqual(chat.loaded, ["webgpu", "webgl2", "wasm"]);
	chat.close();
});

test("image requests preserve the visual model requirement", async () => {
	const chat = browser({ webgpu: false });
	const messages = [{ role: "user", content: [{ type: "image_url", image_url: { url: "data:image/png;base64,AAAA" } }] }];
	await assert.rejects(chat.send({ model: "lfm3-vl-2b-webgpu", messages }), /WebGPU is unavailable/);
	assert.deepEqual(chat.loaded, []);
	chat.close();
});
