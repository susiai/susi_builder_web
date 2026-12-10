"use strict";

function chatTimestamp(date = new Date()) {
	return [date.getFullYear(), date.getMonth() + 1, date.getDate(), date.getHours(),
		date.getMinutes(), date.getSeconds()].map(n => String(n).padStart(2, "0")).join("-");
}

function visualReadingCaption(reading) {
	const threshold = Number.isFinite(reading.thresholdPercent) ? ` (threshold ${reading.thresholdPercent}%)` : "";
	return `${reading.sensor} · ${reading.capturedAt} · ${reading.text}${threshold}`;
}

// Project the full conversation for storage, export, or an agent with its own system message.
function chatTurnMessages(turns, includeImages, activeTurn) {
	const messages = [];
	for (const turn of turns) {
		const images = includeImages ? (turn.attachments || []).filter(file => file.imageUrl) : [];
		const prompt = turn === activeTurn ? turn.prompt : turn.requestPrompt ?? turn.prompt;
		const texts = [prompt];
		if (turn.sensorReading) texts.push(visualReadingCaption(turn.sensorReading));
		const content = includeImages && (images.length || turn.sensorReading) ? [...texts.map(text => ({ type: "text", text })),
			...images.map(file => ({ type: "image_url", image_url: { url: file.imageUrl } }))] : texts.join("\n\n");
		messages.push({ role: "user", content, ...(turn.sensorReading && { sensorReading: turn.sensorReading }),
			...(turn.requestPrompt !== undefined && { originalPrompt: turn.prompt }) }, ...turn.messages);
		if (turn.draft) messages.push(ConversationStore.draftMessage(turn));
	}
	return messages;
}

async function requestChatTitle(client, options, definition, question, answer, signal) {
	const { message } = await client.completeChat({ ...options, signal,
		cacheConversation: false, maxTokens: 48, browserThinking: false, ...(options.provider === "browser" && { thinking: false }),
		messages: [definition.systemMessage(), { role: "user", content: `Question: ${question}\n\nAnswer: ${answer}` }] });
	return message.content?.trim().split(/\s+/u).slice(0, 5).join(" ");
}

function createChatServices(getVfs, { modelPreferences, readApiKey = readLLMApiKey, followDefaultChanges = false, libraryLinks = true }) {
	const inferenceClient = llmClient.create();
	let chatModels = {};

	function chatModelChoice(config, key) {
		if (config.workers) return null;
		const saved = chatModels[key];
		const choice = followDefaultChanges
			? (saved?.defaultVersion === (config.chatDefaultModelVersion ?? 0) ? saved.choice : undefined)
			: saved;
		if (choice?.provider === "api" && choice.host === config.apihost && typeof choice.id === "string" && choice.id.trim()) {
			return choice;
		}
		if (choice?.provider === "browser" && globalThis.llmLocal?.models.some(model => model.device === "webgpu" && model.id === choice.id)) {
			return choice;
		}
		return null;
	}

	function resolveChatModel(config, key) {
		const choice = chatModelChoice(config, key);
		if (choice?.provider === "api") return { ...config, chatProvider: "api", model: choice.id };
		if (choice?.provider === "browser") {
			return { ...config, ...llmLocal.localConfig(config), chatProvider: "browser", chatLocalPrimary: choice.id };
		}
		return config;
	}

	async function saveChatModel(key, choice, config) {
		if (!choice && !Object.hasOwn(chatModels, key)) return;
		const saved = choice && followDefaultChanges ? { choice, defaultVersion: config?.chatDefaultModelVersion ?? 0 } : choice;
		if (!await pageSettings.save(modelPreferences, { [key]: saved ?? undefined })) throw new Error("Could not save the model selection.");
		if (saved) chatModels[key] = saved;
		else delete chatModels[key];
	}

	function browserChatModels(selectedId) {
		const browser = globalThis.llmLocal?.models.filter(model => model.device === "webgpu" &&
			(model.selectable !== false || model.id === selectedId)) ?? [];
		return browser.map(model => ({ label: model.label, choice: { provider: "browser", id: model.id } }));
	}

	async function listChatApiModels(config, signal) {
		if (config.chatProvider !== "api" && !config.model) return [];
		const apiKey = await readApiKey(config.apihost);
		const response = await inferenceClient.listModels({
			baseUrl: config.apihost, apiKey, signal, timeoutMs: config.requestTimeoutMs
		});
		const items = response?.data ?? response?.models ?? response;
		if (!Array.isArray(items)) throw new Error("The endpoint did not return a model list.");
		return [...new Set(items.map(item => item?.id || item?.name)
			.filter(id => typeof id === "string" && id.trim()))].sort();
	}

	function supportsImages(config) {
		return Boolean(config && inferenceClient.supportsImages(llmClient.requestOptions(config)));
	}

	// Historical skill results store shelf-relative paths. Other Library tools return absolute paths.
	function libraryPage(tool, path) {
		const shelf = { search_skills: "Skills", search_manual: "Manual", search_notebook: "Notebook", search_archive: "Archive" }[tool];
		if (!shelf || typeof path !== "string") return;
		const root = "/Library/" + shelf + "/";
		const file = tool === "search_skills" ? root + path : path;
		if (!file.startsWith(root) || /[\\\x00-\x1f\x7f]/u.test(file) ||
			file.slice(root.length).split("/").some(part => !part || part === "." || part === "..")) return;
		return "library_editor.html?" + new URLSearchParams({ file });
	}

	function watchWorkspace({ onReset, onRecovery, onSpeechChange }) {
		const lifetime = new AbortController();
		const { signal } = lifetime;
		Promise.resolve(window.vfsReady).then(vfs => {
			if (vfs && onSpeechChange) stt.watchSettings(vfs, onSpeechChange, signal);
		}, () => {});
		window.addEventListener("vfs-reset", ({ detail }) => onReset(detail?.cleared), { signal });
		window.addEventListener("storage", event => {
			if (event.key === "webstation.recovery.active" && isWorkspaceRecovering()) onRecovery();
		}, { signal });
		return () => lifetime.abort();
	}

	return {
		notebookContext({ turns, config }, definition) {
			return [definition.systemMessage(), ...chatTurnMessages(turns, supportsImages(config)),
				{ role: "user", content: "Write the notebook entry for this conversation." }];
		},
		libraryPage: libraryLinks ? libraryPage : undefined,
		supportsImages, watchWorkspace, chatModelChoice, resolveChatModel, saveChatModel, browserChatModels, listChatApiModels,
		async loadChatModels() { chatModels = await pageSettings.read(modelPreferences); },
		get ready() { return Boolean(getVfs()); },
		get wasReset() { return Boolean(getVfs()?.wasReset); },
		recovering: isWorkspaceRecovering,
		readModelConfig: () => llmClient.createConfigStore(getVfs()).read(),
		selectModel: config => inferenceClient.selectModel(config),
		onModelStatusChange: listener => inferenceClient.onModelStatusChange(listener),
		readSpeechSettings: () => stt.activeSettings(getVfs()),
		readVoiceSettings: () => tts.activeSettings(getVfs()),
		transcribe: (settings, audio, signal, progress) => stt.transcribeWithProgress(getVfs(), settings, audio, signal, progress),
		playSpeech: (settings, text, signal, status) => tts.play(getVfs(), settings, text, signal, status)
	};
}

function prepareExpertPanelCall(config, enabledTools, prompt) {
	if (!llmClient.hasExpertPanel(config)) throw new Error(llmClient.expertPanelRequirement);
	enabledTools.add("ask_experts");
	return { name: "ask_experts", args: { prompt } };
}

async function seedChatAttachments(textAttachments, enabledTools, registry, signal, onMessage) {
	if (textAttachments?.length && enabledTools.has("read_attachments")) {
		// Seed the tool exchange before the loop sends its first model request.
		const call = { id: "call_" + crypto.randomUUID().replaceAll("-", ""), type: "function",
			function: { name: "read_attachments", arguments: "{}" } };
		const files = await registry.runTool(call, { signal });
		signal.throwIfAborted();
		const result = { role: "tool", tool_call_id: call.id, content: JSON.stringify(files) };
		await onMessage({ role: "assistant", content: "", tool_calls: [call] }, [result]);
	}
}
