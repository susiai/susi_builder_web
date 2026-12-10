"use strict";

(() => {
	const get = id => document.getElementById(id);
	const formatMiB = bytes => `${(bytes / 1048576).toFixed(1)} MiB`;

	detectSpeechWebGPU().then(available => {
		void initSpeechToText(available);
		void initSpeechOutput(available);
	});

	function notice(element, message, error = false) {
		if (element.textContent !== message) element.textContent = message;
		element.toggleAttribute("data-error", error);
	}

	function speechForm(prefix, submitName, offLabel) {
		const field = name => get(`${prefix}-${name}`);
		const form = field("form");
		const method = form.elements[`${prefix}-provider`];
		const provider = field("provider-options");
		const browserSettings = field("browser-settings"), apiSettings = field("api-settings");
		const systemSettings = field("system-settings");
		const submit = field(submitName), cancel = field("cancel"), progress = field("progress"), status = field("status");
		const showStatus = (message, error) => notice(status, message, error);
		const testForm = field("test-form"), testInput = field("test-input"), testStatus = field("test-status");
		const runTest = field("test-run"), stopTest = field("test-stop");
		const systemAvailable = prefix === "speech" ? Boolean(stt.systemRecognizer()) : tts.systemAvailable();
		let testController;

		function renderProvider(savedProvider, { locked, downloading, checking = false }) {
			const local = method.value === "browser";
			const api = method.value === "api";
			const system = method.value === "system";
			testForm.hidden = method.value === "off";
			stopTest.hidden = !testController;
			locked ||= Boolean(testController);
			runTest.disabled = testInput.disabled = locked || (local && checking) || testForm.hidden || (system && !systemAvailable);
			provider.disabled = locked;
			browserSettings.hidden = !local;
			browserSettings.disabled = locked || !local || checking;
			apiSettings.hidden = !api;
			apiSettings.disabled = locked || !api;
			if (systemSettings) {
				systemSettings.hidden = !system;
				systemSettings.disabled = locked || !system || !systemAvailable;
			}
			cancel.hidden = progress.hidden = !local || !downloading;
			submit.hidden = method.value === "off" && savedProvider === "off";
			submit.disabled = locked || submit.hidden || (system && !systemAvailable);
			if (!local) {
				submit.textContent = api ? "Save API settings" : system ? (prefix === "speech" ? "Save recognition settings" : "Save system voice") : offLabel;
			}
			return local && !testController;
		}

		function bindApiPresets(service, brainPath) {
			const presets = {
				openai: service.apiDefaults,
				"susi-brain": { endpoint: "http://127.0.0.1:8042/v1/" + brainPath, model: "small" }
			};
			for (const [id, preset] of Object.entries(presets)) {
				field("api-" + id).addEventListener("click", () => {
					field("api-endpoint").value = preset.endpoint;
					field("api-model").value = preset.model;
					if (preset.voice) field("api-voice").value = preset.voice;
					field("api-key").value = service.readApiKey(preset.endpoint);
					showStatus("");
					notice(testStatus, "");
				});
			}
		}

		function bindTest(render, run, release) {
			const report = message => notice(testStatus, message);
			form.addEventListener("input", () => report(""));
			testInput.addEventListener("input", () => report(""));
			stopTest.addEventListener("click", () => testController?.abort());
			window.addEventListener("pagehide", () => testController?.abort());
			testForm.addEventListener("submit", async event => {
				event.preventDefault();
				if (runTest.disabled || !form.reportValidity()) return;
				const controller = testController = new AbortController();
				render();
				report("Starting test…");
				try {
					const result = await run(controller.signal, report);
					controller.signal.throwIfAborted();
					report(result);
				} catch (error) {
					if (controller.signal.aborted) report("Test stopped.");
					else notice(testStatus, error.message || String(error), true);
				} finally {
					release?.();
					testController = undefined;
					render();
				}
			});
		}

		function reportDownload(name, loaded, total) {
			progress.max = total;
			progress.value = loaded;
			showStatus(`Downloading ${name}…`);
		}

		return { field, form, method, provider, submit, cancel, progress, renderProvider, showStatus, reportDownload,
			bindApiPresets, bindTest, testInput };
	}

	async function detectSpeechWebGPU() {
		try {
			const adapter = await navigator.gpu?.requestAdapter();
			if (!adapter) return false;
			const device = await adapter.requestDevice();
			device.destroy();
			return true;
		} catch { return false; }
	}

	function selectSpeechDevice(select, saved, webgpuAvailable) {
		select.querySelector('option[value="webgpu"]').disabled = !webgpuAvailable;
		select.value = webgpuAvailable && saved !== "wasm" ? "webgpu" : "wasm";
	}

	async function checkSpeechDevice(device) {
		if (device === "webgpu" && !await detectSpeechWebGPU()) {
			throw new Error("Could not open a WebGPU device. Select a model that supports WASM to run on the CPU.");
		}
	}

	function wasmThreadInfo() {
		const [threads] = transformerModelAssets.wasmThreadCounts("wasm");
		return threads === 1 ? " This page can request one WASM thread." :
			` This page can request all ${threads} WASM threads.`;
	}

	function loadTranscriptionSample() {
		return new Promise((resolve, reject) => {
			// A classic script can supply the WAV from file:// as well as over HTTP.
			const script = document.createElement("script");
			script.src = "voices/transcription-sample.js";
			script.onload = () => {
				script.remove();
				if (script.sample instanceof File) resolve(script.sample);
				else reject(new Error("Could not read the speech test sample. Choose an audio file to retry."));
			};
			script.onerror = () => {
				script.remove();
				reject(new Error("Could not load the speech test sample. Choose an audio file to retry."));
			};
			document.head.append(script);
		});
	}

	async function initSpeechToText(webgpuAvailable) {
		const { field, form, method, provider, submit: download, cancel, progress, renderProvider, showStatus, reportDownload, bindApiPresets, bindTest, testInput } =
			speechForm("speech", "download", "Turn off speech to text");
		const model = field("model"), device = field("device"), language = field("language");
		const info = field("model-info"), filePermission = field("file-permission");
		const endpoint = field("api-endpoint"), apiModel = field("api-model"), apiKey = field("api-key");
		let vfs;
		let active;
		let savedProvider = "off";
		let files;
		let operation;
		let request = 0;
		let modelChanged = false;
		let preferredDevice = "wasm";
		let preferredLanguage = "auto";

		const languageNames = new Intl.DisplayNames("en", { type: "language" });
		const languageOptions = [...stt.languages].map(code => new Option(languageNames.of(code), code));
		for (const option of languageOptions.sort((a, b) => a.text.localeCompare(b.text, "en"))) language.add(option);

		const systemLanguage = field("system-language");
		systemLanguage.options[0].text = "Browser language (" + navigator.language + ")";
		for (const option of languageOptions) systemLanguage.add(option.cloneNode(true));
		const available = Boolean(stt.systemRecognizer());
		provider.querySelector('[value="system"]').disabled = !available;
		field("system-support").hidden = available;

		const selection = () => stt.models.find(item => item.id === model.value);
		testInput.accept = stt.audioAccept;
		bindTest(render, async (signal, report) => {
			if (method.value === "system" && !testInput.files.length) {
				report("Say a short phrase, then pause.");
				const transcript = await stt.recognizeOnce(systemLanguage.value || navigator.language, signal, recognition => {
					recognition.continuous = false;
					recognition.start();
				});
				return "Transcript: " + transcript;
			}
			const settings = method.value === "system" ? { provider: "system", language: systemLanguage.value || navigator.language } :
				method.value === "api" ? stt.apiFormSettings(endpoint.value, apiModel.value, apiKey.value) :
				{ provider: "browser", model: selection(), device: device.value, language: language.value };
			const audio = testInput.files[0] || await loadTranscriptionSample();
			const transcript = await stt.transcribe(vfs, settings, audio, report, signal);
			return "Transcript: " + transcript;
		}, stt.close);

		function render() {
			const system = method.value === "system";
			field("test-help").hidden = system;
			field("system-test-help").hidden = !system;
			field("test-run").textContent = system && !testInput.files.length ? "Test microphone" : "Test transcription";
			filePermission.hidden = location.protocol !== "file:" || method.value === "off";
			const locked = !vfs || Boolean(operation);
			if (!renderProvider(savedProvider, { locked, downloading: operation && files?.length })) return;
			const selected = selection();
			model.disabled = Boolean(operation);
			device.value = selected?.webgpuOnly ? "webgpu" : preferredDevice;
			device.disabled = !vfs || Boolean(operation) || Boolean(selected?.webgpuOnly);
			language.disabled = !vfs || Boolean(operation) || Boolean(selected?.englishOnly);
			language.value = selected?.englishOnly ? "en" : preferredLanguage;
			download.disabled = locked || !files || (selected?.webgpuOnly && !webgpuAvailable);
			download.textContent = files?.length === 0 ? "Apply settings" : "Download & apply";
			if (!selected || !files) {
				info.textContent = selected ? "Checking model files…" : "";
				return;
			}
			const size = formatMiB(files.reduce((size, file) => size + file.size, 0));
			const detail = files.length ? `${size} to download, including any missing runtime files.` : "Downloaded.";
			const localActive = active?.provider === "browser" ? active : undefined;
			const activeLanguage = localActive?.language === "auto" ? "Auto-detect" :
				localActive && languageNames.of(localActive.language);
			const selectedLabel = localActive ?
				` In use: ${localActive.model.label} (${localActive.device.toUpperCase()}) · ${activeLanguage}.` : "";
			const deviceDetail = !webgpuAvailable && selected.webgpuOnly ? " This model requires WebGPU. Choose a smaller Whisper model to use WASM." : "";
			info.textContent = detail + selectedLabel + (device.value === "wasm" ? wasmThreadInfo() : deviceDetail);
		}

		async function refresh() {
			if (!vfs || operation) return;
			const id = ++request;
			const selected = selection();
			files = undefined;
			render();
			if (method.value !== "browser" || !selected) return;
			try {
				const [next, missing] = await Promise.all([
					savedProvider === "browser" ? stt.activeSettings(vfs) : undefined,
					stt.missingAssets(vfs, selected, device.value)
				]);
				if (id !== request) return;
				active = next;
				files = missing;
			} catch (error) {
				if (id === request) showStatus(error.message || String(error), true);
			} finally {
				if (id === request) render();
			}
		}

		provider.addEventListener("change", () => {
			showStatus("");
			refresh();
		});
		testInput.addEventListener("change", render);
		endpoint.addEventListener("input", () => { apiKey.value = ""; });
		bindApiPresets(stt, "audio/transcriptions");

		model.addEventListener("change", () => {
			modelChanged = true;
			showStatus("");
			refresh();
		});
		device.addEventListener("change", () => {
			preferredDevice = device.value;
			showStatus("");
			refresh();
		});
		language.addEventListener("change", () => {
			preferredLanguage = language.value;
			showStatus("");
		});
		cancel.addEventListener("click", () => operation?.abort());
		window.addEventListener("pagehide", () => operation?.abort());
		window.addEventListener("focus", refresh);
		form.addEventListener("submit", async event => {
			event.preventDefault();
			if (download.disabled) return;
			const mode = method.value;
			const backend = device.value;
			const controller = operation = new AbortController();
			showStatus("");
			progress.removeAttribute("value");
			render();
			try {
				if (mode === "system") {
					if (!await stt.saveSettings({ provider: "system", systemLanguage: systemLanguage.value })) throw new Error("Could not save system speech recognition.");
					savedProvider = mode;
					showStatus("System speech recognition saved.");
					return;
				}
				if (mode === "off") {
					if (!await stt.saveSettings({ provider: "off" })) throw new Error("Could not turn off speech to text.");
					active = undefined;
					savedProvider = "off";
					showStatus("Speech to text is off.");
					return;
				}
				if (mode === "api") {
					await stt.saveApiSettings(endpoint.value, apiModel.value, apiKey.value);
					savedProvider = "api";
					showStatus("Transcription API settings saved.");
					return;
				}
				const selected = selection();
				const settings = { provider: "browser", model: selected.id, device: backend };
				if (!selected.englishOnly) settings.language = preferredLanguage;
				await checkSpeechDevice(backend);
				await stt.download(vfs, selected, reportDownload, controller.signal, backend);
				controller.signal.throwIfAborted();
				if (!await stt.saveSettings(settings)) {
					throw new Error("The files are downloaded, but the selection could not be saved.");
				}
				savedProvider = "browser";
				showStatus("Speech-to-text settings saved.");
			} catch (error) {
				const canceled = mode === "browser" && controller.signal.aborted;
				showStatus(canceled ? "Download canceled. Select Download to resume." : error.message || String(error), !canceled);
			} finally {
				operation = undefined;
				if (mode === "browser") await refresh();
				else render();
			}
		});

		try {
			const ready = await window.vfsReady;
			const settings = await pageSettings.read("speech");
			savedProvider = stt.providerFor(settings);
			systemLanguage.value = settings.systemLanguage ?? settings.robotMicrophoneLanguage ?? "";
			method.value = savedProvider;
			endpoint.value = settings.apiEndpoint || stt.apiDefaults.endpoint;
			apiModel.value = settings.apiModel || stt.apiDefaults.model;
			apiKey.value = stt.readApiKey(endpoint.value);
			if (stt.languages.has(settings.language)) preferredLanguage = settings.language;
			if (!modelChanged && [...model.options].some(option => option.value === settings.model)) {
				model.value = settings.model;
			}
			selectSpeechDevice(device, settings.device, webgpuAvailable);
			preferredDevice = device.value;
			for (const item of stt.models.filter(item => item.webgpuOnly)) {
				model.querySelector(`option[value="${item.id}"]`).disabled = !webgpuAvailable;
			}
			vfs = ready;
			await refresh();
		} catch (error) { showStatus(error.message || String(error), true); }
	}

	async function initSpeechOutput(webgpuAvailable) {
		const { field, form, method, provider, submit: enable, cancel, progress, renderProvider, showStatus, reportDownload, bindApiPresets, bindTest, testInput } =
			speechForm("speech-output", "enable", "Turn off speech output");
		const language = field("language"), voice = field("voice"), device = field("device");
		const apiEndpoint = field("api-endpoint"), apiModel = field("api-model"), apiVoice = field("api-voice"), apiKey = field("api-key");
		const info = field("info");
		let vfs;
		let saved = { provider: "off" };
		let operation;
		let missing;
		let checking = false;

		for (const [id, name] of Object.entries(tts.languages)) language.add(new Option(name, id));
		for (const [id, name] of Object.entries(tts.voices)) voice.add(new Option(name, id));
		for (const id of tts.apiVoices) apiVoice.add(new Option(id[0].toUpperCase() + id.slice(1), id));
		const browserLanguage = tts.languageCode(navigator.language);
		language.value = Object.hasOwn(tts.languages, browserLanguage) ? browserLanguage : "en";
		const systemLanguage = field("system-language"), systemVoice = field("system-voice");
		function updateSystemVoices(selected = systemVoice.value) {
			const voices = window.speechSynthesis?.getVoices() ?? [];
			const lang = systemLanguage.value || browserLanguage;
			const codes = new Set([lang, ...Object.keys(tts.languages), ...voices.map(voice => tts.languageCode(voice.lang)).filter(Boolean)]);
			systemLanguage.replaceChildren(...Array.from(codes).sort().map(code => new Option(tts.languages[code] || code, code)));
			systemLanguage.value = lang;
			const matching = voices.filter(voice => tts.languageCode(voice.lang) === lang);
			systemVoice.replaceChildren(new Option("Automatic voice for this language", ""),
				...matching.map(voice => new Option(voice.name + " · " + voice.lang, voice.voiceURI)));
			if (selected && !matching.some(voice => voice.voiceURI === selected)) systemVoice.add(new Option("Saved voice (unavailable)", selected));
			systemVoice.value = selected;
			field("system-info").textContent = !tts.systemAvailable() ? "System speech is unavailable in this browser." :
				voices.length && !matching.length ? "No voice is listed for this language. Install one in your system’s speech settings or choose another speech method." :
				"Voices are supplied by your browser or operating system. Some voices use an online service.";
		}
		systemLanguage.addEventListener("change", () => { updateSystemVoices(""); updateSample(); });
		window.speechSynthesis?.addEventListener("voiceschanged", () => updateSystemVoices());
		function updateSample() {
			const german = "Hallo! Dies ist ein Sprachtest.";
			if (![testInput.defaultValue, german].includes(testInput.value)) return;
			const lang = method.value === "system" ? systemLanguage.value : method.value === "browser" ? language.value : "";
			testInput.value = lang === "de" ? german : testInput.defaultValue;
		}
		language.addEventListener("change", updateSample);
		function systemSelection() { return { provider: "system", language: systemLanguage.value, voice: systemVoice.value }; }
		bindTest(render, async (signal, report) => {
			const text = testInput.value.trim();
			if (!text) throw new Error("Enter some text to read aloud.");
			const settings = method.value === "api" ? tts.apiFormSettings(apiEndpoint.value, apiModel.value, apiVoice.value, apiKey.value) :
				method.value === "system" ? systemSelection() : { provider: "browser", device: device.value, language: language.value, voice: voice.value };
			await tts.play(vfs, settings, text, signal, report);
			return "Speech output test finished.";
		});
		window.addEventListener("pagehide", tts.close);

		function render() {
			const locked = !vfs || Boolean(operation);
			if (!renderProvider(saved.provider, { locked, downloading: operation && missing?.length, checking })) return;
			enable.disabled = locked || checking || !missing;
			field("test-run").disabled ||= !missing || missing.length > 0;
			enable.textContent = missing?.length === 0 ? "Apply settings" : "Download & enable";
			if (!missing || checking) { info.textContent = checking ? "Checking Chatterbox files…" : ""; return; }
			const bytes = missing.reduce((total, asset) => total + asset.size, 0);
			const download = bytes ? `${formatMiB(bytes)} to download.` : "Model downloaded.";
			const active = !missing.length && saved.provider === "browser" && tts.validSettings(saved);
			const selected = active ? ` Saved voice: ${tts.voices[saved.voice ?? "default"]} · ` +
				`${tts.languages[saved.language]} · ${saved.device.toUpperCase()}.` : "";
			const backend = device.value === "wasm" ? wasmThreadInfo() + " WASM synthesis can take several minutes on the CPU." : "";
			info.textContent = download + selected + backend;
		}

		async function checkLocalAssets() {
			if (!vfs || checking || method.value !== "browser") return;
			checking = true;
			render();
			try { missing = await tts.missingAssets(vfs, device.value); }
			catch (error) {
				missing = undefined;
				if (method.value === "browser") showStatus(error.message || String(error), true);
			} finally {
				checking = false;
				render();
			}
		}

		provider.addEventListener("change", () => {
			if (method.value !== "browser") tts.close();
			updateSample();
			showStatus("");
			render();
			checkLocalAssets();
		});
		apiEndpoint.addEventListener("input", () => {
			apiKey.value = "";
			showStatus("");
		});
		bindApiPresets(tts, "realtime");
		device.addEventListener("change", checkLocalAssets);
		cancel.addEventListener("click", () => operation?.abort());
		window.addEventListener("pagehide", () => operation?.abort());
		form.addEventListener("submit", async event => {
			event.preventDefault();
			if (enable.disabled) return;
			const mode = method.value;
			const controller = operation = new AbortController();
			progress.removeAttribute("value");
			showStatus("");
			render();
			try {
				if (mode === "off") {
					if (!await pageSettings.save("speechOutput", { provider: "off" })) throw new Error("Could not turn off speech output.");
					saved.provider = "off";
					showStatus("Speech output is off.");
					return;
				}
				if (mode === "system") {
					const selection = systemSelection();
					const settings = { provider: mode, systemLanguage: selection.language, systemVoice: selection.voice };
					if (!await pageSettings.save("speechOutput", settings)) throw new Error("Could not save the system voice.");
					Object.assign(saved, settings);
					showStatus("System voice saved for Chat and robots.");
					return;
				}
				if (mode === "api") {
					const settings = await tts.saveApiSettings(apiEndpoint.value, apiModel.value, apiVoice.value, apiKey.value);
					apiEndpoint.value = settings.endpoint;
					apiModel.value = settings.model;
					saved.provider = "api";
					showStatus("Speech output API settings saved.");
					return;
				}
				const selection = { provider: "browser", language: language.value, voice: voice.value, device: device.value };
				await checkSpeechDevice(selection.device);
				if (missing.length) await tts.download(vfs, reportDownload, controller.signal, selection.device);
				controller.signal.throwIfAborted();
				if (!await pageSettings.save("speechOutput", selection)) throw new Error("Could not save speech output settings.");
				saved = { ...saved, ...selection };
				showStatus("Speech output is ready for Chat and robots.");
			} catch (error) {
				showStatus(controller.signal.aborted ? "Download canceled. Select Download to resume." :
					error.message || String(error), !controller.signal.aborted);
			} finally {
				operation = undefined;
				render();
				if (mode === "browser") await checkLocalAssets();
			}
		});

		try {
			const ready = await window.vfsReady;
			saved = await pageSettings.read("speechOutput");
			saved.provider = tts.outputProvider(saved);
			const preferredLanguage = saved.systemLanguage || saved.language || browserLanguage;
			systemLanguage.add(new Option(preferredLanguage, preferredLanguage));
			systemLanguage.value = preferredLanguage;
			updateSystemVoices(saved.systemVoice || "");
			method.value = saved.provider;
			if (tts.validSettings(saved)) {
				language.value = saved.language;
				voice.value = saved.voice ?? "default";
			}
			selectSpeechDevice(device, saved.device, webgpuAvailable);
			apiEndpoint.value = saved.apiEndpoint || tts.apiDefaults.endpoint;
			apiModel.value = saved.apiModel || tts.apiDefaults.model;
			apiVoice.value = tts.apiVoices.includes(saved.apiVoice) ? saved.apiVoice : tts.apiDefaults.voice;
			apiKey.value = saved.apiRequiresKey === false ? "" : tts.readApiKey(apiEndpoint.value);
			vfs = ready;
			updateSample();
			render();
			if (method.value === "api" && saved.apiRequiresKey !== false && !apiKey.value) {
				showStatus("Enter the API key to enable speech output in this tab.");
			}
			await checkLocalAssets();
		} catch (error) { showStatus(error.message || String(error), true); }
	}
})();
