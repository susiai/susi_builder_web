"use strict";

const transformerModelAssets = (() => {
	const runtimeVersion = "1.31.0-dev.20260914-8d85527a0";
	const wasmName = "ort-wasm-simd-threaded.asyncify.wasm";
	const runtime = {
		// Whisper installed this shared runtime first. Keep its path so existing downloads are still usable.
		path: `/Models/Whisper/runtime/${runtimeVersion}/${wasmName}`,
		url: `https://cdn.jsdelivr.net/npm/onnxruntime-web@${runtimeVersion}/dist/${wasmName}`,
		size: 26861777,
		digest: "49871f5a4409519797e127440868a6d1923339d9185907f301a5b2a1d90af082"
	};
	const cpuRuntime = [
		["ort-wasm-simd-threaded.wasm", 14264838, "06ba057753da3847e4c24f02d91ab133455b0817c69a44993a9a53a2146df9e3"],
		["ort-wasm-simd-threaded.mjs", 24381, "c57ca56328877353a575e51bbca6f18450027d6c9bf2307a2cb2c41363b4de9f"]
	].map(([name, size, digest]) => ({ name, size, digest, path: `/Models/Chat/runtime/${runtimeVersion}/${name}`,
		url: `https://cdn.jsdelivr.net/npm/onnxruntime-web@${runtimeVersion}/dist/${name}` }));
	const base = window.__susiPreview ? new URL("js/", document.baseURI) : document.currentScript.src;
	const bundle = new URL("vendor/transformers-4.3.2.browser.js", base);
	let moduleRequest;

	async function stored(vfs, { path, size }) {
		try {
			const value = await vfs.getasync(path);
			if ((value instanceof Blob && value.size === size) ||
				(value instanceof Uint8Array && value.byteLength === size)) return value;
		} catch (error) { if (error !== "Key not found") throw error; }
	}

	async function read(vfs, files) {
		const values = await Promise.all(files.map(asset => stored(vfs, asset)));
		return values.map(value => value instanceof Uint8Array ? new Blob([value]) : value);
	}

	async function missing(vfs, files) {
		const values = await Promise.all(files.map(asset => stored(vfs, asset)));
		return files.filter((_, index) => !values[index]);
	}

	async function download(vfs, assets, report, signal) {
		const files = await missing(vfs, assets);
		const total = files.reduce((size, asset) => size + asset.size, 0);
		let completed = 0;
		let storeBytes = false;
		for (const asset of files) {
			signal.throwIfAborted();
			const name = asset.name ?? "ONNX Runtime";
			report(name, completed, total);
			const response = await fetch(asset.url, { signal, credentials: "omit", referrerPolicy: "no-referrer" });
			if (!response.ok || !response.body) throw new Error(`Download failed for ${name} (HTTP ${response.status}).`);
			let size = 0;
			const body = response.body.pipeThrough(new TransformStream({
				transform(chunk, controller) {
					size += chunk.byteLength;
					if (size > asset.size) throw new Error(`Unexpected download size for ${name}.`);
					controller.enqueue(chunk);
					report(name, completed + size, total);
				}
			}));
			const type = asset.name?.endsWith(".json") ? "application/json" : "application/octet-stream";
			// Chromium can fail to spool a gigabyte-sized response directly into a Blob.
			// Verify the bytes first, then create the Blob for IndexedDB.
			const bytes = await new Response(body).arrayBuffer();
			signal.throwIfAborted();
			if (size !== asset.size) throw new Error(`Incomplete download for ${name}.`);
			if (asset.digest) {
				const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
				const digest = Array.from(hash, byte => byte.toString(16).padStart(2, "0")).join("");
				if (digest !== asset.digest) throw new Error(`Integrity check failed for ${name}.`);
			}
			signal.throwIfAborted();
			await vfs.fileSystem.mkdir(asset.path.slice(0, asset.path.lastIndexOf("/")), { recursive: true });
			signal.throwIfAborted();
			if (!storeBytes) {
				try { await vfs.put(asset.path, new Blob([bytes], { type })); }
				catch (error) {
					// Some WebKit contexts cannot persist Blob data in IndexedDB.
					if (error?.name !== "UnknownError") throw error;
					storeBytes = true;
				}
			}
			if (storeBytes) {
				signal.throwIfAborted();
				await vfs.put(asset.path, new Uint8Array(bytes));
			}
			completed += size;
		}
	}

	function loadModules() {
		moduleRequest ??= new Promise((resolve, reject) => {
			const script = document.createElement("script");
			script.src = bundle.href;
			script.onload = () => {
				script.remove();
				if (globalThis.susiTransformersModules) resolve(globalThis.susiTransformersModules);
				else reject(new Error("Transformers.js did not initialize."));
			};
			script.onerror = () => {
				script.remove();
				reject(new Error("Could not load Transformers.js."));
			};
			document.head.append(script);
		}).catch(error => { moduleRequest = undefined; throw error; });
		return moduleRequest;
	}

	function speechAssets(files, device) {
		return [...(device === "wasm" ? cpuRuntime : [runtime]), ...files];
	}

	async function missingSpeechAssets(vfs, files, device, allowSharedRuntime) {
		const needed = await missing(vfs, speechAssets(files, device));
		// Previously installed WASM speech models use the shared WebGPU runtime.
		if (allowSharedRuntime && device === "wasm" && needed.some(file => cpuRuntime.includes(file)) &&
			await stored(vfs, runtime)) return needed.filter(file => !cpuRuntime.includes(file));
		return needed;
	}

	async function readSpeechRuntime(vfs, device) {
		const runtimeFiles = device === "wasm" ? cpuRuntime : [runtime];
		const [modules, [wasm, factory]] = await Promise.all([loadModules(), read(vfs, runtimeFiles)]);
		if (device !== "wasm") return { modules, wasm };
		if (wasm && factory) return { modules: { ...modules, factory: new Blob([factory], { type: "text/javascript" }) }, wasm };
		const [shared] = await read(vfs, [runtime]);
		return { modules, wasm: shared };
	}

	// Only a real speech request reaches this point. A warm worker needs no storage reads.
	async function loadSpeechModel(vfs, files, device, label, report, signal) {
		const loading = `Loading ${label} with ${device.toUpperCase()}…`;
		report(loading);
		let [runtime, weights] = await Promise.all([
			transformerModelAssets.readSpeechRuntime(vfs, device), transformerModelAssets.read(vfs, files)
		]);
		signal.throwIfAborted();
		const missing = files.filter((file, index) => !weights[index]);
		if (!runtime.wasm || missing.length) {
			let lastPercent;
			await download(vfs, runtime.wasm ? missing : speechAssets(missing, device), (_, loaded, total) => {
				const percent = Math.floor(100 * loaded / total);
				if (percent === lastPercent) return;
				lastPercent = percent;
				report(`Downloading ${label} · ${percent}% of ${Math.ceil(total / 1048576)} MiB…`, loaded, total);
			}, signal);
			signal.throwIfAborted();
			report(loading);
			if (!runtime.wasm) runtime = await transformerModelAssets.readSpeechRuntime(vfs, device);
			const downloaded = await transformerModelAssets.read(vfs, missing);
			weights = weights.map(file => file ?? downloaded.shift());
			signal.throwIfAborted();
			if (!runtime.wasm || weights.some(file => !file)) throw new Error(`Could not open ${label}. Check browser storage and retry.`);
		}
		return { ...runtime, files: Object.fromEntries(files.map(({ name }, index) => [name, weights[index]])) };
	}

	function wasmThreadCounts(device) {
		if (device !== "wasm" || !globalThis.crossOriginIsolated || typeof SharedArrayBuffer !== "function") return [1];
		const cores = navigator.hardwareConcurrency;
		// ONNX Runtime's automatic setting caps the pool at four. The count includes the inference worker.
		return Number.isSafeInteger(cores) && cores > 1 ? [cores, 1] : [1];
	}

	async function speechWorkerRequest(worker, data, signal, report, transfer = []) {
		let abort;
		try {
			return await new Promise((resolve, reject) => {
				signal.throwIfAborted();
				abort = () => reject(signal.reason);
				signal.addEventListener("abort", abort, { once: true });
				worker.onerror = event => {
					event.preventDefault();
					reject(new Error(event.message || "The speech worker could not start."));
				};
				worker.onmessageerror = () => reject(new Error("Could not read the speech worker response."));
				worker.onmessage = ({ data }) => {
					if (data.error) reject(new Error(data.error));
					else if (data.stage || data.progress) {
						try { report(data); } catch (error) { reject(error); }
					} else resolve(data);
				};
				worker.postMessage(data, transfer);
			});
		} finally {
			signal.removeEventListener("abort", abort);
			worker.onmessage = worker.onmessageerror = worker.onerror = null;
		}
	}

	async function startSpeechWorker(runWorker, setup, signal, report) {
		const url = URL.createObjectURL(new Blob([`(${runWorker})();`], { type: "text/javascript" }));
		try {
			for (const wasmThreads of wasmThreadCounts(setup.device)) {
				signal.throwIfAborted();
				const worker = new Worker(url);
				try {
					await speechWorkerRequest(worker, { ...setup, wasmThreads }, signal, report);
					signal.throwIfAborted();
					return worker;
				} catch (error) {
					worker.terminate();
					signal.throwIfAborted();
					if (wasmThreads === 1) throw error;
					report({ stage: "Retrying speech model setup with one WASM thread…" });
				}
			}
		} finally { URL.revokeObjectURL(url); }
	}

	return { runtime, cpuRuntime, read, missing, download, loadModules, wasmThreadCounts,
		speechAssets, missingSpeechAssets, readSpeechRuntime, loadSpeechModel, startSpeechWorker, speechWorkerRequest };
})();
