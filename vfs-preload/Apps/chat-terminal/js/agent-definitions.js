// Generated from vfs-preload/config.json.
const defaultAgentDefinitions = {};
"use strict";

// The adapter supplies getasync(path) and atomic update(path, transform), returning the committed text.
globalThis.WorkspaceConfigStore = class WorkspaceConfigStore {
    #storage;
    #path;

    static get defaultPath() { return "/config.json"; }

    static get defaultChatProfile() {
        return {
            useCase: "Ask questions without granting access to project files.",
            systemPrompt: "You are not a very talkative chatbot, rather grumpy and terse. Unless asked otherwise, respond with just one sentence."
        };
    }

    static chatProfile(config) {
        const profile = config.agents?.profiles?.chat ?? {};
        return { ...profile, systemPrompt: profile.systemPrompt ?? profile.instructions ??
            config.agentDefinitions?.chat?.systemPrompt ?? config.systemPrompts?.chat ?? config.systemprompt ??
            this.defaultChatProfile.systemPrompt };
    }

    constructor(storage, path = WorkspaceConfigStore.defaultPath) {
        this.#storage = storage;
        this.#path = path;
    }

    static parse(source, path = WorkspaceConfigStore.defaultPath) {
        if (source === undefined) return {};
        const config = JSON.parse(source);
        if (!config || typeof config !== "object" || Array.isArray(config)) {
            throw new TypeError(`${path.split("/").at(-1)} must contain a JSON object.`);
        }
        return config;
    }

    async #source() {
        try { return await this.#storage.getasync(this.#path); }
        catch (error) {
            if (error !== "Key not found" && error?.code !== "ENOENT") throw error;
        }
    }

    async read() {
        return WorkspaceConfigStore.parse(await this.#source(), this.#path);
    }

    async readOrCreate(seed) {
        const source = await this.#source();
        if (source !== undefined) return WorkspaceConfigStore.parse(source, this.#path);
        const saved = await this.updateFromSource(current => current === undefined ? seed() : undefined);
        return WorkspaceConfigStore.parse(saved, this.#path);
    }

    // Each invocation receives the latest document. Return an object to save, or undefined to keep its text.
    async update(transform) {
        const source = await this.updateFromSource(current => {
            const config = WorkspaceConfigStore.parse(current, this.#path);
            return transform(config);
        });
        return WorkspaceConfigStore.parse(source, this.#path);
    }

    // Text editors can compare the original source and repair it atomically. Return the exact committed text.
    updateFromSource(transform) {
        return this.#storage.update(this.#path, source => {
            const next = transform(source);
            if (next === undefined) return source === undefined ? "{}" : source;
            if (typeof next?.then === "function") throw new TypeError("Configuration updates must be synchronous.");
            const text = JSON.stringify(next, null, 2);
            if (!text?.startsWith("{")) throw new TypeError(`${this.#path.split("/").at(-1)} must contain a JSON object.`);
            return text;
        });
    }
};
"use strict";

// A definition is independent of model selection. Each request combines its messages
// with the selected worker's inference options, including when a worker falls back.
class AgentDefinition {
	static automationFolder = "Automation/";

	static isAutomation(name) {
		return name.startsWith(this.automationFolder);
	}

	static localName(name) {
		return this.isAutomation(name) ? name.slice(this.automationFolder.length) : name;
	}

	static validateName(name) {
		if (!/^[\w-]+$/.test(this.localName(name))) throw new Error("Unknown agent definition: " + name);
	}

	static profileKind(name, data) {
		if (name === "chat" || data.system === true || defaultAgentDefinitions[name]?.system) return undefined;
		const kind = this.isAutomation(name) ? "automation" : "coding";
		if (data.kind !== undefined && data.kind !== kind) {
			throw new Error(`The definition ${name} must declare kind "${kind}".`);
		}
		return kind;
	}

	constructor(name, data) {
		this.name = name;
		const kind = AgentDefinition.profileKind(name, data);
		if (kind) this.kind = kind;
		const automation = kind === "automation";
		for (const field of ["useCase", "systemPrompt", ...(automation ? ["mission", "knowledge"] : []),
			...(name === "coding" ? ["selectedTextInstructions"] : [])]) {
			if (typeof data[field] !== "string") throw new Error(`Invalid ${field} in the ${name} definition in configuration.`);
			this[field] = data[field];
		}
		if (automation || data.sensors !== undefined) {
			if (!Array.isArray(data.sensors)) throw new Error("Profile sensors must be a list.");
			this.sensors = structuredClone(data.sensors);
		}
		if (automation && data.robot !== undefined) {
			const body = data.robot;
			if (!body || typeof body !== "object" || Array.isArray(body) ||
				["wireframe", "symbol", "displayName"].some(key => body[key] !== undefined && typeof body[key] !== "string") ||
				(body.emitters !== undefined && (!Array.isArray(body.emitters) || body.emitters.some(key => typeof key !== "string")))) {
				throw new Error("Invalid robot body in " + name + ".");
			}
			this.robot = structuredClone(body);
		}
		if (automation && data.sensorHistory !== undefined) this.sensorHistory = structuredClone(data.sensorHistory);
		if (data.access !== undefined) {
			if (!["chat", "planner", "builder"].includes(data.access)) throw new Error("Invalid profile access.");
			this.access = data.access;
		}
		if (data.tools !== undefined) {
			if (!Array.isArray(data.tools) || data.tools.some(name => typeof name !== "string")) throw new Error("Invalid profile tools.");
			this.tools = data.tools;
		}
	}

	// Profiles saved before per-robot emitters used the workspace selection.
	// Resolve that selection at creation so later changes cannot alter a robot.
	startingRobotBody(config) {
		const emitters = this.robot?.emitters ?? Object.entries(config.pages?.emitters ?? {})
			.filter(([, settings]) => settings?.enabled === true).map(([key]) => key);
		return { ...this.robot, displayName: this.robot?.displayName || AgentDefinition.localName(this.name), emitters };
	}

	systemMessage(...guidance) {
		return { role: "system", content: [this.systemPrompt, ...guidance].filter(Boolean).join("\n\n") };
	}

	messages(history, guidance) {
		return [this.systemMessage(guidance), ...history];
	}
}

class AgentDefinitions {
	constructor(store, config) {
		this.store = store;
		this.config = config;
		this.defaults = defaultAgentDefinitions;
	}

	static async open(store, config) {
		return new AgentDefinitions(store, config ?? await store.read());
	}

	static async load(vfs, name, config) {
		const library = await this.open(new WorkspaceConfigStore(vfs), config);
		return new AgentDefinition(name, library.record(name, library.config));
	}

	static openRobotLibrary(vfs) {
		return this.open(new WorkspaceConfigStore(vfs));
	}

	async readProfile(id) {
		id = normalizeAgentProfileId(id);
		if (agentProfileDefaults.some(profile => profile.id === id)) return agentProfiles(this.config)[id];
		const match = /^(user|automation):([\w-]+)$/.exec(id);
		if (!match) throw new Error("Unknown agent profile.");
		const name = (match[1] === "automation" ? AgentDefinition.automationFolder : "") + match[2];
		if (this.isSystem(name)) throw new Error("Choose an agent profile. This entry is a built-in prompt.");
		return customAgentProfile(await this.read(name));
	}

	records(config) {
		const records = config.agentDefinitions;
		if (records === undefined) return {};
		if (!records || typeof records !== "object" || Array.isArray(records)) {
			throw new Error("agentDefinitions in configuration must be a JSON object.");
		}
		return records;
	}

	names(config = this.config) {
		const names = new Set([...Object.keys(this.defaults), ...Object.keys(this.records(config))]);
		names.delete("chat"); // Chat is listed with the workspace profiles.
		return names;
	}

	isSystem(name, config = this.config) {
		return name === "chat" || this.defaults[name]?.system === true || config.agentDefinitions?.[name]?.system === true;
	}

	async remove(name) {
		AgentDefinition.validateName(name);
		this.config = await this.store.update(config => {
			if (this.isSystem(name, config)) throw new Error(`The system definition ${name} cannot be deleted.`);
			if (!Object.hasOwn(this.records(config), name)) throw new Error(`Missing definition: ${name}.`);
			delete config.agentDefinitions[name];
			return config;
		});
	}

	hasProfileName(name, config = this.config) {
		const leaf = AgentDefinition.localName(name).toLowerCase();
		const reserved = [...agentProfileDefaults.map(profile => profile.name), ...this.names(config)];
		return reserved.some(key => AgentDefinition.localName(key).toLowerCase() === leaf);
	}

	async create(name, data = { useCase: "", systemPrompt: "" }) {
		AgentDefinition.validateName(name);
		const leaf = AgentDefinition.localName(name);
		this.config = await this.store.update(config => {
			if (this.hasProfileName(name, config)) {
				throw new Error(`A profile named “${leaf}” already exists. Choose a different name.`);
			}
			const definition = new AgentDefinition(name, data);
			data = { ...data, kind: definition.kind };
			config.agentDefinitions = { ...config.agentDefinitions, [name]: data };
			return config;
		});
		return new AgentDefinition(name, data);
	}

	// Older workspaces stored prompt text in model settings. An explicit definition takes precedence.
	record(name, config) {
		AgentDefinition.validateName(name);
		if (name === "chat") {
			const profile = WorkspaceConfigStore.chatProfile(config);
			const defaults = WorkspaceConfigStore.defaultChatProfile;
			return { ...profile, useCase: profile.useCase ?? profile.description ?? defaults.useCase,
				systemPrompt: profile.systemPrompt ?? profile.instructions ?? defaults.systemPrompt };
		}
		if (Object.hasOwn(this.records(config), name)) return config.agentDefinitions[name];
		if (!Object.hasOwn(this.defaults, name)) throw new Error(`Missing definition: ${name}.`);
		const data = { ...this.defaults[name] };
		const { selectedTextInstructions } = data;
		const legacy = (key, oldKey) => config.systemPrompts?.[key] ?? (oldKey && config[oldKey]);
		const fields = {
			"chat-title": ["chatTitle", "chatTitlePrompt"],
			"chat-summary": ["chatSummary"], coding: ["studioFile", "studioFilePrompt"]
		};
		if (Object.hasOwn(fields, name)) {
			const prompt = legacy(...fields[name]);
			if (typeof prompt === "string" && prompt.trim()) data.systemPrompt = prompt;
		}
		if (name === "coding") {
			const marked = legacy("studioMarked", "studioMarkedPrompt");
			data.selectedTextInstructions = typeof marked === "string" ? marked : selectedTextInstructions;
		}
		return data;
	}

	async read(name) {
		return new AgentDefinition(name, this.record(name, await this.store.read()));
	}

	async save(original, changes) {
		const name = original.name;
		this.config = await this.store.update(config => {
			const data = this.record(name, config);
			for (const [field, value] of Object.entries(changes)) {
				if (JSON.stringify(data[field]) !== JSON.stringify(original[field]) && JSON.stringify(data[field]) !== JSON.stringify(value)) {
					throw new Error("This definition changed in another page. Reload before saving.");
				}
			}
			const next = { ...data, ...changes };
			new AgentDefinition(name, next);
			if (name === "chat") ((config.agents ??= {}).profiles ??= {}).chat = { ...config.agents.profiles.chat, ...changes };
			else config.agentDefinitions = { ...config.agentDefinitions, [name]: next };
			return config;
		});
		return new AgentDefinition(name, this.record(name, this.config));
	}
}
