// Generated from vfs-preload/config.json.
const defaultAgentDefinitions = {
  "chat": {
    "system": true,
    "useCase": "Answer questions in Chat and workspace tools.",
    "systemPrompt": "You are not a very talkative chatbot, rather grumpy and terse. Unless asked otherwise, respond with just one sentence."
  }
};
"use strict";

// The adapter supplies getasync(path) and atomic update(path, transform), returning the committed text.
globalThis.WorkspaceConfigStore = class WorkspaceConfigStore {
    #storage;
    #path;

    static get defaultPath() { return "/config.json"; }

    constructor(storage, path = WorkspaceConfigStore.defaultPath) {
        this.#storage = storage;
        this.#path = path;
    }

    sibling(relativePath) {
        const directory = this.#path.slice(0, this.#path.lastIndexOf("/") + 1);
        return new WorkspaceConfigStore(this.#storage, directory + relativePath);
    }

    remove() {
        return this.#storage.rm(this.#path);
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
        const source = await this.updateFromSource(current => transform(WorkspaceConfigStore.parse(current, this.#path)));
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
	constructor(name, data) {
		this.name = name;
		for (const field of ["useCase", "systemPrompt",
			...(name === "coding" ? ["selectedTextInstructions"] : [])]) {
			if (typeof data[field] !== "string") throw new Error(`Invalid ${field} in Agents/${name}.json.`);
			this[field] = data[field];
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
		this.defaults = { ...defaultAgentDefinitions, ...config.agentDefinitions };
	}

	static async open(store, config) {
		return new AgentDefinitions(store, config ?? await store.read());
	}

	static async load(vfs, name, config) {
		const library = await this.open(new WorkspaceConfigStore(vfs), config);
		return library.read(name);
	}

	names(files) {
		const names = new Set(Object.keys(this.defaults));
		for (const file of files) {
			if (/^[\w-]+\.json$/.test(file)) names.add(file.slice(0, -5));
		}
		return names;
	}

	file(name) {
		if (!/^[\w-]+$/.test(name)) throw new Error("Unknown agent definition: " + name);
		return this.store.sibling("Agents/" + name + ".json");
	}

	isSystem(name, config = this.config) {
		return defaultAgentDefinitions[name]?.system === true || config.agentDefinitions?.[name]?.system === true;
	}

	async remove(name) {
		const file = this.file(name);
		const checkUser = config => {
			if (this.isSystem(name, config)) throw new Error(`The system definition ${name} cannot be deleted.`);
		};
		checkUser(this.config);
		const latest = await this.store.read();
		checkUser(latest);
		if (Object.hasOwn(latest.agentDefinitions ?? {}, name)) {
			// Remove the configured seed first so reopening the library cannot recreate the file.
			await this.store.update(config => {
				checkUser(config);
				if (config.agentDefinitions) delete config.agentDefinitions[name];
				return config;
			});
		}
		delete this.defaults[name];
		await file.remove();
	}

	async create(name) {
		const data = { useCase: "", systemPrompt: "" };
		await this.file(name).updateFromSource(source => {
			if (source !== undefined || Object.hasOwn(this.defaults, name)) {
				throw new Error(`A definition named ${name} already exists.`);
			}
			return data;
		});
		return new AgentDefinition(name, data);
	}

	// Import older prompt settings only when creating the corresponding file.
	seed(name, defaults) {
		if (!Object.hasOwn(defaults, name)) throw new Error(`Missing Agents/${name}.json.`);
		const { useCase, systemPrompt, selectedTextInstructions } = defaults[name];
		const data = { useCase, systemPrompt };
		const legacy = (key, oldKey) => this.config.systemPrompts?.[key] ?? (oldKey && this.config[oldKey]);
		const fields = {
			chat: ["chat", "systemprompt"], "chat-title": ["chatTitle", "chatTitlePrompt"],
			"chat-summary": ["chatSummary"], coding: ["studioFile", "studioFilePrompt"]
		};
		if (Object.hasOwn(fields, name)) {
			const prompt = legacy(...fields[name]);
			const retired = "Du bist ein nicht sehr gesprächiger Chatbot, eher mürrisch, wortkarg. Wenn nicht gefragt, antworte nur mit einzelnen Sätzen.";
			if (typeof prompt === "string") {
				const retiredChat = name === "chat" && this.config.systemPrompts?.chat === undefined && prompt.trim() === retired;
				if (!retiredChat && (name === "chat" || prompt.trim())) data.systemPrompt = prompt;
			}
		}
		if (name === "coding") {
			const marked = legacy("studioMarked", "studioMarkedPrompt");
			data.selectedTextInstructions = typeof marked === "string" ? marked : selectedTextInstructions;
		}
		return data;
	}

	async read(name) {
		const file = this.file(name);
		// A user seed may have been deleted in another open library.
		const defaults = Object.hasOwn(this.defaults, name) && !this.isSystem(name)
			? (await this.store.read()).agentDefinitions ?? {} : this.defaults;
		// The first opener seeds the file under the same VFS lock as concurrent editors.
		const data = await file.readOrCreate(() => this.seed(name, defaults));
		return new AgentDefinition(name, data);
	}

	async save(original, changes) {
		const name = original.name;
		const saved = await this.file(name).update(data => {
			for (const [field, value] of Object.entries(changes)) {
				if (data[field] !== original[field] && data[field] !== value) {
					throw new Error("This definition changed in another page. Reload before saving.");
				}
			}
			const next = { ...data, ...changes };
			new AgentDefinition(name, next); // Validate before committing a file edited outside the form.
			return next;
		});
		return new AgentDefinition(name, saved);
	}
}
