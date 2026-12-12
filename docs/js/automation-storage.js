"use strict";

const sensorHistoryDefaults = Object.freeze({ idleSeconds: 900, maxReadings: 8, keepLogs: 5 });

function sensorHistoryPolicy(data) {
	const policy = { ...sensorHistoryDefaults };
	for (const [key, max] of Object.entries({ idleSeconds: 86400, maxReadings: 32, keepLogs: 50 })) {
		policy[key] = data.sensorHistory?.[key] ?? policy[key];
		if (!Number.isInteger(policy[key]) || policy[key] < 1 || policy[key] > max) throw new Error("Invalid sensor history setting: " + key);
	}
	return policy;
}

class AutomationStorage {
	constructor(vfs) {
		this.vfs = vfs;
		this.fs = vfs.fileSystem;
		try { this.channel = new BroadcastChannel(vfs.databaseName + ":automation"); }
		catch { this.channel = null; }
	}

	static definitionFile = "agent.json";
	static mindFiles = Object.freeze({ systemPrompt: "instructions.md", mission: "mission.md", knowledge: "knowledge/knowledge.md", plan: "plan.md" });
	static mindInstructions = `Your coding tools work inside your Mind folder. Read instructions.md for the operating instructions your human maintains. Leave this file unchanged.
Read mission.md for your long-term objective. Revise it only if the mission is invalid, unethical, no longer wanted by the user, or contains contradictions that require a rewrite.
Read plan.md when resuming work. Write your short-term plan there, track completed steps, and keep the next action clear.
Consult knowledge/ for facts relevant to your mission and plan. knowledge/knowledge.md contains your starting knowledge. Record what you learn in files under knowledge/. Create, edit, merge, and split notes yourself as your knowledge grows.
Create programs, scripts, and supporting files in workspace/.`;

	static initialInstructions(text) {
		if (text?.includes(this.mindInstructions)) return text;
		return [text, AutomationStorage.mindInstructions].filter(Boolean).join("\n\n");
	}

	static manifest(data) {
		const metadata = { ...data, mindVersion: 2 };
		for (const key of Object.keys(this.mindFiles)) delete metadata[key];
		return JSON.stringify(metadata, null, 2);
	}

	static mindEntries(data) {
		return ["Mind/", "Mind/knowledge/", "Mind/workspace/"].map(path => ({ path, value: "" }))
			.concat(Object.entries(this.mindFiles).map(([field, file]) => ({ path: "Mind/" + file, value: data[field] ?? "" })));
	}

	static async loadMind(vfs, root) {
		const fields = Object.entries(this.mindFiles);
		const [raw, ...values] = await vfs.fileSystem.readRobotMind(root, fields.map(([, file]) => file));
		if (raw === undefined) return;
		const data = this.readDefinition(raw);
		if (data.mindVersion !== 2) throw new Error("Unsupported robot Mind layout. The files are available in File Explorer.");
		data.sensors = this.sensorTags(data.sensors);
		for (const [index, [field, file]] of fields.entries()) {
			const value = values[index];
			if (field === "systemPrompt" && value === undefined) throw new Error("Missing Mind/instructions.md. Restore it in File Explorer.");
			if (value !== undefined && typeof value !== "string") throw new Error("Expected text in Mind/" + file + ".");
			data[field] = value ?? "";
		}
		return data;
	}

	static sensorTags(sensors) {
		return [...new Set(sensors.map(sensor => typeof sensor === "string" ? sensor : sensor?.tag).filter(tag => typeof tag === "string"))];
	}

	static localLocks = new Map();

	// Validate the manifest separately from loading the editable Mind documents.
	static readDefinition(source) {
		const data = typeof source === "string" ? JSON.parse(source) : structuredClone(source);
		const record = value => value && typeof value === "object" && !Array.isArray(value);
		if (!record(data)) throw new Error("The agent definition must be an object.");
		if (data.mindVersion !== undefined && ![1, 2].includes(data.mindVersion)) throw new Error("Unsupported robot Mind version.");
		if (data.schemaVersion !== undefined && data.schemaVersion !== 1) throw new Error("Unsupported agent schema version " + data.schemaVersion + ".");
		if (typeof data.instanceId !== "string" || !data.instanceId.trim()) throw new Error("Missing instance ID.");
		if (typeof data.source !== "string" || !/^Automation\/[\w-]+$/.test(data.source)) throw new Error("Invalid source profile.");
		if ((data.kind !== undefined && data.kind !== "automation") || data.system === true) throw new Error("Invalid robot profile kind.");
		for (const key of ["useCase", "systemPrompt", "mission", "knowledge"]) {
			if (data[key] === undefined) continue;
			if (typeof data[key] !== "string") throw new Error("Invalid text field " + key + ".");
		}
		if (data.sensorPrompts !== undefined && (!record(data.sensorPrompts) ||
			Object.values(data.sensorPrompts).some(prompt => typeof prompt !== "string" || !prompt.trim()))) {
			throw new Error("Sensor prompts in agent.json must be nonempty text.");
		}
		if (data.sensorConfig !== undefined) {
			if (!record(data.sensorConfig)) throw new Error("Expected sensorConfig to contain one object per sensor.");
			for (const [tag, config] of Object.entries(data.sensorConfig)) {
				const def = SensorCatalog.definitions.get(tag);
				if (!def) continue;
				if (!record(config)) throw new Error("Invalid configuration for " + tag + ".");
				for (const group of ["prompts", "settings"]) {
					if (config[group] === undefined) continue;
					if (!record(config[group])) throw new Error("Invalid " + group + " for " + tag + ".");
					for (const [key, field] of Object.entries(def[group])) {
						if (Object.hasOwn(config[group], key) && !SensorCatalog.validValue(field, config[group][key], true)) {
							throw new Error("Invalid " + field.label + " in " + tag + " configuration.");
						}
					}
				}
			}
		}
		if (!Array.isArray(data.sensors)) throw new Error("The sensors field must be a list.");

		if (data.robot !== undefined && (!record(data.robot) || ["wireframe", "symbol", "displayName"].some(key =>
			data.robot[key] !== undefined && typeof data.robot[key] !== "string"))) throw new Error("Invalid robot body.");
		for (const [key, list] of [["tools", data.tools], ["emitters", data.robot?.emitters]]) {
			if (list !== undefined && (!Array.isArray(list) || list.some(item => typeof item !== "string"))) throw new Error("Invalid " + key + " list.");
		}
		if (data.access !== undefined && !["chat", "planner", "builder"].includes(data.access)) throw new Error("Invalid profile access.");
		if (data.continuationBudget !== undefined) {
			const budget = data.continuationBudget;
			if (!record(budget) || !Number.isSafeInteger(budget.used) || budget.used < 0 ||
				(budget.pauseId !== undefined && (typeof budget.pauseId !== "string" || !budget.pauseId))) {
				throw new Error("Invalid continuation step budget.");
			}
		}
		if (data.sensorHistory !== undefined && !record(data.sensorHistory)) throw new Error("Invalid sensor history settings.");
		sensorHistoryPolicy(data);
		if (data.soulDependencies !== undefined) {
			const deps = data.soulDependencies;
			if (!record(deps) || (deps.defaultSound !== undefined && typeof deps.defaultSound !== "string") ||
				(deps.connectors !== undefined && (!Array.isArray(deps.connectors) || deps.connectors.some(tool =>
					!record(tool) || typeof tool.alias !== "string" || typeof tool.server !== "string")))) throw new Error("Invalid soul dependencies.");
		}
		if (data.awake !== undefined && typeof data.awake !== "boolean") throw new Error("Invalid activation state.");
		for (const key of ["stopVersion", "inputRevision"]) {
			if (data[key] !== undefined && (!Number.isSafeInteger(data[key]) || data[key] < 0)) throw new Error("Invalid " + key + ".");
		}
		if (data.inputSubscriptions !== undefined && (!record(data.inputSubscriptions) || Object.values(data.inputSubscriptions).some(value =>
			!record(value) || (value.paused !== undefined && typeof value.paused !== "boolean") ||
			(value.after !== undefined && !Number.isFinite(value.after))))) throw new Error("Invalid input subscriptions.");
		return data;
	}

	lock(key, task) {
		return AutomationStorage.lock(this.vfs, key, task);
	}

	static lock(vfs, key, task) {
		const name = vfs.databaseName + ":automation:" + key;
		if (navigator.locks) return navigator.locks.request(name, task);
		if (key !== "layout") return AutomationStorage.databaseLock(name, task);
		const previous = AutomationStorage.localLocks.get(name) ?? Promise.resolve();
		const result = previous.catch(() => {}).then(task);
		AutomationStorage.localLocks.set(name, result);
		return result.finally(() => {
			if (AutomationStorage.localLocks.get(name) === result) AutomationStorage.localLocks.delete(name);
		});
	}

	// Without Web Locks an IndexedDB version upgrade elects one instance host across tabs.
	// Keep its connection open for the task. Closing the tab releases it even after a crash.
	static async databaseLock(name, task) {
		let version;
		for (;;) {
			let upgraded = false;
			const connection = await new Promise((resolve, reject) => {
				const request = indexedDB.open(name, version);
				request.onupgradeneeded = () => { upgraded = true; };
				request.onsuccess = () => resolve(request.result);
				request.onerror = () => request.error.name === "VersionError" ? resolve(null) : reject(request.error);
			});
			if (!connection) { version = undefined; continue; }
			try {
				if (upgraded) return await task();
				version = connection.version + 1;
			} finally { connection.close(); }
		}
	}

	// Browsers without origin-wide locks still have atomic VFS updates. Re-read
	// state if another tab took the proposed log filename or changed a subscription.
	deliverLocked(task) {
		return this.lock("layout", async () => {
			for (let attempt = 0; ; attempt++) {
				try { return await task(); }
				catch (error) {
					if (attempt >= 3 || !["EEXIST", "ESTALE"].includes(error.code)) throw error;
				}
			}
		});
	}

	changed(event = "changed") { this.channel?.postMessage(event); }

	// The first Automation release had always-on instances. Preserve their subscriptions.
	static awake(data) { return data.awake !== false; }
	static acceptsInput(data, tag, reading) {
		if (!AutomationStorage.sensorTags(data.sensors).includes(tag)) return false;
		const subscription = data.inputSubscriptions?.[tag];
		if (subscription?.paused) return false;
		return !reading || !subscription?.after || Date.parse(reading.capturedAt) > subscription.after;
	}

	static missingSensorConfigs(data) {
		if (!this.awake(data)) return [];
		return this.sensorTags(data.sensors).filter(tag => SensorCatalog.definitions.has(tag) && this.acceptsInput(data, tag) && !data.sensorConfig?.[tag]);
	}

	static initializeSensorConfigs(data, pages, activatedTag) {
		for (const tag of this.missingSensorConfigs(data)) {
			if (!activatedTag || activatedTag === tag) (data.sensorConfig ??= {})[tag] = SensorCatalog.defaults(tag, pages);
		}
	}

	async sensorDefaults() {
		return (await new WorkspaceConfigStore(this.vfs).read()).pages ?? {};
	}

	async saveSensorConfig(agent, tag, changes, signal) {
		const def = SensorCatalog.definitions.get(tag);
		await this.fs.update(this.definitionPath(agent.name), previous => {
			signal?.throwIfAborted();
			const current = AutomationStorage.readDefinition(previous);
			if (current.instanceId !== agent.data.instanceId) throw new Error("The robot changed. Reopen its dashboard.");
			if (signal) this.verifyRun(agent, current);
			const config = current.sensorConfig?.[tag];
			if (!def || !config) throw new Error("Activate this sensor before editing its settings.");
			for (const { group, key, before, value } of changes) {
				const field = ["prompts", "settings"].includes(group) && Object.hasOwn(def[group], key) && def[group][key];
				if (!field || !SensorCatalog.validValue(field, value)) throw new Error("Invalid value for " + (field?.label || "sensor field") + ".");
				const saved = JSON.stringify(config[group]?.[key]);
				if (saved !== JSON.stringify(before) && saved !== JSON.stringify(value)) {
					throw new Error(field.label + " changed. Reload the saved settings before editing again.");
				}
				(config[group] ??= {})[key] = value;
			}
			return JSON.stringify(current, null, 2);
		});
		this.changed({ type: "robot-sensor-config", id: agent.data.instanceId });
	}

	saveSensorPrompt(agent, legacyKey, before, value, signal) {
		const field = SensorCatalog.promptFields.get(legacyKey);
		if (!field) throw new Error("Choose a sensor prompt.");
		return this.saveSensorConfig(agent, field.tag, [{ group: "prompts", key: field.key, before, value }], signal);
	}

	async setInput(agent, tag, action) {
		if (!/^[a-z][a-z-]*$/.test(tag) || !["assign", "remove", "pause", "resume"].includes(action)) {
			throw new Error("Invalid input subscription.");
		}
		const activating = action === "assign" || action === "resume";
		const defaults = activating ? await this.sensorDefaults() : undefined;
		await this.lock("layout", () => this.fs.update(this.definitionPath(agent.name), previous => {
			const data = AutomationStorage.readDefinition(previous);
			if (data.instanceId !== agent.data.instanceId) throw new Error("This robot changed. Reopen its dashboard.");
			const assigned = AutomationStorage.sensorTags(data.sensors).includes(tag);
			if (action === "assign" && assigned || action === "remove" && !assigned) return previous;
			if (!assigned && action !== "assign") throw new Error("This sensor is no longer assigned.");
			const subscriptions = data.inputSubscriptions ??= {};
			if (action === "remove") {
				data.sensors = data.sensors.filter(key => key !== tag && key?.tag !== tag);
				delete subscriptions[tag];
			} else if (action === "pause") subscriptions[tag] = { paused: true };
			else {
				if (action === "resume" && !subscriptions[tag]?.paused) return previous;
				if (action === "assign") data.sensors.push(tag);
				subscriptions[tag] = { after: Date.now() };
			}
			if (activating) AutomationStorage.initializeSensorConfigs(data, defaults, tag);
			if (tag === "continuation") delete data.continuation;
			data.inputRevision = (data.inputRevision ?? 0) + 1;
			return JSON.stringify(data, null, 2);
		}));
		this.changed({ type: "robot-inputs", id: agent.data.instanceId });
		return this.definition(agent);
	}

	static dashboardLock(vfs) { return vfs.databaseName + ":automation-dashboard"; }

	async setAwake(agent, awake, { interrupt = false } = {}) {
		const defaults = awake ? await this.sensorDefaults() : undefined;
		const data = await this.lock("layout", () => this.fs.update(this.definitionPath(agent.name), source => {
			const current = AutomationStorage.readDefinition(source);
			if (current.instanceId !== agent.data.instanceId) throw new Error("The agent changed.");
			if (AutomationStorage.awake(current) === awake && !interrupt) return source;
			current.awake = awake;
			if (awake) AutomationStorage.initializeSensorConfigs(current, defaults);
			delete current.continuation;
			if (!awake) current.stopVersion = (current.stopVersion ?? 0) + 1;
			return JSON.stringify(current, null, 2);
		}));
		const current = JSON.parse(data);
		const event = { type: "lifecycle", id: current.instanceId, version: current.stopVersion ?? 0, awake };
		this.changed(event);
		return event;
	}

	async releaseContinuationBudget(agent) {
		const pauseId = agent.data.continuationBudget?.pauseId;
		if (!pauseId) return;
		const edit = this.runGuard(agent, true, current => {
			if (!AutomationStorage.acceptsInput(current, "continuation") || current.continuationBudget?.pauseId !== pauseId) return;
			delete current.continuationBudget;
			// Acknowledge this specific pause, then recalibrate against the latest activity.
			current.continuation = { log: current.continuation?.log };
			return JSON.stringify(current, null, 2);
		});
		await this.fs.update(edit.path, edit.update);
		this.changed({ type: "robot-continuation-budget", id: agent.data.instanceId });
	}

	async setPinned(agent, pinned) {
		await this.lock("layout", () => this.fs.update(this.definitionPath(agent.name), source => {
			const current = AutomationStorage.readDefinition(source);
			if (current.instanceId !== agent.data.instanceId) throw new Error("The robot changed. Select it again.");
			return JSON.stringify({ ...current, pinned }, null, 2);
		}));
		this.changed({ type: "robot-pinned", id: agent.data.instanceId });
	}

	async saveRobotMind(agent, changes) {
		const files = changes.map(({ field, before, value }) => {
			if (!["systemPrompt", "mission", "knowledge"].includes(field) || typeof value !== "string") throw new Error("Invalid mind field.");
			if (field === "systemPrompt" && !value.trim()) throw new Error("Enter instructions for this robot.");
			return { action: "update", path: this.root(agent.name) + "Mind/" + AutomationStorage.mindFiles[field], update: previous => {
				const saved = (previous ?? "").replace(/\r\n?/g, "\n");
				if (saved !== before && saved !== value) throw new Error(({ systemPrompt: "Instructions", mission: "Mission", knowledge: "Knowledge" })[field] + " changed while you were editing. Copy your text, then choose Discard changes to reload.");
				return value;
			} };
		});
		await this.definition(agent);
		await this.fs.updateWithFiles(this.definitionPath(agent.name), source => {
			if (AutomationStorage.readDefinition(source).instanceId !== agent.data.instanceId) throw new Error("The robot changed. Open it again.");
			return source;
		}, files);
		this.changed({ type: "robot-mind", id: agent.data.instanceId });
		return this.definition(agent);
	}

	async deleteInstance(agent) {
		// Interrupt any running turn before waiting for its lock, including manual chats on offline robots.
		const stopped = await this.setAwake(agent, false, { interrupt: true });
		await this.lock(stopped.id, () => this.lock("layout", async () => {
			const root = this.root(agent.name);
			const source = await this.vfs.getasync(root + AutomationStorage.definitionFile);
			const current = AutomationStorage.readDefinition(source);
			if (current.instanceId !== stopped.id || current.awake !== false || current.stopVersion !== stopped.version) {
				throw new Error("The robot changed. Review it before deleting.");
			}
			await this.fs.rm(root, { recursive: true, expectedChild: { name: AutomationStorage.definitionFile, value: source } });
		}));
		this.changed({ type: "robot-deleted", id: stopped.id });
	}

	// Change one grant inside the latest definition, preserving edits from other tabs.
	async setRobotTool(agent, group, name, enabled) {
		const data = await this.lock("layout", async () => {
			const definition = await this.definition(agent);
			const defaults = group === "emitters" && !definition.robot?.emitters
				? emitterSettings(await new WorkspaceConfigStore(this.vfs).read()) : {};
			const updated = await this.fs.update(this.definitionPath(agent.name), source => {
				const current = AutomationStorage.readDefinition(source);
				if (current.instanceId !== agent.data.instanceId) throw new Error("The robot changed. Select it again.");
				const grants = new Set(group === "emitters" ? robotEmitterSelection(current, defaults) : current.tools);
				if (enabled) grants.add(name);
				else grants.delete(name);
				if (group === "emitters") (current.robot ??= {}).emitters = [...grants];
				else current.tools = [...grants];
				return JSON.stringify(current, null, 2);
			});
			return JSON.parse(updated);
		});
		this.changed({ type: "robot-tools", id: data.instanceId });
		return this.definition(agent);
	}

	root(name) {
		if (typeof name !== "string" || !name.trim() || name === "." || name === ".." || /[/\\\x00-\x1f\x7f]/u.test(name)) {
			throw new Error("Enter a single folder name.");
		}
		return "/Agents/" + name + "/";
	}

	definitionPath(name) { return this.root(name) + AutomationStorage.definitionFile; }

	instances(options) { return AutomationStorage.instances(this.vfs, options); }

	static async instances(vfs, { includeDamaged = false } = {}) {
		let names;
		try { names = await vfs.fileSystem.readdir("/Agents"); }
		catch (error) { if (error?.code === "ENOENT") return []; throw error; }
		const agents = await Promise.all(names.map(async name => {
			const root = "/Agents/" + name + "/";
			let data, problem;
			try {
				data = await AutomationStorage.loadMind(vfs, root);
				if (!data) return;
				return { name, data };
			} catch (error) { problem = (error instanceof SyntaxError ? "Invalid JSON. " : "") + error.message; }
			if (!includeDamaged) return;
			// A file named agent.json alone can belong to another project.
			let files;
			try { files = await vfs.fileSystem.readdir(root); }
			catch (error) {
				if (["ENOENT", "ENOTDIR"].includes(error?.code)) return;
				throw error;
			}
			if ((files.includes("Knowledge") || files.includes("Mind")) && (files.includes("Log") || files.includes("sensor-history.json"))) {
				return { name, problem };
			}
		}));
		return agents.filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
	}

	// Compute changes against the latest records inside the same transaction as the robot folder.
	static starterUpdates(library, selected, { starters, records, models }) {
		const updates = [{ path: WorkspaceConfigStore.defaultPath, update(text) {
			const current = WorkspaceConfigStore.parse(text);
			const additions = starters.filter(({ source }) => !library.hasProfileName(source, current));
			if (!additions.some(({ source }) => source === selected) &&
				JSON.stringify(current.agentDefinitions?.[selected]) !== JSON.stringify(records[selected])) {
				throw new Error("The selected profile changed. Reload Create Robot and choose an archetype again.");
			}
			if (!additions.length) return text;
			current.agentDefinitions ??= {};
			for (const { source } of additions) current.agentDefinitions[source] = records[source];
			return JSON.stringify(current, null, 2);
		} }];
		for (const [path, value] of models) updates.push({ path, update: current => current ?? value });
		return updates;
	}

	async create(source, requestedName, overrides = {}, bundle) {
		const library = await AgentDefinitions.openRobotLibrary(this.vfs);
		const available = bundle ? bundle.starters.some(row => row.source === source) : library.names().has(source);
		if (!AgentDefinition.isAutomation(source) || !available) throw new Error("Choose an existing Robot profile.");
		const record = bundle ? bundle.records[source] : library.record(source, library.config);
		const body = new AgentDefinition(source, record).startingRobotBody(library.config);
		const updates = bundle ? AutomationStorage.starterUpdates(library, source, bundle) : [];
		return this.createInstance(source, { ...record, ...overrides, robot: { ...body, ...overrides.robot,
			template: AgentDefinition.localName(source) } }, requestedName, { customInstructions: overrides.systemPrompt !== undefined, updates });
	}

	async createInstance(source, record, requestedName, { customInstructions = false, updates } = {}) {
		if (!AgentDefinition.isAutomation(source)) throw new Error("Choose an existing Robot profile.");
		AgentDefinition.validateName(source);
		if (requestedName !== undefined) this.root(requestedName);
		const data = AutomationStorage.readDefinition({ useCase: "", systemPrompt: "", mission: "", knowledge: "", ...record, schemaVersion: 1, source, instanceId: crypto.randomUUID(), awake: false, stopVersion: 0 });
		delete data.sensorPrompts;
		delete data.sensorConfig;
		delete data.continuationBudget;
		if (!customInstructions) data.systemPrompt = AutomationStorage.initialInstructions(data.systemPrompt);
		data.plan = "";
		data.mindVersion = 2;
		const instance = await this.lock("layout", async () => {
			let time = Date.now();
			for (;;) {
				const timestamp = chatTimestamp(new Date(time));
				const name = requestedName ?? AgentDefinition.localName(source) + "-" + timestamp;
				const entries = ["Log/", "History/"].map(path => ({ path, value: "" }));
				entries.push(...AutomationStorage.mindEntries(data), { path: "sensor-history.json", value: "[]" }, { path: AutomationStorage.definitionFile, value: AutomationStorage.manifest(data) },
					{ path: "Log/" + timestamp + ".json", value: "[]" });
				try {
					await this.vfs.addFolderTree(name, entries, { parent: "/Agents/", exclusive: true, updates });
					return { name, data };
				} catch (error) {
					if (error?.code !== "EEXIST") throw error;
					if (requestedName !== undefined) throw new Error("A robot or Automation instance already has that name.");
					time += 1000;
				}
			}
		});
		this.changed({ type: "robot-created", id: data.instanceId });
		return instance;
	}

	async rename(agent, name) {
		const root = this.root(name);
		if (name === agent.name) return;
		await this.lock(agent.data.instanceId, () => this.lock("layout", async () => {
			await this.definition(agent);
			await this.vfs.mv(this.root(agent.name), root, { overwrite: false });
		}));
		this.changed({ type: "robot-renamed", id: agent.data.instanceId });
	}

	async definition(agent) {
		const data = await AutomationStorage.loadMind(this.vfs, this.root(agent.name));
		if (data?.instanceId !== agent.data.instanceId) throw new Error("The agent changed. Select it again.");
		return data;
	}

	verifyRun(agent, data, requireAwake = false) {
		if (data.instanceId !== agent.data.instanceId || (data.stopVersion ?? 0) !== (agent.data.stopVersion ?? 0) ||
			(requireAwake && !AutomationStorage.awake(data))) throw new Error("The agent was stopped or replaced.");
	}

	// Validate the run in the same VFS transaction as a write. A Stop in
	// another tab can commit before its BroadcastChannel message arrives.
	runGuard(agent, requireAwake = false, check) {
		return { action: "update", path: this.definitionPath(agent.name), update: previous => {
			const current = AutomationStorage.readDefinition(previous);
			this.verifyRun(agent, current, requireAwake);
			return check?.(current) ?? previous;
		} };
	}

	async logs(agent) {
		const names = await this.fs.readdir(this.root(agent.name) + "Log");
		return names.filter(name => /^\d{4}(?:-\d\d){5}\.json$/.test(name)).map(name => name.slice(0, -5)).sort().reverse();
	}

	async learnedNotes(agent) {
		const root = this.root(agent.name) + "Mind/knowledge/";
		const files = await this.vfs.ls(root);
		return files.flatMap(file => {
			const match = /^(?:Experiences\/)?(\d{4}(?:-\d\d){5})\.md$/.exec(file);
			return match ? [{ path: root + file, log: match[1] }] : [];
		});
	}

	async freeTimestamp(agent, time) {
		const used = new Set(await this.logs(agent));
		for (const { log } of await this.learnedNotes(agent)) used.add(log);
		let date = new Date(time);
		while (used.has(chatTimestamp(date))) date = new Date(date.getTime() + 1000);
		return chatTimestamp(date);
	}

	logPath(agent, stamp) {
		if (!/^\d{4}(?:-\d\d){5}$/.test(stamp)) throw new Error("Select a saved conversation.");
		return this.root(agent.name) + "Log/" + stamp + ".json";
	}

	// Log pointers and failure details belong to the saved conversations, independently of the profile.
	async conversationState(agent) {
		try { return JSON.parse(await this.vfs.getasync(this.root(agent.name) + "conversations.json")); }
		catch (error) { if (error === "Key not found" || error.code === "ENOENT") return {}; throw error; }
	}

	conversationEdit(agent, stamp, manual, failure, { turn = false } = {}) {
		return { action: "update", path: this.root(agent.name) + "conversations.json", update(raw) {
			const state = JSON.parse(raw ?? "{}");
			state.activityLog = stamp;
			if (turn) state.lastTurnLog = stamp;
			if (manual) state.manualLog = stamp;
			if (failure) (state.failures ??= {})[stamp] = failure;
			else if (state.failures) delete state.failures[stamp];
			return JSON.stringify(state);
		} };
	}

	async newLog(agent) {
		const stamp = await this.lock("layout", async () => {
			await this.definition(agent);
			const key = await this.freeTimestamp(agent, Date.now());
			const edit = this.conversationEdit(agent, key, true);
			await this.fs.updateWithFiles(edit.path, edit.update, [this.runGuard(agent), { action: "create", path: this.logPath(agent, key), value: "[]" }]);
			return key;
		});
		this.changed();
		return stamp;
	}

	async deleteLog(agent, stamp, expected) {
		const path = this.logPath(agent, stamp);
		await this.lock(agent.data.instanceId, () => this.lock("layout", async () => {
			const history = new AutomationHistory(this, agent);
			const state = await history.read();
			state.sessions = state.sessions.filter(session => session.log !== stamp);
			await this.fs.updateWithFiles(this.root(agent.name) + "pending.json", previous =>
				JSON.stringify(JSON.parse(previous ?? "[]").filter(ticket => sensorTicket(ticket).log !== stamp)), [
					this.runGuard(agent), history.edit(state),
					{ action: "update", path, update(source) {
						if (typeof source !== "string" || source !== expected) throw new Error("The log changed. Review it before deleting.");
						return source;
					} },
					{ action: "remove", path }
				]);
		}));
		this.changed({ type: "log-deleted", id: agent.data.instanceId, log: stamp });
	}

	// One receipt means that the agent owns a durable log and a pending turn.
	// Use the instance ID across renames. Chat has its own independent cursor.
	targets(agents, reading) {
		if (sensorExpiry(reading) <= Date.now()) return [];
		return agents.filter(({ data }) => AutomationStorage.awake(data) && AutomationStorage.acceptsInput(data, reading.sensor, reading) &&
			!reading.agentReceipts?.some(receipt => receipt.instanceId === data.instanceId));
	}

	inputGuard(agent, reading) {
		return { action: "update", path: this.definitionPath(agent.name), update: previous => {
			const data = AutomationStorage.readDefinition(previous);
			if (data.instanceId !== agent.data.instanceId || !AutomationStorage.awake(data) ||
				!AutomationStorage.acceptsInput(data, reading.sensor, reading) ||
				data.sensorConfig?.[reading.sensor]?.prompts?.action !== agent.data.sensorConfig?.[reading.sensor]?.prompts?.action) {
				throw Object.assign(new Error("Agent subscriptions changed."), { code: "ESTALE" });
			}
			return previous;
		} };
	}

	async handoff(reading, attachments, targets, signal) {
		const files = [], receipts = [];
		if (!targets.length) return { files, receipts };
		const entry = await sensorInputEntry(reading, undefined, signal);
		if (attachments) entry.attachments = attachments;
		for (const agent of targets) {
			const prompt = agent.data.sensorConfig?.[reading.sensor]?.prompts?.action ?? reading.automationPrompt;
			const messages = chatTurnMessages([{ ...entry, prompt }], true);
			const placement = await new AutomationHistory(this, agent).place(reading, messages);
			files.push(...placement.files);
			receipts.push({ instanceId: agent.data.instanceId, name: agent.name, log: placement.log, receivedAt: Date.now() });
		}
		return { files, receipts };
	}

	// Before receipts existed, a pending sensor row could already have been
	// copied into an instance log. Recover that handoff from the seeded tool result.
	async priorReceipt(agent, reading) {
		for (const log of await this.logs(agent)) {
			const source = await this.vfs.getasync(this.logPath(agent, log));
			if (!source.includes(reading.id)) continue;
			const messages = JSON.parse(source);
			if (sensorObservations(messages).some(({ row }) => row.sensor === reading.sensor && row.id === reading.id)) {
				return { instanceId: agent.data.instanceId, name: agent.name, log };
			}
		}
		// After consolidation the note still owns the original observation IDs.
		for (const { path, log } of await this.learnedNotes(agent)) {
			const note = await this.vfs.getasync(path);
			if (typeof note === "string" && note.split("\n## Sources\n").at(-1).split("\n").some(line => line.endsWith(" · " + reading.sensor + " · " + reading.id))) {
				return { instanceId: agent.data.instanceId, name: agent.name, log };
			}
		}
	}

	// Catch up oldest first. Release the layout lock after each reading so Stop
	// can take effect in the middle of a backlog. Concurrent tabs check receipts again.
	async collect(queue, signal, readings) {
		const available = readings ?? await queue.retained();
		if (!available.length) return false;
		let collected = false;
		const agents = await this.instances();
		for (const reading of available) {
			if (!this.targets(agents, reading).length) continue;
			signal.throwIfAborted();
			await this.deliverLocked(async () => {
				const row = (await queue.stored()).find(item => item.id === reading.id);
				if (!row || sensorExpiry(row) <= Date.now()) return;
				const targets = this.targets(await this.instances(), row);
				if (!targets.length) return;
				const existing = row.automationPrompt ? [] : (await Promise.all(targets.map(agent => this.priorReceipt(agent, row)))).filter(Boolean);
				const fresh = targets.filter(agent => !existing.some(receipt => receipt.instanceId === agent.data.instanceId));
				const attachments = fresh.length && row.imagePath && await queue.imageAttachments(row, signal);
				if (fresh.length && row.imagePath && !attachments) {
					if (sensorExpiry(row) <= Date.now() || !(await queue.stored()).some(item => item.id === row.id)) return;
					throw new Error("The retained " + row.sensor + " snapshot is missing.");
				}
				const { files, receipts } = await this.handoff(row, attachments, fresh, signal);
				files.push(...targets.map(agent => this.inputGuard(agent, row)));
				receipts.push(...existing);
				const ids = new Set(receipts.map(receipt => receipt.instanceId));
				await this.fs.updateWithFiles(queue.path, previous => {
					signal.throwIfAborted();
					const rows = JSON.parse(previous);
					const current = rows.find(item => item.id === row.id);
					if (!current || sensorExpiry(current) <= Date.now() || current.agentReceipts?.some(r => ids.has(r.instanceId))) {
						throw Object.assign(new Error("The reading changed."), { code: "ESTALE" });
					}
					(current.agentReceipts ??= []).push(...receipts);
					return JSON.stringify(rows);
				}, files);
				collected = true;
				queue.changed();
				this.changed();
			});
		}
		return collected;
	}
}
