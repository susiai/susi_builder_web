"use strict";

async function mountChatModelSettings(container, { readConfig, writeConfig, readKey, writeKey,
	readDefinition = async name => AgentDefinitions.load(await window.vfsReady, name), demo = false } = {}) {
	const get = id => container.querySelector("#" + id);
	function notice(element, message, error = false) {
		if (element.textContent !== message) element.textContent = message;
		element.toggleAttribute("data-error", error);
	}
	const { defaultOllamaPort, apiEnginePorts, hostedApiEndpoints } = llmClient;
	const form = get("llm-config-form");
	const method = form.elements["chat-provider"];
	const providerOptions = get("chat-provider-options").querySelectorAll('input[type="radio"]');
	const apiFields = get("chat-api-settings");
	const engine = get("api-engine"), port = get("api-port");
	const engineInfo = get("api-engine-info");
	const host = get("apihost"), key = get("api-key"), modelID = get("model-id");
	const forgetKey = get("api-key-clear");
	const timeout = get("request-timeout"), thinking = get("thinking");
	const effortField = get("reasoning-effort-field"), effort = get("reasoning-effort");
	const choices = get("model-choices"), modelStatus = get("model-status"), refresh = get("refresh-models");
	const modelList = get("model-list");
	const catalogControls = get("api-catalog-controls"), search = get("model-search"), sort = get("model-sort");
	const matchCount = get("model-match-count");
	const ollamaControls = get("ollama-model-controls"), ollamaStatus = get("ollama-model-status");
	const pullInput = get("ollama-pull-model"), pullSubmit = get("ollama-pull-submit");
	const pullProgress = get("ollama-pull-progress"), pullCancel = get("ollama-pull-cancel");
	const pullBar = pullProgress.querySelector("progress"), pullPercent = get("ollama-pull-percent");
	const deleteControl = get("ollama-delete-control");
	const browserModelInfo = get("browser-model-info");
	const browserModelHelp = get("browser-model-help");
	const ollamaSetup = get("ollama-setup");
	const engineSetups = get("model-panels").querySelectorAll("[data-engine-setup]");
	for (const model of ollamaSetup.querySelectorAll("[data-ollama-model]")) {
		const option = document.createElement("option");
		option.value = model.textContent.trim();
		get("ollama-model-suggestions").append(option);
	}
	let showOllamaGuide = false;
	function openEngineSetup(setup) {
		if (setup === ollamaSetup) setup.open = true;
		setup.querySelector("summary, h3").focus({ preventScroll: true });
		setup.scrollIntoView?.({ block: "nearest" });
	}

	get("open-ollama-guide").addEventListener("click", event => {
		event.preventDefault();
		get("local-engine-guide").hidePopover?.();
		showOllamaGuide = true;
		ollamaSetup.hidden = false;
		openEngineSetup(ollamaSetup);
	});
	for (const link of apiFields.querySelectorAll("[data-engine-setup-link]")) {
		link.addEventListener("click", event => {
			const setup = get(link.hash.slice(1));
			if (setup.hidden) return;
			event.preventDefault();
			link.closest("[popover]").hidePopover?.();
			openEngineSetup(setup);
		});
	}
	const modelLoading = get("models-local-progress");
	const apiSelection = get("api-model-entry");
	const save = get("save-chat-model"), saveStatus = get("chat-model-settings-status");
	const testForm = get("model-test-form"), testPrompt = get("model-test-prompt");
	const testRun = get("model-test-run"), testCancel = get("model-test-cancel");
	const testStatus = get("model-test-status"), testReply = get("model-test-reply");
	const testThinking = new ChatThinking(testReply.parentNode);
	testReply.before(testThinking.details);
	const replyText = testReply.appendChild(document.createTextNode(""));

	const client = llmClient.create();
	const isBrowser = () => method.value === "browser";
	const browserGroups = [
		{ name: "chatLocalPrimary", title: "Primary · WebGPU", models: llmLocal.models.filter(model => model.device === "webgpu") },
		{ name: "chatLocalWebGL2", title: "Second · WebGL2", models: llmLocal.models.filter(model => model.device === "webgl2") },
		{ name: "chatLocalFallback", title: "Third · WASM", models: llmLocal.models.filter(model => model.device === "wasm") }
	];
	let config, operation, modelRequest, localCheck, localStatus;
	let localSelection, apiCatalog = { models: [] };
	let activeEngine = engine.value;
	const apiDrafts = new Map();
	let pendingKeyWrite = Promise.resolve();

	function storeKey(endpoint, value) {
		// Preview apps may write through an asynchronous bridge. Preserve edit order.
		const write = pendingKeyWrite.then(async () => {
			if (await writeKey(endpoint, value) === false) throw new Error("This browser could not update the saved API key.");
		});
		pendingKeyWrite = write.catch(() => {});
		return write;
	}

	function explicitPort(address, value) {
		// URL.port drops explicit ports that match the protocol default.
		return address.port || /^https?:\/\/(?:\[[^\]]+\]|[^:/?#]+):(\d+)(?=[/?#]|$)/i.exec(value)?.[1] || "";
	}

	function endpointAddress() {
		const value = host.value.trim();
		const address = new URL(value);
		const number = Number(port.value);
		if (port.validity.badInput || (port.value && (!Number.isInteger(number) || number < 1 || number > 65535))) {
			throw new Error("Enter a port between 1 and 65535.");
		}
		if (!explicitPort(address, value)) {
			address.port = port.value ? String(number) : engine.value === "ollama" ? defaultOllamaPort : "";
		}
		return address.href;
	}

	function isOllamaEndpoint() {
		if (isBrowser()) return false;
		if (engine.value === "ollama") return true;
		try { return new URL(endpointAddress()).port === defaultOllamaPort; }
		catch { return false; }
	}

	function setEndpointFields(value) {
		const address = new URL(value);
		port.value = explicitPort(address, value) ||
			(engine.value === "ollama" ? (address.protocol === "https:" ? "443" : "80") : "");
		address.port = "";
		host.value = address.href.replace(/\/+$/, "");
	}

	function switchEngine() {
		apiDrafts.set(activeEngine, { host: host.value, port: port.value, model: modelID.value });
		activeEngine = engine.value;
		search.value = "";
		sort.value = "newest";
		const draft = apiDrafts.get(activeEngine);
		const presetPort = apiEnginePorts[activeEngine];
		const endpoint = hostedApiEndpoints[activeEngine];
		host.value = endpoint ?? draft?.host ?? (presetPort ? "http://localhost" : "");
		port.value = draft?.port ?? presetPort ?? "";
		key.value = "";
		modelID.value = draft?.model ?? "";
		loadReasoning();
		loadSelectedApiModels();
	}

	function loadReasoning() {
		let saved;
		if (!isBrowser() && host.value.trim() && modelID.value.trim()) {
			try {
				const target = llmClient.normalizeConfig({ ...config, apihost: endpointAddress(), model: modelID.value.trim() });
				saved = llmClient.modelReasoning(target);
			} catch { /* The endpoint is still being edited. */ }
		}
		thinking.checked = saved === undefined ? config.thinking ?? true : saved !== "none";
		effort.value = thinking.checked && saved ? saved : "low";
	}

	function matchesSavedPair(selection, saved = config) {
		return saved?.chatProvider === "browser" && selection.chatLocalPrimary === saved.chatLocalPrimary &&
			selection.chatLocalWebGL2 === saved.chatLocalWebGL2 && selection.chatLocalFallback === saved.chatLocalFallback;
	}

	function readDraft() {
		const changes = {
			chatProvider: method.value,
			...(isBrowser() && { thinking: thinking.checked }),
			requestTimeoutMs: timeout.valueAsNumber * 1000,
			...(isBrowser() ? localSelection : { chatApiEngine: engine.value, apihost: endpointAddress(), model: modelID.value.trim() })
		};
		const settings = llmClient.normalizeConfig({ ...config, ...changes });
		if (!isBrowser() && settings.model) {
			const reasoning = llmClient.reasoningSetting(settings, thinking.checked ? effort.value : "none");
			Object.assign(changes, reasoning);
			settings.apiReasoningByModel = { ...settings.apiReasoningByModel, ...reasoning.apiReasoningByModel };
		}
		const apiKey = isBrowser() ? undefined : llmClient.validateApiKey(settings.apihost, key.value.trim());
		return { changes, settings, apiKey };
	}

	const workerList = get("worker-models");
	function renderWorker() {
		const worker = llmClient.configuredWorker(config);
		workerList.replaceChildren();
		const models = worker?.models ?? [llmLocal.defaultConfig];
		get("worker-empty").hidden = Boolean(models.length);
		for (const [index, model] of models.entries()) {
			const row = document.createElement("li");
			const card = document.createElement("div");
			card.className = "settings-card";
			const label = document.createElement("span");
			label.className = "worker-model-identity";
			label.id = "worker-model-name-" + index;
			const browser = model.chatProvider === "browser";
			const name = browser ? "Browser · " + model.chatLocalPrimary : model.model;
			const detail = document.createElement("small");
			detail.textContent = browser ? [model.chatLocalWebGL2, model.chatLocalFallback].join(" → ") : model.apihost;
			label.append(name, detail);
			const controls = document.createElement("div");
			controls.className = "worker-model-controls";
			const status = document.createElement("small");
			status.className = "worker-model-status";
			status.textContent = "idle";
			const expertLabel = document.createElement("label");
			expertLabel.className = "worker-expert";
			const expert = document.createElement("input");
			expert.type = "checkbox";
			expert.dataset.action = "expert";
			expert.checked = model.expert === true;
			expert.disabled = demo;
			expert.setAttribute("aria-describedby", label.id);
			expertLabel.append(expert, "Expert");
			controls.append(status, expertLabel);
			row.dataset.key = llmClient.modelKey(model);
			card.append(label, controls);
			row.append(card);
			for (const [action, title, icon] of [["up", "Move up", "↑"], ["down", "Move down", "↓"], ["remove", "Remove", ""]]) {
				const button = action === "remove" ? deleteControl.content.firstElementChild.cloneNode(true) : document.createElement("button");
				button.type = "button";
				if (icon) button.textContent = icon;
				button.dataset.action = action;
				button.title = title + " · " + name + " · " + detail.textContent;
				button.setAttribute("aria-label", button.title);
				button.disabled = demo || (action === "up" && !index) || (action === "down" && index === models.length - 1);
				controls.append(button);
			}
			workerList.append(row);
		}
		void refreshBusy();
	}

	async function refreshBusy() {
		if (!config || document.hidden) return;
		const worker = llmClient.configuredWorker(config);
		if (!worker) return;
		const busy = await llmClient.busyModelKeys(worker);
		if (worker !== llmClient.configuredWorker(config)) return;
		for (const row of workerList.children) row.querySelector(".worker-model-status").textContent = busy.includes(row.dataset.key) ? "busy" : "idle";
	}

	workerList.addEventListener("click", async event => {
		const control = event.target.closest("[data-action]");
		if (!control || operation || demo) return;
		const row = control.closest("li");
		const action = control.dataset.action;
		const edit = { action, key: row.dataset.key };
		if (action === "expert") edit.expert = control.checked;
		if (action === "remove" && !confirm("Remove " + row.querySelector(".worker-model-identity").innerText + " from this worker?")) return;
		operation = { kind: "worker" };
		render();
		try {
			config = await writeConfig({ workerEdit: edit });
			const messages = { remove: "Model removed from the worker.", expert: "Research team selection saved." };
			notice(saveStatus, messages[action] || "Worker order updated.");
		} catch (error) { notice(saveStatus, error.message, true); }
		finally {
			operation = undefined;
			renderWorker();
			render();
			if (action === "expert" && document.activeElement === document.body) {
				workerList.querySelector(`li[data-key="${CSS.escape(edit.key)}"] input`)?.focus({ preventScroll: true });
			}
		}
	});
	if (!demo) {
		window.setInterval(refreshBusy, 750);
		window.addEventListener("focus", async () => {
			const previous = config;
			if (!previous || operation) return;
			try {
				const latest = await readConfig();
				if (config !== previous || operation) return;
				config = latest;
				renderWorker();
			} catch (error) { notice(saveStatus, error.message, true); }
		});
	}

	function render() {
		const local = isBrowser();
		const locked = demo || !config || Boolean(operation);
		for (const expert of workerList.querySelectorAll("input")) expert.disabled = locked;
		const hasHost = Boolean(host.value.trim());
		refresh.toggleAttribute("data-connected", Boolean(apiCatalog.connected));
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
		const hosted = Boolean(hostedApiEndpoints[engine.value]);
		host.readOnly = port.readOnly = hosted;
		key.required = modelID.required = hosted && !local;
		get("api-key-optional").hidden = hosted;
		host.placeholder = presetPort ? "http://localhost" : "https://server.example";
		port.placeholder = presetPort || "Default";
		for (const radio of providerOptions) radio.disabled = locked;
		timeout.disabled = locked;
		thinking.disabled = locked;
		effortField.hidden = local || !thinking.checked;
		effort.disabled = locked || effortField.hidden;
		apiFields.hidden = refresh.hidden = local;
		if (!local && !browserModelInfo.hidden) get("browser-model-guide").hidePopover?.();
		browserModelInfo.hidden = !local;
		browserModelHelp.hidden = !local;
		apiSelection.hidden = local;
		apiFields.disabled = locked || local;
		modelID.disabled = refresh.disabled = key.disabled = forgetKey.disabled = locked || local || !hasHost;
		ollamaControls.hidden = !isOllamaEndpoint();
		pullInput.disabled = locked || !hasHost;
		pullSubmit.disabled = pullInput.disabled || !pullInput.value.trim();
		pullProgress.hidden = operation?.kind !== "ollama-pull";
		choices.inert = locked;
		catalogControls.hidden = local || !apiCatalog.models.length;
		search.disabled = sort.disabled = locked;
		save.disabled = locked || (!local && (!modelID.value.trim() || !hasHost || (hosted && !key.value.trim())));
		testRun.disabled = save.disabled || (!local && !modelID.value.trim());
		testPrompt.readOnly = Boolean(operation);
		testCancel.hidden = operation?.kind !== "test";

		if (local) {
			const hasDraft = config && !matchesSavedPair(localSelection);
			const message = localStatus?.ready ?
				[`${localStatus.label} is ready.`, localStatus.fallbackReason].filter(Boolean).join(" ") :
				localStatus?.message || (hasDraft && !operation ? "Choose Add to worker to use this setup in Chat." :
					localStatus?.pending ? "The model loads on first use." : "");
			notice(modelStatus, message, Boolean(localStatus?.message));
		} else {
			notice(modelStatus, apiCatalog.message || "", apiCatalog.error);
		}
	}

	function visibleApiModels() {
		const terms = search.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
		const matches = apiCatalog.models.filter(model => terms.every(term => model.searchText.includes(term)));
		if (sort.value === "oldest") matches.sort((a, b) => (a.sortTime ?? Infinity) - (b.sortTime ?? Infinity));
		if (sort.value === "id") matches.sort((a, b) => a.id.localeCompare(b.id));
		notice(matchCount, terms.length ? (matches.length ? `${matches.length} of ${apiCatalog.models.length} models` : "No matching models.") : "");
		return matches;
	}

	function renderChoices() {
		const groups = isBrowser() ? browserGroups : [{ name: "model", models: visibleApiModels() }];
		const canDelete = isOllamaEndpoint();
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
				if (canDelete) {
					const remove = deleteControl.content.firstElementChild.cloneNode(true);
					remove.dataset.deleteOllamaModel = model.id;
					remove.title = `Delete ${model.id} from Ollama`;
					remove.setAttribute("aria-label", remove.title);
					row.className = "ollama-model-row";
					row.append(remove);
				}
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
		modelRequest?.abort();
		modelRequest = undefined;
	}

	function showApiList(models, message, { connected = false, error = false } = {}) {
		apiCatalog = { models, message, connected, error };
		renderChoices();
		render();
	}

	function apiRequestOptions(signal) {
		const settings = llmClient.normalizeConfig({
			apihost: endpointAddress(), requestTimeoutMs: timeout.valueAsNumber * 1000
		});
		return { baseUrl: settings.apihost, apiKey: key.value.trim(), signal, timeoutMs: settings.requestTimeoutMs };
	}

	async function loadApiModels({ restoreKey = false } = {}) {
		cancelApiList();
		if (demo || isBrowser()) return;
		if (!host.value.trim()) {
			showApiList([], "Enter an API host to find available models.");
			return;
		}
		const hosted = Boolean(hostedApiEndpoints[engine.value]);
		const request = modelRequest = new AbortController();
		showApiList([], "Checking endpoint…");
		try {
			const options = apiRequestOptions(request.signal);
			if (restoreKey) {
				await pendingKeyWrite;
				const savedKey = await readKey?.(options.baseUrl);
				if (request.signal.aborted) return;
				key.value = options.apiKey = savedKey || "";
				render();
			}
			if (hosted && !options.apiKey) {
				showApiList([], "Enter your " + engine.selectedOptions[0].textContent + " API key to load models.");
				return;
			}
			const response = await client.listModels(options);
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
				const label = typeof model.name === "string" && model.name !== id ? model.name : "";
				const owner = model.owned_by || model.owner;
				const detail = [label && id, owner, hasDate ? date.toLocaleString() : ""]
					.filter(Boolean).join(" · ");
				const searchText = [id, label, owner].filter(Boolean).join(" ").toLowerCase();
				models.set(id, { id, label, detail, searchText, sortTime: hasDate ? date.getTime() : null });
			}
			// Local lists keep undated entries above dated ones and suggest the oldest installed model.
			const undated = hosted ? -Infinity : Infinity;
			const sortedModels = [...models.values()].sort((a, b) => (b.sortTime ?? undated) - (a.sortTime ?? undated));
			if (!modelID.value.trim() && sortedModels.length) {
				if (engine.value === "openrouter") modelID.value = sortedModels[0].id;
				else if (!hosted) modelID.value = sortedModels.at(-1).id;
				if (modelID.value) loadReasoning();
			}
			const emptyMessage = isOllamaEndpoint()
				? "Connected. Download a model to add it to the list."
				: "Connected. No models reported. Enter a model ID to test.";
			showApiList(sortedModels, models.size ?
				`${models.size} model${models.size === 1 ? "" : "s"} available.` + (hosted ? " Choose a model that supports Chat Completions." : "") :
				emptyMessage, { connected: true });
		} catch (error) {
			if (request.signal.aborted) return;
			showApiList([], `Could not load models. ${error.message || error}`, { error: true });
		} finally {
			if (modelRequest === request) modelRequest = undefined;
		}
	}

	function loadSelectedApiModels() {
		const ollama = isOllamaEndpoint();
		if (ollama) ollamaSetup.open = false;
		void loadApiModels({ restoreKey: true });
		if (ollama && modelStatus.getBoundingClientRect().bottom > window.innerHeight) {
			modelList.scrollIntoView?.({ block: "start" });
		}
	}

	function showPullProgress(model, { status, total, completed }) {
		if (Number.isFinite(total) && total > 0) {
			const bytes = Number.isFinite(completed) ? completed : 0;
			pullBar.value = Math.max(0, Math.min(100, 100 * bytes / total));
			pullPercent.textContent = `${Math.floor(pullBar.value)}% of current layer`;
			notice(ollamaStatus, `Downloading ${model}…`);
		} else {
			pullBar.removeAttribute("value");
			pullPercent.textContent = "";
			notice(ollamaStatus, `${model} · ${status}`);
		}
	}

	async function updateOllamaModel(model, pull = false) {
		if (demo || !config || operation || !model || !isOllamaEndpoint() || !host.value.trim()) return;
		const controller = new AbortController();
		operation = { kind: pull ? "ollama-pull" : "ollama-delete", controller };
		if (pull) showPullProgress(model, { status: "Starting download…" });
		else notice(ollamaStatus, `Deleting ${model}…`);
		render();
		try {
			const options = { ...apiRequestOptions(controller.signal), model };
			if (pull) {
				await client.ollamaPull({ ...options, onProgress: update => showPullProgress(model, update) });
				pullInput.value = "";
				notice(ollamaStatus, `Downloaded ${model}.`);
			} else {
				await client.ollamaDelete(options);
				if (modelID.value.trim() === model) modelID.value = "";
				const wasDefault = config.chatProvider === "api" && config.apihost === options.baseUrl && config.model === model;
				notice(ollamaStatus, `Deleted ${model}.${wasDefault ? " Choose a new default model for Chat." : ""}`);
			}
		} catch (error) {
			notice(ollamaStatus, controller.signal.aborted ? "Download cancelled." :
				`Could not ${pull ? "download" : "delete"} ${model}. ${error.message || error}`, !controller.signal.aborted);
		} finally {
			operation = undefined;
			render();
			if (!controller.signal.aborted) void loadApiModels();
		}
	}

	get("ollama-pull-form").addEventListener("submit", event => {
		event.preventDefault();
		void updateOllamaModel(pullInput.value.trim(), true);
	});
	pullCancel.addEventListener("click", () => {
		if (operation?.kind === "ollama-pull") operation.controller.abort();
	});

	function clearTest() {
		testThinking.replace("");
		notice(testStatus, "");
		replyText.data = "";
		testReply.hidden = true;
	}

	function chooseModel(input) {
		if (demo || operation) return;
		if (isBrowser()) {
			localSelection[input.name] = input.value;
			stopLocalModel();
		} else if (modelID.value.trim() !== input.value) {
			modelID.value = input.value;
			loadReasoning();
		}
		render();
	}

	choices.addEventListener("click", ({ target }) => {
		const remove = target.closest("[data-delete-ollama-model]");
		if (remove) void updateOllamaModel(remove.dataset.deleteOllamaModel);
	});

	search.addEventListener("keydown", event => {
		if (event.key === "Enter") event.preventDefault();
	});
	form.addEventListener("input", event => {
		const input = event.target;
		if (input === search || input === sort) {
			renderChoices();
			choices.scrollTop = 0;
			return;
		}
		if (input === pullInput) {
			render();
			return;
		}
		notice(saveStatus, "");
		clearTest();
		if (input.name === "chat-provider") {
			showOllamaGuide = false;
			notice(ollamaStatus, "");
			loadReasoning();
			if (isBrowser()) {
				cancelApiList();
				renderChoices();
				void checkLocal();
			} else {
				stopLocalModel();
				loadSelectedApiModels();
			}
		} else if (input === engine) {
			showOllamaGuide = false;
			notice(ollamaStatus, "");
			switchEngine();
		} else if (input === host || input === port || input === key) {
			notice(ollamaStatus, "");
			if (input === key) {
				try {
					const endpoint = llmClient.normalizeConfig({ apihost: endpointAddress() }).apihost;
					const value = llmClient.validateApiKey(endpoint, key.value.trim());
					void storeKey(endpoint, value).catch(error => notice(saveStatus, error.message, true));
				} catch (error) { notice(saveStatus, error.message, true); }
			} else {
				key.value = modelID.value = "";
				loadReasoning();
			}
			void loadApiModels({ restoreKey: input !== key });
		} else if (input === modelID) {
			loadReasoning();
			for (const radio of choices.querySelectorAll("input")) radio.checked = radio.value === modelID.value.trim();
		} else if (choices.contains(input) && input.checked) {
			chooseModel(input);
			return;
		}
		render();
	});
	engine.addEventListener("reselect", () => {
		if (isOllamaEndpoint()) loadSelectedApiModels();
	});
	host.addEventListener("change", () => {
		// A pasted address may already include a port. Show it in the Port field.
		const value = host.value.trim();
		if (URL.canParse(value) && explicitPort(new URL(value), value)) setEndpointFields(value);
	});

	forgetKey.addEventListener("click", async () => {
		try {
			const endpoint = llmClient.normalizeConfig({ apihost: endpointAddress() }).apihost;
			key.value = "";
			clearTest();
			void loadApiModels();
			await storeKey(endpoint, "");
			if (!key.value && !isBrowser() && host.value && apiRequestOptions().baseUrl === endpoint) {
				notice(saveStatus, "Session key removed.");
			}
		} catch (error) { notice(saveStatus, error.message, true); }
	});
	refresh.addEventListener("click", loadApiModels);

	async function saveSettings() {
		if (save.disabled) return;
		const attempt = globalThis.questJournal?.captureAttempt();
		operation = { kind: "save" };
		notice(saveStatus, "Saving…");
		render();
		try {
			const { changes, apiKey } = readDraft();
			config = await writeConfig({ ...changes, workerEdit: { action: "add" } });
			renderWorker();
			if (isBrowser()) {
				cancelLocalCheck();
				llmLocal.requestPrimaryRetry(config.chatLocalPrimary, config.chatLocalFallback, { webgl2Model: config.chatLocalWebGL2, share: true });
			} else {
				setEndpointFields(config.apihost);
				modelID.value = config.model;
				try {
					await storeKey(config.apihost, apiKey);
				}
				catch { notice(saveStatus, "Settings saved. This browser could not store the session key.", true); return; }
			}
			notice(saveStatus, "Model added at the top of the worker.");
			void globalThis.questJournal?.reportAttempt(attempt, "saved", { provider: config.chatProvider, model: config.model, host: config.apihost });
		} catch (error) {
			notice(saveStatus, error.message || String(error), true);
		} finally {
			operation = undefined;
			render();
			void checkLocal();
			if (document.activeElement === document.body && !save.disabled) {
				save.focus({ preventScroll: true });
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
		const attempt = globalThis.questJournal?.captureAttempt();
		operation = { controller, kind: "test" };
		cancelLocalCheck();
		clearTest();
		notice(testStatus, "Waiting for a reply…");
		render();
		try {
			const { settings, apiKey } = readDraft();
			const { chatLocalPrimary, chatLocalWebGL2, chatLocalFallback } = settings;
			if (local) llmLocal.requestPrimaryRetry(chatLocalPrimary, chatLocalFallback, { webgl2Model: chatLocalWebGL2 });
			const inference = llmClient.requestOptions({ ...config, ...settings }, { pin: true });
			if (thinking.checked) testThinking.begin();
			const { model, message, finishReason } = await client.streamChat({
				...inference, apiKey,
				maxTokens: 512,
				messages: (await readDefinition("chat")).messages([{ role: "user", content: text }]),
				signal: controller.signal,
				onStatus: stage => notice(testStatus, stage),
				onProgress(state) {
					localStatus = state.ready ? state : undefined;
					renderModelProgress(modelLoading, state);
					if (state.ready) render();
				},
				onRestart() { clearTest(); if (thinking.checked) testThinking.begin(); },
				onReasoning: chunk => testThinking.append(chunk),
				onToken(token) {
					testThinking.finish();
					if (testReply.hidden) notice(testStatus, "Receiving reply…");
					testReply.hidden = false;
					replyText.appendData(token);
				}
			});
			if (!local && !thinking.checked && inference.apiReasoning?.effort !== "none") {
				config = await readConfig();
				loadReasoning();
				if (thinking.checked) notice(saveStatus, "The endpoint requires thinking. Its reasoning effort was saved for this model.");
			}
			if (!message.content.trim()) throw new Error("The model returned no text.");
			replyText.data = message.content;
			testReply.hidden = false;
			const outcome = finishReason === "length" ? "Test reached the output limit with" : "Test complete with";
			notice(testStatus, `${outcome} ${localStatus?.label || model || settings.model}.`);
			void globalThis.questJournal?.reportAttempt(attempt, "tested", { provider: settings.chatProvider, model: settings.model, host: settings.apihost });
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
			testThinking.finish();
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
		method.value = saved.chatProvider ?? "api";
		localSelection = llmLocal.localConfig(saved);
		for (const { name, models } of browserGroups) {
			if (!models.some(model => model.id === localSelection[name])) localSelection[name] = llmLocal.defaultConfig[name];
		}
		config = saved;
		renderWorker();
		loadReasoning();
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
