"use strict";

// The same projection is used by the reply runner, JSON export and the VFS store.
// The VFS adapter adds the timeline title to the first stored message.
const chatTimelineMessages = {
	encode(turns, { includeImages = true } = {}) {
		const system = turns[0]?.systemMessage;
		const messages = chatTurnMessages(turns, includeImages);
		if (system) messages.unshift(system);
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
					if (message.sensorReading && images[0]?.type === "text") images.shift();
					for (const part of images) {
						const url = part.image_url?.url;
						const match = part.type === "image_url" && /^data:(image\/(png|jpeg));base64,/.exec(url);
						if (!match) throw new TypeError("Invalid saved chat image.");
						attachments.push({ name: `Image ${attachments.length + 1}.${match[2]}`, mimeType: match[1], imageUrl: url });
					}
				}
				turn = { prompt, attachments, messages: [], state: "stopped", draft: "", note: "" };
				if (message.sensorReading) turn.sensorReading = message.sensorReading;
				if (typeof message.originalPrompt === "string") {
					turn.requestPrompt = prompt;
					turn.prompt = message.originalPrompt;
				}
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

function createChatTimeline(vfs, { readApiKey = readLLMApiKey, libraryLinks = true } = {}) {
	const directory = "/Chat/";
	const path = key => directory + key + ".json";
	const timestampPattern = /^\d{4}(?:-\d{2}){5}\.json$/;
	// Filenames store local clock time without an offset. Format those digits without shifting them.
	const creationDateFormat = new Intl.DateTimeFormat(undefined, {
		dateStyle: "medium", timeStyle: "medium", timeZone: "UTC"
	});
	const titles = new Map();
	const historyTexts = new Map();
	let browserTitle;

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
		async replace(key, expected, next, commit = (file, edit) => vfs.update(file, edit)) {
			const saved = await commit(path(key), source => {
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
		await services.saveChatModel(key, null).catch(() => {});
	}

	const inferenceClient = llmClient.create({ readApiKey });

	async function generateTitle(key, turn, config) {
		if (titles.has(key)) return;
		const question = turn.prompt;
		const answer = turn.messages.at(-1)?.content;
		if (!answer?.trim()) return;
		const request = (async () => {
			const definition = await AgentDefinitions.load(vfs, "chat-title");
			return requestChatTitle(inferenceClient, llmClient.requestOptions(config), definition, question, answer);
		})();
		if (config.chatProvider === "browser" && !config.workers) browserTitle = request;
		let title;
		try { title = await request; }
		finally { if (browserTitle === request) browserTitle = undefined; }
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
			const key = chatTimestamp(date);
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

	const services = createChatServices(() => vfs, { modelPreferences: "chatTimelineModels", followDefaultChanges: true, readApiKey, libraryLinks });
	return Object.assign(services, {
		store, create: () => createChatFile("[]"), generateTitle, rename, remove, matchHistory,
		importJSON,
		exportJSON: (turns, key) => JSON.stringify(addTitle(chatTimelineMessages.encode(turns), titles.get(key)), null, 2),
		async initialize({ createInitialChat = true } = {}) {
			await vfs.mkdir(directory);
			if (createInitialChat && !(await list()).length) await createChatFile("[]");
			await services.loadChatModels();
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
		async runReply({ turn, turns, signal, onRound, onToken, onReasoning, onRestart, onMessage }, context) {
			const { config, prepare, onToolStart, onStatus, onProgress, expertPanel = false } = context;
			// Older single-model hosts serialize titles. Configured workers reserve their own slots.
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
			const toolFree = llmClient.requiresToolFreeChat(config);
			const attachments = turn.attachments?.filter(file => !file.imageUrl);
			if (toolFree && attachments?.length && !expertPanel) {
				throw new Error("Choose a model with function tools to read document attachments. GPT-6.2 Sol can read images in Chat Completions.");
			}
			const enabledTools = toolFree ? new Set() : agentEnabledTools(profile, "conversation");
			const initialToolCalls = expertPanel ? [prepareExpertPanelCall(saved, enabledTools, turn.prompt)] : [];
			if (expertPanel && toolFree && attachments?.length && profile.tools.includes("read_attachments")) {
				enabledTools.add("read_attachments");
			}
			const registry = await WorkstationToolRegistry.forProfile({ profile, enabledTools, attachments, libraryVfs: vfs,
				libraryPage: services.libraryPage }, toolFree ? undefined : saved, signal);
			await seedChatAttachments(attachments, enabledTools, registry, signal, onMessage);
			const messages = WorkstationToolRegistry.normalizeMessages(
				chatTurnMessages(turns, services.supportsImages(config), turn));
			await runAgent({ client: inferenceClient, config, registry, profile,
				onSystemMessage(message) {
					turns[0].systemMessage = message;
				},
				messages: toolFree && !expertPanel ? llmClient.withoutFunctionCalls(messages) : messages,
				tools: registry.listTools(settings.toolDescriptions), initialToolCalls,
				maxToolCalls: settings.maxToolCalls, signal, onRound, onToken, onReasoning, onRestart, onMessage, onToolStart, onStatus, onProgress, onPanelProgress: context.onPanelProgress });
		}
	});
}

async function mountTimelineChat({ storage = window.vfsReady, readApiKey, libraryLinks = true, notebook = false, demo = false,
	container, modelHref, toolsHref, conversation, status, sensorInput } = {}) {
	try {
		const workspace = demo ? undefined : createChatTimeline(await storage, { readApiKey, libraryLinks });
		if (workspace) {
			workspace.launch = { project: conversation };
			if (sensorInput) {
				const vfs = await storage;
				workspace.sensorSources = sensorInput.sources;
				workspace.openSensor = (source, changed, signal, key) => sensorInput.open(vfs, source, changed, signal, key);
				const runReply = workspace.runReply;
				workspace.runReply = (turn, context) => sensorProcessing.run(vfs, "chat/" + context.project, () => runReply(turn, context));
			}
		}
		mountChatWorkbench({ timeline: true, fixedProfile: "chat", workspace, conversationStore: workspace?.store,
			notebook, demo, container, modelHref, toolsHref });
		status?.remove();
	} catch (error) {
		if (!status) throw error;
		status.textContent = "Could not open Chat. " + (error.message || error);
	}
}
