"use strict";

// The same projection is used by the reply runner, JSON export and the VFS store.
// The VFS adapter adds the timeline title to the first stored message.
const chatTimelineMessages = {
	encode(turns, { includeImages = true } = {}) {
		const messages = turns[0]?.systemMessage ? [turns[0].systemMessage] : [];
		for (const turn of turns) {
			const images = includeImages ? (turn.attachments || []).filter(file => file.imageUrl) : [];
			const content = images.length ? [{ type: "text", text: turn.prompt },
				...images.map(file => ({ type: "image_url", image_url: { url: file.imageUrl } }))] : turn.prompt;
			messages.push({ role: "user", content }, ...turn.messages);
			if (turn.draft) messages.push({ role: "assistant", content: turn.draft });
		}
		return messages;
	},

	decode(messages) {
		if (!Array.isArray(messages)) throw new TypeError("Expected a chat messages array.");
		const turns = [];
		let turn, systemMessage;
		for (const [index, message] of messages.entries()) {
			if (index === 0 && message?.role === "system" && typeof message.content === "string") {
				systemMessage = message;
			} else if (message?.role === "user") {
				let prompt = message.content;
				const attachments = [];
				if (Array.isArray(prompt)) {
					const [text, ...images] = prompt;
					if (text?.type !== "text") throw new TypeError("Invalid chat prompt.");
					prompt = text.text;
					for (const part of images) {
						const url = part.image_url?.url;
						const match = part.type === "image_url" && /^data:(image\/(png|jpeg));base64,/.exec(url);
						if (!match) throw new TypeError("Invalid saved chat image.");
						attachments.push({ name: `Image ${attachments.length + 1}.${match[2]}`, mimeType: match[1], imageUrl: url });
					}
				}
				turn = { prompt, attachments, messages: [], state: "stopped", draft: "", note: "" };
				if (!turns.length && systemMessage) turn.systemMessage = systemMessage;
				turns.push(turn);
			} else if (turn && ["assistant", "tool", "function"].includes(message?.role)) {
				const seed = turn.messages[0]?.tool_calls?.[0];
				if (turn.messages.length === 1 && seed?.function?.name === "read_attachments" &&
					message.role === "tool" && message.tool_call_id === seed.id) {
					// Restore attachment chips and retry input from the actual seeded tool result.
					let files;
					try { files = JSON.parse(message.content); } catch { /* Tool errors remain visible in the conversation. */ }
					if (Array.isArray(files)) turn.attachments.push(...files.filter(file => typeof file?.text === "string" &&
						typeof file.name === "string" && typeof file.mimeType === "string" && !file.imageUrl));
				}
				turn.messages.push(message);
				turn.state = message.role === "assistant" && !message.tool_calls?.length ? "complete" : "stopped";
			} else throw new TypeError("Invalid saved chat message.");
		}
		if (systemMessage && !turns.length) throw new TypeError("Expected a user message.");
		return turns;
	}
};

function createChatTimeline(vfs) {
	const directory = "/Chat/";
	const path = key => directory + key + ".json";
	const timestampPattern = /^\d{4}(?:-\d{2}){5}\.json$/;
	// Filenames store local clock time without an offset. Format those digits without shifting them.
	const creationDateFormat = new Intl.DateTimeFormat(undefined, {
		dateStyle: "medium", timeStyle: "medium", timeZone: "UTC"
	});
	const titles = new Map();
	const historyTexts = new Map();
	const modelPreferences = "chatTimelineModels";
	let chatModels = {};
	let browserTitle;

	function resolveChatModel(config, key) {
		const choice = chatModels[key];
		if (choice?.provider === "api" && choice.host === config.apihost && typeof choice.id === "string" && choice.id.trim()) {
			return { ...config, chatProvider: "api", model: choice.id };
		}
		if (choice?.provider === "browser" && globalThis.llmLocal?.models.some(model => model.device === "webgpu" && model.id === choice.id)) {
			return { ...config, ...llmLocal.localConfig(config), chatProvider: "browser", chatLocalPrimary: choice.id };
		}
		return config;
	}

	async function saveChatModel(key, choice) {
		if (!await pageSettings.save(modelPreferences, { [key]: choice ?? undefined })) throw new Error("Could not save the chat model.");
		if (choice) chatModels[key] = choice;
		else delete chatModels[key];
	}

	function browserChatModels() {
		const browser = globalThis.llmLocal?.models.filter(model => model.device === "webgpu") ?? [];
		return browser.map(model => ({
			label: model.label, choice: { provider: "browser", id: model.id }
		}));
	}

	async function listChatApiModels(config, signal) {
		if (config.chatProvider !== "api" && !config.model) return [];
		const client = llmClient.create({ readApiKey: readLLMApiKey });
		const response = await client.listModels({ baseUrl: config.apihost, signal, timeoutMs: config.requestTimeoutMs });
		const items = response?.data ?? response?.models ?? response;
		if (!Array.isArray(items)) throw new Error("The endpoint did not return a model list.");
		return [...new Set(items.map(item => item?.id || item?.name)
			.filter(id => typeof id === "string" && id.trim()))].sort();
	}

	function indexHistory(key, messages) {
		const texts = [];
		if (Array.isArray(messages)) for (const message of messages) {
			if (message?.role !== "user" && message?.role !== "assistant") continue;
			const { content } = message;
			const text = typeof content === "string" ? content : Array.isArray(content)
				? content.filter(part => part?.type === "text" && typeof part.text === "string").map(part => part.text).join(" ") : "";
			if (!text.trim()) continue;
			const excerpt = text.replace(/\s+/gu, " ").trim();
			texts.push({ excerpt, lower: excerpt.toLowerCase() });
		}
		historyTexts.set(key, texts);
	}

	// An empty string is a title-only match. Undefined means a term was missing from the whole chat.
	function matchHistory(key, terms) {
		const title = (titles.get(key) || key).toLowerCase();
		let missing = terms.filter(term => !title.includes(term));
		let snippet = "";
		for (const { excerpt, lower } of historyTexts.get(key) || []) {
			if (!missing.length) break;
			missing = missing.filter(term => {
				const index = lower.indexOf(term);
				if (index < 0) return true;
				if (!snippet) {
					const start = Math.max(0, index - 35);
					const end = Math.min(excerpt.length, index + Math.max(70, term.length));
					snippet = (start ? "…" : "") + excerpt.slice(start, end) + (end < excerpt.length ? "…" : "");
				}
				return false;
			});
		}
		if (!missing.length) return snippet;
	}

	function addTitle(messages, title) {
		if (title) messages[0] = { ...(messages[0] ?? { role: "system", content: "" }), title };
		return messages;
	}

	// A title may arrive while another turn is streaming or another tab has the chat open.
	// Compare revisions of the messages and carry the latest committed title through every write.
	function readRecord(source) {
		const messages = JSON.parse(source);
		const first = messages?.[0];
		const title = first?.title;
		if (typeof title !== "string") return { content: JSON.stringify(messages), messages };
		delete first.title;
		// Empty chats store their title in a system message until the first prompt is saved.
		if (messages.length === 1 && first.role === "system" && first.content === "") messages.pop();
		return { content: JSON.stringify(messages), messages, title };
	}

	const store = new ConversationStore({
		codec: chatTimelineMessages,
		async read(key) {
			const record = readRecord(await vfs.getasync(path(key)));
			if (record.title) titles.set(key, record.title);
			else titles.delete(key);
			indexHistory(key, record.messages);
			return record.content;
		},
		async replace(key, expected, next) {
			const saved = await vfs.update(path(key), source => {
				const record = source && readRecord(source);
				if (record?.content !== expected) throw Object.assign(new Error("The conversation changed."), { code: "EEXIST" });
				return record.title ? JSON.stringify(addTitle(JSON.parse(next), record.title)) : next;
			});
			indexHistory(key, JSON.parse(saved));
		}
	});

	async function saveTitle(key, title, openingExchange) {
		if (vfs.wasReset || isWorkspaceRecovering()) throw new Error("Chat history is unavailable.");
		const saved = await vfs.update(path(key), source => {
			if (!source) throw new Error("The conversation no longer exists.");
			const record = readRecord(source);
			const [first] = chatTimelineMessages.decode(record.messages);
			if (openingExchange && (record.title || first?.state !== "complete" ||
				first.prompt !== openingExchange.question || first.messages.at(-1)?.content !== openingExchange.answer)) {
				// A manual rename or a retried opening exchange takes precedence.
				return source;
			}
			return JSON.stringify(addTitle(record.messages, title));
		});
		const committed = readRecord(saved).title;
		if (committed) titles.set(key, committed);
		return committed;
	}

	function rename(key, title) {
		const name = title.trim();
		if (!name) throw new Error("Enter a chat name.");
		return saveTitle(key, name);
	}

	async function remove(key) {
		const file = path(key);
		if (!timestampPattern.test(file.slice(directory.length))) throw new Error("Invalid chat filename.");
		if (vfs.wasReset || isWorkspaceRecovering()) throw new Error("Chat history is unavailable.");
		await vfs.rm(file);
		titles.delete(key);
		historyTexts.delete(key);
		if (Object.hasOwn(chatModels, key)) {
			delete chatModels[key];
			await pageSettings.save(modelPreferences, { [key]: undefined });
		}
	}

	async function generateTitle(key, turn, config) {
		if (titles.has(key)) return;
		const question = turn.prompt;
		const answer = turn.messages.at(-1)?.content;
		if (!answer?.trim()) return;
		const client = llmClient.create({ readApiKey: readLLMApiKey });
		const request = client.completeChat({ ...llmClient.requestOptions(config),
			...(config.chatProvider === "browser" && { maxTokens: 48, thinking: false }),
			messages: [{ role: "system", content: config.chatTitlePrompt },
				{ role: "user", content: `Question: ${question}\n\nAnswer: ${answer}` }] });
		if (config.chatProvider === "browser") browserTitle = request;
		let response;
		try { response = await request; }
		finally { if (browserTitle === request) browserTitle = undefined; }
		const title = response.message.content?.trim().split(/\s+/u).slice(0, 5).join(" ");
		if (!title || vfs.wasReset || isWorkspaceRecovering()) return;
		return saveTitle(key, title, { question, answer });
	}

	async function list() {
		return (await vfs.ls(directory)).filter(file => timestampPattern.test(file))
			.sort().reverse().map(file => file.slice(0, -5));
	}

	async function createChatFile(source) {
		for (;;) {
			if (vfs.wasReset || isWorkspaceRecovering()) throw new Error("Chat history is unavailable.");
			const date = new Date();
			const key = [date.getFullYear(), date.getMonth() + 1, date.getDate(), date.getHours(),
				date.getMinutes(), date.getSeconds()].map(n => String(n).padStart(2, "0")).join("-");
			try {
				await vfs.put(path(key), source, { exclusive: true });
				return key;
			} catch (error) {
				if (error.code !== "EEXIST") throw error;
				// Concurrent tabs may claim the same second. Reserve the next actual timestamp.
				await new Promise(resolve => setTimeout(resolve, 1000 - date.getMilliseconds()));
			}
		}
	}

	async function importJSON(source, filename) {
		let record;
		try {
			record = readRecord(source.replace(/^\uFEFF/u, ""));
			const turns = chatTimelineMessages.decode(record.messages);
			ConversationStore.validateTurns(turns);
			if (!turns.length) throw new TypeError("The export contains no messages.");
		} catch (error) {
			throw new Error("Choose a valid JSON export from Chat.", { cause: error });
		}
		const title = record.title?.trim() || filename.replace(/\.json$/iu, "").trim();
		return createChatFile(JSON.stringify(addTitle(record.messages, title)));
	}

	const services = createChatServices(() => vfs);
	return Object.assign(services, {
		store, create: () => createChatFile("[]"), generateTitle, rename, remove, matchHistory,
		resolveChatModel, saveChatModel, browserChatModels, listChatApiModels, importJSON,
		chatModelChoice: (config, key) => resolveChatModel(config, key) === config ? null : chatModels[key],
		exportJSON: (turns, key) => JSON.stringify(addTitle(chatTimelineMessages.encode(turns), titles.get(key)), null, 2),
		async initialize({ createInitialChat = true } = {}) {
			await vfs.mkdir(directory);
			if (createInitialChat && !(await list()).length) await createChatFile("[]");
			chatModels = await pageSettings.read(modelPreferences);
		},
		async listEntries() {
			const paths = await list();
			const listed = new Set(paths);
			for (const key of historyTexts.keys()) if (!listed.has(key)) historyTexts.delete(key);
			await Promise.all(paths.map(async key => {
				try {
					const messages = JSON.parse(await vfs.getasync(path(key)));
					const title = messages?.[0]?.title;
					if (typeof title === "string" && title) titles.set(key, title);
					else titles.delete(key);
					indexHistory(key, messages);
				} catch {
					// Unreadable chats remain selectable by date for recovery.
					titles.delete(key);
					historyTexts.delete(key);
				}
			}));
			return { paths };
		},
		entryTitle: key => titles.get(key) || key,
		entryCreationDate(key) {
			const [year, month, day, hour, minute, second] = key.split("-");
			const date = new Date(`${year}-${month}-${day}T${hour}:${minute}:${second}Z`);
			return Number.isNaN(date.getTime()) ? key : creationDateFormat.format(date);
		},
		readPreferences: () => pageSettings.read("chatTimeline"),
		savePreferences: changes => pageSettings.save("chatTimeline", changes),
		async runReply({ turn, turns, signal, onRound, onToken, onRestart, onMessage }, context) {
			const { config, prepare, onToolStart, onStatus, onProgress } = context;
			// The browser backend owns one inference worker. API requests can overlap freely.
			if (config.chatProvider === "browser" && browserTitle) {
				signal.throwIfAborted();
				await new Promise(resolve => {
					signal.addEventListener("abort", resolve, { once: true });
					browserTitle.then(resolve, resolve).finally(() => signal.removeEventListener("abort", resolve));
				});
				signal.throwIfAborted();
			}
			await Promise.all([prepare(), typeof runAgent === "undefined" && loadBuilderScript("agent-runtime.js")]);
			const saved = await new WorkspaceConfigStore(vfs).read();
			const profile = agentProfiles(saved).chat;
			const settings = agentSettings(saved);
			const enabledTools = agentEnabledTools(profile, settings);
			const attachments = turn.attachments?.filter(file => !file.imageUrl);
			const registry = new WorkstationToolRegistry({ profile, enabledTools, attachments });
			turns[0].systemMessage ??= { role: "system", content: [config.systemprompt, profile.instructions].filter(Boolean).join("\n\n") };
			await seedChatAttachments(attachments, enabledTools, registry, signal, onMessage);
			await runAgent({ client: llmClient.create({ readApiKey: readLLMApiKey }), config, registry,
				messages: chatTimelineMessages.encode(turns, { includeImages: services.supportsImages(config) }),
				tools: registry.listTools(settings.toolDescriptions),
				maxToolCalls: settings.maxToolCalls, signal, onRound, onToken, onRestart, onMessage, onToolStart, onStatus, onProgress });
		}
	});
}

async function mountTimelineChat() {
	const status = document.getElementById("chat-opening");
	try {
		const timeline = createChatTimeline(await window.vfsReady);
		mountChatWorkbench({ workspace: timeline, timeline: true, conversationStore: timeline.store, fixedProfile: "chat" });
		status.remove();
	} catch (error) {
		status.textContent = "Could not open Chat. " + (error.message || error);
	}
}
