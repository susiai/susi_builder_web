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
		if (data.access !== undefined) {
			if (!["chat", "planner", "builder"].includes(data.access)) throw new Error("Invalid profile access.");
			this.access = data.access;
		}
		if (data.tools !== undefined) {
			if (!Array.isArray(data.tools) || data.tools.some(name => typeof name !== "string")) throw new Error("Invalid profile tools.");
			this.tools = data.tools;
		}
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
		const library = new AgentDefinitions(store, config ?? await store.read());
		if (config === undefined) {
			const missingKinds = current => Object.entries(library.records(current)).filter(([name, data]) =>
				data && typeof data === "object" && !Array.isArray(data) && data.kind === undefined && !library.isSystem(name, current));
			if (missingKinds(library.config).length) {
				library.config = await store.update(current => {
					for (const [name, data] of missingKinds(current)) data.kind = AgentDefinition.profileKind(name, data);
					return current;
				});
			}
		}
		return library;
	}

	static async load(vfs, name, config) {
		const library = await this.open(new WorkspaceConfigStore(vfs), config);
		return new AgentDefinition(name, library.record(name, library.config));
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

	async create(name, data = { useCase: "", systemPrompt: "" }) {
		AgentDefinition.validateName(name);
		const leaf = AgentDefinition.localName(name);
		this.config = await this.store.update(config => {
			const reserved = [...agentProfileDefaults.map(profile => profile.name), ...this.names(config)];
			if (reserved.some(key => AgentDefinition.localName(key).toLowerCase() === leaf.toLowerCase())) {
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
			const profile = config.agents?.profiles?.chat ?? {};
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
			const definition = new AgentDefinition(name, next);
			if (definition.kind) next.kind = definition.kind;
			if (name === "chat") ((config.agents ??= {}).profiles ??= {}).chat = next;
			else config.agentDefinitions = { ...config.agentDefinitions, [name]: next };
			return config;
		});
		return new AgentDefinition(name, this.record(name, this.config));
	}
}
