"use strict";

async function mountChatModelSettings(container, { readConfig, writeConfig, readKey, writeKey, demo = false } = {}) {
	const get = id => container.querySelector("#" + id);
	function notice(element, message, error = false) {
		if (element.textContent !== message) element.textContent = message;
		element.toggleAttribute("data-error", error);
	}
	const { defaultOllamaPort, apiEnginePorts } = llmClient;
	const form = get("llm-config-form");
	const method = form.elements["chat-provider"];
	const providerOptions = get("chat-provider-options").querySelectorAll('input[type="radio"]');
	const apiFields = get("chat-api-settings");
	const engine = get("api-engine"), port = get("api-port");
	const engineInfo = get("api-engine-info");
	const host = get("apihost"), key = get("api-key"), modelID = get("model-id");
	const forgetKey = get("api-key-clear");
	const timeout = get("request-timeout"), thinking = get("thinking");
	const choices = get("model-choices"), modelStatus = get("model-status"), refresh = get("refresh-models");
	const browserModelInfo = get("browser-model-info");
	const browserModelHelp = get("browser-model-help");
	const ollamaSetup = get("ollama-setup");
	const engineSetups = get("model-panels").querySelectorAll("[data-engine-setup]");
	let showOllamaGuide = false;
	get("open-ollama-guide").addEventListener("click", event => {
		event.preventDefault();
		get("local-engine-guide").hidePopover?.();
		showOllamaGuide = true;
		ollamaSetup.hidden = false;
		ollamaSetup.querySelector("h3").focus({ preventScroll: true });
		ollamaSetup.scrollIntoView?.({ block: "nearest" });
	});
	for (const link of apiFields.querySelectorAll("[data-engine-setup-link]")) {
		link.addEventListener("click", event => {
			const setup = get(link.hash.slice(1));
			if (setup.hidden) return;
			event.preventDefault();
			link.closest("[popover]").hidePopover?.();
			setup.querySelector("h3").focus({ preventScroll: true });
			setup.scrollIntoView?.({ block: "nearest" });
		});
	}
	const modelLoading = get("models-local-progress");
	const apiSelection = get("api-model-entry");
	const save = get("save-chat-model"), saveStatus = get("chat-model-settings-status");
	const testForm = get("model-test-form"), testPrompt = get("model-test-prompt");
	const testRun = get("model-test-run"), testCancel = get("model-test-cancel");
	const testStatus = get("model-test-status"), testReply = get("model-test-reply");
	const replyText = testReply.appendChild(document.createTextNode(""));

	const client = llmClient.create();
	const isBrowser = () => method.value === "browser";
	const browserGroups = [
		{ name: "chatLocalPrimary", title: "Primary · WebGPU", models: llmLocal.models.filter(model => model.device === "webgpu") },
		{ name: "chatLocalWebGL2", title: "Second · WebGL2", models: llmLocal.models.filter(model => model.device === "webgl2") },
		{ name: "chatLocalFallback", title: "Third · WASM", models: llmLocal.models.filter(model => model.device === "wasm") }
	];
	let config, operation, modelRequest, modelTimer, localCheck, localStatus;
	let localSelection, apiCatalog = { models: [] };
	let activeEngine = engine.value;
	const apiDrafts = new Map();

	function endpointAddress() {
		const address = new URL(host.value.trim());
		const number = Number(port.value);
		if (port.validity.badInput || (port.value && (!Number.isInteger(number) || number < 1 || number > 65535))) {
			throw new Error("Enter a port between 1 and 65535.");
		}
		if (!address.port && port.value) address.port = String(number);
		return address.href;
	}

	function setEndpointFields(value) {
		const address = new URL(value);
		port.value = address.port;
		address.port = "";
		host.value = address.href.replace(/\/+$/, "");
	}

	function switchEngine() {
		apiDrafts.set(activeEngine, { host: host.value, port: port.value, key: key.value, model: modelID.value });
		activeEngine = engine.value;
		const draft = apiDrafts.get(activeEngine);
		const presetPort = apiEnginePorts[activeEngine];
		host.value = draft?.host ?? (presetPort ? "http://localhost" : "");
		port.value = draft?.port ?? presetPort ?? "";
		key.value = draft?.key ?? "";
		modelID.value = draft?.model ?? "";
	}

	function matchesSavedPair(selection, saved = config) {
		return saved?.chatProvider === "browser" && selection.chatLocalPrimary === saved.chatLocalPrimary &&
			selection.chatLocalWebGL2 === saved.chatLocalWebGL2 && selection.chatLocalFallback === saved.chatLocalFallback;
	}

	function readDraft({ modelOnly = false } = {}) {
		const changes = {
			chatProvider: method.value,
			...(!modelOnly && {
				thinking: thinking.checked,
				requestTimeoutMs: timeout.valueAsNumber * 1000
			}),
			...(isBrowser() ? localSelection : { chatApiEngine: engine.value, apihost: endpointAddress(), model: modelID.value.trim() })
		};
		const settings = llmClient.normalizeConfig({ ...config, ...changes });
		const apiKey = isBrowser() ? undefined : llmClient.validateApiKey(settings.apihost, key.value.trim());
		return { changes, settings, apiKey };
	}

	function render() {
		const local = isBrowser();
		const locked = demo || !config || Boolean(operation);
		const hasHost = Boolean(host.value.trim());
		const refreshLabel = apiCatalog.connected ? "Refresh list" : "Check connection";
		if (refresh.textContent !== refreshLabel) refresh.textContent = refreshLabel;
		for (const setup of engineSetups) {
			setup.hidden = (local || setup.dataset.engineSetup !== engine.value) && !(setup === ollamaSetup && showOllamaGuide);
		}
		const guide = `${engine.value}-engine-guide`;
		if (engineInfo.getAttribute("interestfor") !== guide) {
			get(engineInfo.getAttribute("interestfor")).hidePopover?.();
			engineInfo.setAttribute("interestfor", guide);
			engineInfo.setAttribute("aria-label", `About ${engine.selectedOptions[0].textContent}`);
		}
		const presetPort = apiEnginePorts[engine.value];
		host.placeholder = presetPort ? "http://localhost" : "https://server.example";
		port.placeholder = presetPort || "Default";
		for (const radio of providerOptions) radio.disabled = locked;
		timeout.disabled = thinking.disabled = locked;
		apiFields.hidden = refresh.hidden = local;
		if (!local && !browserModelInfo.hidden) get("browser-model-guide").hidePopover?.();
		browserModelInfo.hidden = !local;
		browserModelHelp.hidden = !local;
		apiSelection.hidden = local;
		apiFields.disabled = locked || local;
		modelID.disabled = refresh.disabled = key.disabled = forgetKey.disabled = locked || local || !hasHost;
		choices.inert = locked;
		save.disabled = locked || (!local && !hasHost);
		testRun.disabled = save.disabled || (!local && !modelID.value.trim());
		testPrompt.readOnly = Boolean(operation);
		testCancel.hidden = operation?.kind !== "test";

		if (local) {
			const hasDraft = config && !matchesSavedPair(localSelection);
			const message = localStatus?.ready ?
				[`${localStatus.label} is ready.`, localStatus.fallbackReason].filter(Boolean).join(" ") :
				localStatus?.message || (hasDraft && !operation ? "Choose a model or save settings to use this setup in Chat." :
					localStatus?.pending ? "The model loads on first use." : "");
			notice(modelStatus, message, Boolean(localStatus?.message));
		} else {
			notice(modelStatus, apiCatalog.message || "", apiCatalog.error);
		}
	}

	function renderChoices() {
		const groups = isBrowser() ? browserGroups : [{ name: "model", models: apiCatalog.models }];
		choices.replaceChildren();
		choices.hidden = groups.every(group => !group.models.length);
		for (const { name, title, models } of groups) {
			if (!models.length) continue;
			const list = document.createElement("ul");
			const selected = name === "model" ? modelID.value.trim() : localSelection[name];
			for (const model of models) {
				if (model.selectable === false) continue;
				const row = document.createElement("li");
				const label = document.createElement("label");
				const radio = document.createElement("input");
				const text = document.createElement("span");
				radio.type = "radio";
				radio.name = name;
				radio.value = model.id;
				radio.checked = model.id === selected;
				text.textContent = model.label || model.id;
				if (model.detail) {
					const detail = document.createElement("small");
					detail.textContent = model.detail;
					text.append(detail);
				}
				label.append(radio, text);
				row.append(label);
				list.append(row);
			}
			if (title) {
				const fieldset = document.createElement("fieldset");
				const legend = document.createElement("legend");
				legend.textContent = title;
				fieldset.append(legend, list);
				choices.append(fieldset);
			} else choices.append(list);
		}
	}

	async function checkLocal() {
		if (demo || !config || operation || localCheck || !isBrowser() || !matchesSavedPair(localSelection)) return;
		const controller = localCheck = new AbortController();
		try {
			const status = await client.modelStatus(llmClient.requestOptions(config), { signal: controller.signal, prepare: false });
			if (localCheck === controller) localStatus = status;
		} catch (error) {
			if (localCheck === controller) localStatus = { ready: false, message: error.message || String(error) };
		} finally {
			if (localCheck === controller) {
				localCheck = undefined;
				renderModelProgress(modelLoading);
				render();
			}
		}
	}

	function cancelLocalCheck() {
		localCheck?.abort();
		localCheck = localStatus = undefined;
		renderModelProgress(modelLoading);
	}

	function stopLocalModel() {
		cancelLocalCheck();
		llmLocal.close();
	}

	function cancelApiList() {
		clearTimeout(modelTimer);
		modelRequest?.abort();
		modelRequest = undefined;
	}

	function showApiList(models, message, { connected = false, error = false } = {}) {
		apiCatalog = { models, message, connected, error };
		renderChoices();
		render();
	}

	async function loadApiModels() {
		cancelApiList();
		if (demo || isBrowser()) return;
		if (!host.value.trim()) {
			showApiList([], "Enter an API host to find available models.");
			return;
		}
		const request = modelRequest = new AbortController();
		apiCatalog = { models: [], message: "Checking endpoint…", error: false };
		renderChoices();
		render();
		try {
			const settings = llmClient.normalizeConfig({
				apihost: endpointAddress(), requestTimeoutMs: timeout.valueAsNumber * 1000
			});
			const response = await client.listModels({
				baseUrl: settings.apihost, apiKey: key.value.trim(), signal: request.signal, timeoutMs: settings.requestTimeoutMs
			});
			if (request.signal.aborted) return;
			const items = response?.data ?? response?.models ?? response;
			if (!Array.isArray(items)) throw new Error("The endpoint did not return a model list.");
			const models = new Map();
			for (const model of items) {
				const id = model?.id || model?.name;
				if (typeof id !== "string" || !id.trim() || models.has(id)) continue;
				const created = model.created ?? model.created_at;
				const date = new Date(typeof created === "number" && created <= 1000000000000 ? created * 1000 : created ?? NaN);
				const hasDate = Number.isFinite(date.getTime());
				const detail = [model.owned_by || model.owner, hasDate ? date.toLocaleString() : ""]
					.filter(Boolean).join(" · ");
				// Keep undated models above dated ones so the oldest dated model is last.
				models.set(id, { id, detail, sortTime: hasDate ? date.getTime() : Number.MAX_SAFE_INTEGER });
			}
			const sortedModels = [...models.values()].sort((a, b) => b.sortTime - a.sortTime);
			if (!modelID.value.trim() && sortedModels.length) modelID.value = sortedModels.at(-1).id;
			const emptyMessage = engine.value === "ollama"
				? "Connected. Run ollama pull lfm3:1.7b-q4_K_M to add a model, then refresh the list."
				: "Connected. No models reported. Enter a model ID to test.";
			showApiList(sortedModels, models.size ?
				`${models.size} model${models.size === 1 ? "" : "s"} available.` :
				emptyMessage, { connected: true });
			globalThis.questJournal?.signal?.("connected");
		} catch (error) {
			if (request.signal.aborted) return;
			showApiList([], `Could not load models. ${error.message || error}`, { error: true });
		} finally {
			if (modelRequest === request) modelRequest = undefined;
		}
	}

	function clearTest() {
		notice(testStatus, "");
		replyText.data = "";
		testReply.hidden = true;
	}

	function chooseModel(input) {
		if (save.disabled) return;
		if (isBrowser()) {
			localSelection[input.name] = input.value;
			stopLocalModel();
		} else modelID.value = input.value;
		void saveSettings({ modelOnly: true, focus: input });
	}

	choices.addEventListener("click", ({ target }) => {
		if (target.type !== "radio" || !target.checked) return;
		// Selecting the suggested model can leave the checked radio unchanged.
		if (isBrowser() && matchesSavedPair(localSelection)) return;
		const draft = isBrowser() ? localSelection[target.name] : modelID.value.trim();
		if (target.value === draft) chooseModel(target);
	});

	form.addEventListener("input", event => {
		const input = event.target;
		notice(saveStatus, "");
		clearTest();
		if (input.name === "chat-provider") {
			showOllamaGuide = false;
			if (isBrowser()) {
				cancelApiList();
				renderChoices();
				void checkLocal();
			} else {
				stopLocalModel();
				void loadApiModels();
			}
		} else if (input === engine) {
			showOllamaGuide = false;
			switchEngine();
			void loadApiModels();
		} else if (input === host || input === port || input === key) {
			if (input !== key) key.value = modelID.value = "";
			cancelApiList();
			showApiList([], host.value.trim() ? "Checking endpoint…" : "Enter an API host to find available models.");
			modelTimer = setTimeout(loadApiModels, 300);
		} else if (input === modelID) {
			for (const radio of choices.querySelectorAll("input")) radio.checked = radio.value === modelID.value.trim();
		} else if (choices.contains(input) && input.checked) {
			chooseModel(input);
			return;
		}
		render();
	});
	host.addEventListener("change", () => {
		// A pasted address may already include a port. Show it in the Port field.
		if (URL.canParse(host.value.trim()) && new URL(host.value.trim()).port) setEndpointFields(host.value.trim());
		void loadApiModels();
	});
	port.addEventListener("change", loadApiModels);

	forgetKey.addEventListener("click", async () => {
		try {
			if (await writeKey(llmClient.normalizeConfig({ apihost: endpointAddress() }).apihost, "") === false) {
				throw new Error("This browser could not remove the session key.");
			}
			key.value = "";
			clearTest();
			notice(saveStatus, "Session key removed.");
			void loadApiModels();
		} catch (error) { notice(saveStatus, error.message, true); }
	});
	refresh.addEventListener("click", loadApiModels);

	async function saveSettings({ modelOnly = false, focus = save } = {}) {
		if (save.disabled) return;
		operation = { kind: "save" };
		notice(saveStatus, "Saving…");
		render();
		try {
			const { changes, apiKey } = readDraft({ modelOnly });
			config = await writeConfig(changes);
			if (isBrowser()) {
				cancelLocalCheck();
				llmLocal.requestPrimaryRetry(config.chatLocalPrimary, config.chatLocalFallback, { webgl2Model: config.chatLocalWebGL2, share: true });
			} else {
				setEndpointFields(config.apihost);
				modelID.value = config.model;
				try {
					if (await writeKey(config.apihost, apiKey) === false) throw new Error();
				}
				catch { notice(saveStatus, "Settings saved. This browser could not store the session key.", true); return; }
			}
			notice(saveStatus, modelOnly ? "Default chat model saved." : "Chat model settings saved.");
			globalThis.questJournal?.signal?.("saved", { provider: config.chatProvider, model: config.model, host: config.apihost });
		} catch (error) {
			notice(saveStatus, error.message || String(error), true);
		} finally {
			operation = undefined;
			render();
			void checkLocal();
			if (document.activeElement === document.body && !save.disabled) {
				(focus.isConnected ? focus : save).focus({ preventScroll: true });
			}
		}
	}

	form.addEventListener("submit", event => {
		event.preventDefault();
		void saveSettings();
	});

	testForm.addEventListener("submit", async event => {
		event.preventDefault();
		if (testRun.disabled || !form.reportValidity()) return;
		const text = testPrompt.value.trim();
		if (!text) { notice(testStatus, "Enter a test prompt.", true); return; }
		const controller = new AbortController();
		const local = isBrowser();
		operation = { controller, kind: "test" };
		cancelLocalCheck();
		clearTest();
		notice(testStatus, "Waiting for a reply…");
		render();
		try {
			const { settings, apiKey } = readDraft();
			const { chatLocalPrimary, chatLocalWebGL2, chatLocalFallback } = settings;
			if (local) llmLocal.requestPrimaryRetry(chatLocalPrimary, chatLocalFallback, { webgl2Model: chatLocalWebGL2 });
			const { model, message, finishReason } = await client.streamChat({
				...llmClient.requestOptions(settings), apiKey,
				maxTokens: 512,
				messages: [{ role: "user", content: text }],
				signal: controller.signal,
				onStatus: stage => notice(testStatus, stage),
				onProgress(state) {
					localStatus = state.ready ? state : undefined;
					renderModelProgress(modelLoading, state);
					if (state.ready) render();
				},
				onRestart: clearTest,
				onToken(token) {
					if (testReply.hidden) notice(testStatus, "Receiving reply…");
					testReply.hidden = false;
					replyText.appendData(token);
				}
			});
			if (!message.content.trim()) throw new Error("The model returned no text.");
			replyText.data = message.content;
			testReply.hidden = false;
			const outcome = finishReason === "length" ? "Test reached the output limit with" : "Test complete with";
			notice(testStatus, `${outcome} ${localStatus?.label || model || settings.model}.`);
			globalThis.questJournal?.signal?.("tested", { provider: settings.chatProvider, model: settings.model, host: settings.apihost });
			if (local && model === chatLocalPrimary && matchesSavedPair(settings)) {
				const saved = await readConfig().catch(() => null);
				if (!controller.signal.aborted && matchesSavedPair(settings, saved)) {
					llmLocal.requestPrimaryRetry(chatLocalPrimary, chatLocalFallback, { webgl2Model: chatLocalWebGL2, share: true });
				}
			}
		} catch (error) {
			localStatus = undefined;
			const stopped = controller.signal.aborted;
			notice(testStatus, stopped ? "Test stopped." : error.message || String(error), !stopped);
		} finally {
			operation = undefined;
			if (local && controller.signal.aborted) stopLocalModel();
			renderModelProgress(modelLoading);
			render();
			if (!document.hidden && controller.signal.aborted) void checkLocal();
			if (document.activeElement === document.body) testRun.focus({ preventScroll: true });
		}
	});
	testCancel.addEventListener("click", () => operation?.controller?.abort());
	testPrompt.addEventListener("input", clearTest);

	window.addEventListener("pagehide", () => {
		operation?.controller?.abort();
		cancelApiList();
		stopLocalModel();
	});
	window.addEventListener("pageshow", event => {
		if (!event.persisted || !config) return;
		if (isBrowser()) void checkLocal();
		else void loadApiModels();
	});
	window.addEventListener("focus", checkLocal);

	render();
	try {
		const saved = demo ? llmClient.normalizeConfig(llmLocal.defaultConfig) : await readConfig();
		const address = new URL(saved.apihost);
		const localOllama = address.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(address.hostname) &&
			address.port === defaultOllamaPort && address.pathname === "/";
		activeEngine = engine.value = saved.chatApiEngine ?? (localOllama ? "ollama" : "openai-compatible");
		setEndpointFields(saved.apihost);
		key.value = demo ? "" : (await readKey?.(saved.apihost)) || "";
		modelID.value = saved.model;
		timeout.value = (saved.requestTimeoutMs ?? 120000) / 1000;
		thinking.checked = saved.thinking ?? true;
		method.value = saved.chatProvider ?? "api";
		localSelection = llmLocal.localConfig(saved);
		for (const { name, models } of browserGroups) {
			if (!models.some(model => model.id === localSelection[name])) localSelection[name] = llmLocal.defaultConfig[name];
		}
		config = saved;
		notice(saveStatus, demo ? "Create an app to save settings and connect to a model." : "");
		if (demo) {
			renderChoices();
			render();
		} else if (isBrowser()) {
			renderChoices();
			render();
			void checkLocal();
		} else void loadApiModels();
	} catch (error) { notice(saveStatus, error.message || String(error), true); }
}
