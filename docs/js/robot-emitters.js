"use strict";

const emitterUrgencies = ["info", "warning", "urgent"];
const emitterTools = new Map([
	["speech", { icon: "status-audio-volume-medium.svg", title: "Speech Emitter", description: "Speak a short message aloud through the computer speakers.",
		fields: { text: { type: "string", description: "Text to speak." } } }],
	["sound", { icon: "mime-audio-x-generic.svg", title: "Sound Emitter", description: "Play a sound through the speakers. Call with no arguments to play the configured sound or built-in chime. Supply a path only for a specific workspace audio file.",
		fields: { path: { type: "string", description: "Optional absolute workspace audio file path. Omit for the default sound." } } }],
	["notification", { icon: "status-dialog-warning.svg", title: "Notification Emitter", description: "Show a message to the user in an alert window with an urgency level.",
		fields: { text: { type: "string" }, urgency: { type: "string", enum: emitterUrgencies } } }],
	["action_log", { icon: "mime-text-x-generic.svg", title: "Action Log", description: "Record an action or observation in the user-visible Emitter activity log.",
		fields: { text: { type: "string" } } }],
	["question", { icon: "status-dialog-question.svg", title: "Question Alert", description: "Present a question to the user on the robot dashboard with two to six choices. Pass the question in text and the choices in options. Returns the user’s selected answer or a pending ID for read_emitter_answer.",
		fields: { text: { type: "string", description: "The question to show." }, urgency: { type: "string", enum: emitterUrgencies },
			options: { type: "array", description: "Two to six distinct answers the user can choose from.", items: { type: "string" }, minItems: 2, maxItems: 6 } } }]
]);
const emitterAudioFormats = {
	wav: "audio/wav", mp3: "audio/mpeg", ogg: "audio/ogg", opus: "audio/ogg",
	m4a: "audio/mp4", aac: "audio/aac", flac: "audio/flac", webm: "audio/webm"
};
const emitterActivityPath = "/.webstation/emitter-activity.json";

function emitterSettings(config) {
	const options = config.pages?.emitters ?? {};
	return Object.fromEntries([...emitterTools].map(([kind, tool]) => [kind, {
		enabled: options[kind]?.enabled === true,
		description: options[kind]?.description ?? tool.description,
		...(kind === "sound" && { path: options[kind]?.path ?? "" })
	}]));
}

function emitterSoundType(path) {
	if (typeof path !== "string" || !path.startsWith("/") || /[\\\x00-\x1f\x7f]/u.test(path) ||
		path.slice(1).split("/").some(part => !part || part === "." || part === "..")) {
		throw new Error("Enter an absolute workspace audio path, such as /Sounds/chime.wav.");
	}
	const extension = /\.([a-z0-9]+)$/i.exec(path)?.[1].toLowerCase();
	const mime = Object.hasOwn(emitterAudioFormats, extension) ? emitterAudioFormats[extension] : undefined;
	if (!mime) throw new Error("Choose a WAV, MP3, OGG, OPUS, M4A, AAC, FLAC, or WebM file.");
	return mime;
}

async function checkEmitterSoundFile(vfs, path) {
	emitterSoundType(path);
	let file;
	try { file = await vfs.fileSystem.stat(path); }
	catch (error) {
		if (error?.code !== "ENOENT") throw error;
		throw new Error("Audio file missing from the workspace: " + path + ". Check the file in File Explorer or clear the default in Emitter settings to play the chime.");
	}
	if (file.isDirectory || file.size > 25 * 1024 * 1024) throw new Error("Choose an audio file up to 25 MiB.");
}

function emitterText(value, label, maxLength) {
	if (typeof value !== "string" || !value.trim() || value.trim().length > maxLength) {
		throw new Error(`${label} must contain 1–${maxLength} characters.`);
	}
	return value.trim();
}

function emitterPayload(kind, args, settings) {
	if (kind === "sound") {
		if (args.path != null && typeof args.path !== "string") throw new Error("Provide an audio path or an empty string for the default.");
		const path = (args.path?.trim() || settings.path || "").trim();
		if (path) emitterSoundType(path);
		return { path };
	}
	const text = emitterText(args.text, kind === "question" ? "Question" : "Message", 2000);
	if (kind === "speech" || kind === "action_log") return { text };
	const urgency = args.urgency ?? "info";
	if (!emitterUrgencies.includes(urgency)) throw new Error("Choose info, warning, or urgent.");
	if (kind === "notification") return { text, urgency };
	if (!Array.isArray(args.options) || args.options.length < 2 || args.options.length > 6) {
		throw new Error("Provide two to six choices.");
	}
	const options = args.options.map(option => emitterText(option, "Each choice", 120));
	if (new Set(options).size !== options.length) throw new Error("Each choice must be different.");
	return { text, urgency, options };
}

class RobotEmitterStore extends EventTarget {
	constructor(vfs) {
		super();
		this.vfs = vfs;
		try {
			this.channel = new BroadcastChannel(vfs.databaseName + ":emitters");
			this.channel.onmessage = () => this.dispatchEvent(new Event("change"));
		} catch { /* The activity panel checks storage on focus when channels are unavailable. */ }
	}

	changed() {
		this.dispatchEvent(new Event("change"));
		this.channel?.postMessage("changed");
	}

	static journalFile = "emitter-activity.json";

	static journalPath(agent) { return "/Agents/" + agent.name + "/" + this.journalFile; }

	static async rows(vfs, path) {
		try { return JSON.parse(await vfs.getasync(path)); }
		catch (error) {
			if (error === "Key not found" || error?.code === "ENOENT") return [];
			throw error;
		}
	}

	static ownerGuard(agent) {
		return { action: "update", path: "/Agents/" + agent.name + "/" + AutomationStorage.definitionFile, update(raw) {
			if (!raw || AutomationStorage.readDefinition(raw).instanceId !== agent.data.instanceId) throw new Error("The robot changed. Open it again.");
			return raw;
		} };
	}

	// Both files commit together. Read the latest workspace rows inside the transaction
	// so concurrent answers and repeated migrations cannot lose or duplicate a question.
	static async migrate(vfs, agent) {
		const id = agent.data.instanceId;
		let moved;
		await vfs.fileSystem.updateWithFiles(this.journalPath(agent), raw => {
			const rows = JSON.parse(raw ?? "[]");
			const byId = new Map(rows.map(row => [row.id, row]));
			for (const row of moved) {
				const existing = byId.get(row.id);
				if (!existing) byId.set(row.id, row);
				else if (existing.answer === undefined && row.answer !== undefined) existing.answer = row.answer;
			}
			return moved.length ? JSON.stringify([...byId.values()]) : raw ?? "[]";
		}, [this.ownerGuard(agent), { action: "update", path: emitterActivityPath, update(raw) {
			const rows = JSON.parse(raw ?? "[]");
			moved = rows.filter(row => row.instanceId === id);
			return moved.length ? JSON.stringify(rows.filter(row => row.instanceId !== id)) : raw ?? "[]";
		} }]);
	}

	async read(instanceId) {
		const [agents, legacy] = await Promise.all([AutomationStorage.instances(this.vfs), RobotEmitterStore.rows(this.vfs, emitterActivityPath)]);
		const owners = agents.filter(agent => !instanceId || agent.data.instanceId === instanceId);
		const ids = new Set(owners.map(agent => agent.data.instanceId));
		const journals = await Promise.all(owners.map(async agent => {
			if (legacy.some(row => row.instanceId === agent.data.instanceId)) await RobotEmitterStore.migrate(this.vfs, agent);
			const rows = await RobotEmitterStore.rows(this.vfs, RobotEmitterStore.journalPath(agent));
			return rows.filter(row => row.instanceId === agent.data.instanceId).map(row => ({ ...row, agent: agent.name }));
		}));
		return legacy.filter(row => !ids.has(row.instanceId) && (!instanceId || row.instanceId === instanceId))
			.concat(...journals).sort((a, b) => a.createdAt - b.createdAt);
	}

	async emit(kind, args, options, { agent, guard, signal, callKey } = {}) {
		signal?.throwIfAborted();
		const path = agent ? RobotEmitterStore.journalPath(agent) : emitterActivityPath;
		if (callKey && agent) {
			const previous = (await RobotEmitterStore.rows(this.vfs, path)).find(row => row.instanceId === agent.data.instanceId && row.callKey === callKey);
			if (previous) return { ...previous, reused: true };
		}
		const payload = emitterPayload(kind, args, options);
		if (kind === "sound" && payload.path) await checkEmitterSoundFile(this.vfs, payload.path);
		const entry = { id: crypto.randomUUID(), kind, agent: agent?.name ?? "Test", instanceId: agent?.data.instanceId,
			createdAt: Date.now(), ...(callKey && { callKey }), ...payload };
		let reused;
		const append = source => {
			signal?.throwIfAborted();
			let entries = JSON.parse(source ?? "[]");
			if (callKey) reused = entries.find(row => row.instanceId === entry.instanceId && row.callKey === callKey);
			if (reused) return source;
			if (!agent) {
				// Bound completed workspace tests. Unmigrated robot rows and open questions survive.
				const completed = entries.filter(row => !row.instanceId && (row.kind !== "question" || row.answer !== undefined));
				const expired = new Set(completed.slice(0, -199));
				entries = entries.filter(row => !expired.has(row));
			}
			return JSON.stringify([...entries, entry]);
		};
		if (agent || guard) await this.vfs.fileSystem.updateWithFiles(path, append, [guard ?? RobotEmitterStore.ownerGuard(agent)]);
		else await this.vfs.update(path, append);
		if (reused) return { ...reused, reused: true };
		this.changed();
		return entry;
	}

	async answer(id, option, instanceId) {
		const agents = await AutomationStorage.instances(this.vfs);
		const agent = agents.find(item => item.data.instanceId === instanceId);
		if (agent && (await RobotEmitterStore.rows(this.vfs, emitterActivityPath)).some(row => row.instanceId === instanceId)) {
			await RobotEmitterStore.migrate(this.vfs, agent);
		}
		const update = source => {
			const entries = JSON.parse(source ?? "[]");
			const question = entries.find(entry => entry.id === id && entry.instanceId === instanceId && entry.kind === "question");
			if (!question?.options.includes(option)) throw new Error("That question or answer is no longer available.");
			if (question.answer !== undefined) throw new Error("This question has already been answered.");
			question.answer = option;
			return JSON.stringify(entries);
		};
		if (agent) await this.vfs.fileSystem.updateWithFiles(RobotEmitterStore.journalPath(agent), update, [RobotEmitterStore.ownerGuard(agent)]);
		else await this.vfs.update(emitterActivityPath, update);
		this.changed();
	}

	async readAnswer(id, instanceId) {
		const entry = (await this.read(instanceId)).find(row => row.id === id && row.kind === "question" && row.instanceId === instanceId);
		if (!entry) return { id, status: "unavailable" };
		return entry.answer === undefined ? { id, status: "pending" } : { id, status: "answered", answer: entry.answer };
	}

	async waitForAnswer(id, instanceId, signal) {
		const end = Date.now() + 45_000;
		while (true) {
			signal.throwIfAborted();
			const result = await this.readAnswer(id, instanceId);
			if (result.status !== "pending" || Date.now() >= end) return result;
			await new Promise(resolve => {
				const done = () => {
					clearTimeout(timer);
					signal.removeEventListener("abort", done);
					this.removeEventListener("change", done);
					resolve();
				};
				const timer = setTimeout(done, 1000);
				signal.addEventListener("abort", done, { once: true });
				this.addEventListener("change", done, { once: true });
			});
		}
	}
}

function robotEmitterSelection(data, settings) {
	return data.robot?.emitters ?? [...emitterTools.keys()].filter(kind => settings[kind].enabled);
}

function registerRobotEmitterTools(registry, output, config, agent, guard, play, data = agent.data) {
	const settings = emitterSettings(config);
	const selected = robotEmitterSelection(data, settings);
	function register(name, description, fields, handler, required = Object.keys(fields)) {
		registry.register({ type: "function", function: { name, description, parameters: {
			type: "object", properties: fields, required, additionalProperties: false
		} } }, handler);
	}
	for (const [kind, tool] of emitterTools) {
		if (!selected.includes(kind)) continue;
		register("emit_" + kind, settings[kind].description, tool.fields, async (args, { signal, emitterCallKey }) => {
			const entry = await output.emit(kind, args, settings[kind], { agent, guard, signal, callKey: emitterCallKey });
			if (kind === "speech" || kind === "sound") {
				if (!entry.reused) play?.(entry);
				return { id: entry.id, status: "available", message: "Audio is available in Emitter activity." };
			}
			if (kind === "question") return output.waitForAnswer(entry.id, agent.data.instanceId, signal);
			return { id: entry.id, status: "posted" };
		}, Object.keys(tool.fields).filter(field => field !== "path" && field !== "urgency"));
	}
	if (selected.includes("question")) {
		register("read_emitter_answer", "Check whether the user answered a Question Alert from this instance.",
			{ id: { type: "string" } }, ({ id }) => output.readAnswer(id, agent.data.instanceId));
	}
}
