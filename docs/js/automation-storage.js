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
	static localLocks = new Map();

	// Discovery is read-only. Save and export materialize the normalized snapshot.
	static readDefinition(source, { legacyArchive = false } = {}) {
		const data = typeof source === "string" ? JSON.parse(source) : structuredClone(source);
		const record = value => value && typeof value === "object" && !Array.isArray(value);
		if (!record(data)) throw new Error("The agent definition must be an object.");
		if (data.schemaVersion !== undefined && data.schemaVersion !== 1) throw new Error("Unsupported agent schema version " + data.schemaVersion + ".");
		if (!(legacyArchive && data.schemaVersion === undefined && data.instanceId === undefined &&
			typeof data.useCase === "string" && typeof data.systemPrompt === "string") &&
			(typeof data.instanceId !== "string" || !data.instanceId.trim())) throw new Error("Missing instance ID.");
		if (typeof data.source !== "string" || !/^Automation\/[\w-]+$/.test(data.source)) throw new Error("Invalid source profile.");
		if ((data.kind !== undefined && data.kind !== "automation") || data.system === true) throw new Error("Invalid robot profile kind.");
		for (const key of ["useCase", "systemPrompt", "mission", "knowledge"]) {
			if (data[key] === undefined) data[key] = "";
			if (typeof data[key] !== "string") throw new Error("Invalid text field " + key + ".");
		}
		if (!Array.isArray(data.sensors)) throw new Error("The sensors field must be a list.");
		// Keep the full original descriptors even if this installation only understands their tags.
		if (data.legacySensorDescriptors !== undefined && !Array.isArray(data.legacySensorDescriptors)) throw new Error("Invalid legacy sensor descriptors.");
		const descriptors = data.sensors.filter(sensor => typeof sensor !== "string");
		if (descriptors.length) {
			(data.legacySensorDescriptors ??= []).push(...descriptors);
			data.sensors = [...new Set(data.sensors.map(sensor => typeof sensor === "string" ? sensor : sensor?.tag).filter(tag => typeof tag === "string"))];
		}
		if (data.robot !== undefined && (!record(data.robot) || ["wireframe", "symbol", "displayName"].some(key =>
			data.robot[key] !== undefined && typeof data.robot[key] !== "string"))) throw new Error("Invalid robot body.");
		for (const [key, list] of [["tools", data.tools], ["emitters", data.robot?.emitters]]) {
			if (list !== undefined && (!Array.isArray(list) || list.some(item => typeof item !== "string"))) throw new Error("Invalid " + key + " list.");
		}
		if (data.access !== undefined && !["chat", "planner", "builder"].includes(data.access)) throw new Error("Invalid profile access.");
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
		data.schemaVersion = 1;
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
		if (!data.sensors.includes(tag)) return false;
		const subscription = data.inputSubscriptions?.[tag];
		if (subscription?.paused) return false;
		return !reading || !subscription?.after || Date.parse(reading.capturedAt) > subscription.after;
	}

	async setInput(agent, tag, action) {
		if (!/^[a-z][a-z-]*$/.test(tag) || !["assign", "remove", "pause", "resume"].includes(action)) {
			throw new Error("Invalid input subscription.");
		}
		const source = await this.lock("layout", () => this.fs.update(this.definitionPath(agent.name), previous => {
			const data = AutomationStorage.readDefinition(previous);
			if (data.instanceId !== agent.data.instanceId) throw new Error("This robot changed. Reopen its dashboard.");
			const assigned = data.sensors.includes(tag);
			if (action === "assign" && assigned || action === "remove" && !assigned) return previous;
			if (!assigned && action !== "assign") throw new Error("This sensor is no longer assigned.");
			const subscriptions = data.inputSubscriptions ??= {};
			if (action === "remove") {
				data.sensors = data.sensors.filter(key => key !== tag);
				delete subscriptions[tag];
			} else if (action === "pause") subscriptions[tag] = { paused: true };
			else {
				if (action === "resume" && !subscriptions[tag]?.paused) return previous;
				if (action === "assign") data.sensors.push(tag);
				subscriptions[tag] = { after: Date.now() };
			}
			data.inputRevision = (data.inputRevision ?? 0) + 1;
			return JSON.stringify(data, null, 2);
		}));
		this.changed({ type: "robot-inputs", id: agent.data.instanceId });
		return JSON.parse(source);
	}

	static dashboardLock(vfs) { return vfs.databaseName + ":automation-dashboard"; }

	async setAwake(agent, awake, { interrupt = false } = {}) {
		const data = await this.lock("layout", () => this.fs.update(this.definitionPath(agent.name), source => {
			const current = AutomationStorage.readDefinition(source);
			if (current.instanceId !== agent.data.instanceId) throw new Error("The agent changed.");
			if (AutomationStorage.awake(current) === awake && !interrupt) return source;
			current.awake = awake;
			if (!awake) current.stopVersion = (current.stopVersion ?? 0) + 1;
			return JSON.stringify(current, null, 2);
		}));
		const current = JSON.parse(data);
		const event = { type: "lifecycle", id: current.instanceId, version: current.stopVersion ?? 0, awake };
		this.changed(event);
		return event;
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
		const updated = await this.lock("layout", () => this.fs.update(this.definitionPath(agent.name), source => {
			const current = AutomationStorage.readDefinition(source);
			if (current.instanceId !== agent.data.instanceId) throw new Error("The robot changed. Open it again.");
			for (const { field, before, value } of changes) {
				if (!["systemPrompt", "mission", "knowledge"].includes(field) || typeof value !== "string") {
					throw new Error("Choose a robot mind field and enter text.");
				}
				if (field === "systemPrompt" && !value.trim()) throw new Error("Enter instructions for this robot.");
				const saved = (current[field] ?? "").replace(/\r\n?/g, "\n");
				if (saved !== before && saved !== value) {
					const label = field === "systemPrompt" ? "Instructions" : field === "mission" ? "Mission" : "Knowledge";
					throw new Error(label + " changed while you were editing. Copy any text you want to keep, then choose Discard changes to load the saved version.");
				}
				current[field] = value;
			}
			return JSON.stringify(current, null, 2);
		}));
		this.changed({ type: "robot-mind", id: agent.data.instanceId });
		return JSON.parse(updated);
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
		return data;
	}

	root(name) {
		if (typeof name !== "string" || !name.trim() || name === "." || name === ".." || /[/\\\x00-\x1f\x7f]/u.test(name)) {
			throw new Error("Enter a single folder name.");
		}
		return "/Agents/" + name + "/";
	}

	definitionPath(name) { return this.root(name) + AutomationStorage.definitionFile; }

	instances(options) { return AutomationStorage.instances(this.vfs, options); }

	static async hasPending(vfs, agent) {
		try { return JSON.parse(await vfs.getasync("/Agents/" + agent.name + "/pending.json")).length > 0; }
		catch (error) { if (error === "Key not found" || error?.code === "ENOENT") return false; throw error; }
	}

	static async instances(vfs, { includeDamaged = false } = {}) {
		let names;
		try { names = await vfs.fileSystem.readdir("/Agents"); }
		catch (error) { if (error?.code === "ENOENT") return []; throw error; }
		const agents = await Promise.all(names.map(async name => {
			const root = "/Agents/" + name + "/";
			let data, problem;
			let raw;
			try { raw = await vfs.getasync(root + AutomationStorage.definitionFile); }
			catch (error) {
				if (error === "Key not found" || ["ENOENT", "ENOTDIR"].includes(error?.code)) return;
				throw error;
			}
			try {
				data = AutomationStorage.readDefinition(raw);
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
			if (files.includes("Knowledge") && (files.includes("Log") || files.includes("sensor-history.json"))) {
				return { name, problem };
			}
		}));
		return agents.filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
	}

	async create(source, requestedName, overrides = {}) {
		const library = await AgentDefinitions.openRobotLibrary(this.vfs);
		if (!AgentDefinition.isAutomation(source) || !library.names().has(source)) throw new Error("Choose an existing Robot profile.");
		const record = library.record(source, library.config);
		const body = new AgentDefinition(source, record).startingRobotBody(library.config);
		return this.createInstance(source, { ...record, ...overrides, robot: { ...body, ...overrides.robot,
			template: AgentDefinition.localName(source) } }, requestedName);
	}

	async createInstance(source, record, requestedName) {
		if (!AgentDefinition.isAutomation(source)) throw new Error("Choose an existing Robot profile.");
		AgentDefinition.validateName(source);
		if (requestedName !== undefined) this.root(requestedName);
		const data = AutomationStorage.readDefinition({ ...record, source, instanceId: crypto.randomUUID(), awake: false, stopVersion: 0 });
		const instance = await this.lock("layout", async () => {
			let time = Date.now();
			for (;;) {
				const timestamp = chatTimestamp(new Date(time));
				const name = requestedName ?? AgentDefinition.localName(source) + "-" + timestamp;
				const entries = ["Log/", "History/", "Knowledge/"].map(path => ({ path, value: "" }));
				entries.push({ path: "sensor-history.json", value: "[]" }, { path: AutomationStorage.definitionFile, value: JSON.stringify(data, null, 2) },
					{ path: "Log/" + timestamp + ".json", value: "[]" });
				try {
					await this.vfs.addFolderTree(name, entries, { parent: "/Agents/", exclusive: true });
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
		const data = AutomationStorage.readDefinition(await this.vfs.getasync(this.definitionPath(agent.name)));
		if (data.instanceId !== agent.data.instanceId) throw new Error("The agent changed. Select it again.");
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
			check?.(current);
			return previous;
		} };
	}

	async logs(agent) {
		const names = await this.fs.readdir(this.root(agent.name) + "Log");
		return names.filter(name => /^\d{4}(?:-\d\d){5}\.json$/.test(name)).map(name => name.slice(0, -5)).sort().reverse();
	}

	async freeTimestamp(agent, time) {
		const used = new Set(await this.logs(agent));
		try {
			for (const name of await this.fs.readdir(this.root(agent.name) + "Knowledge/Experiences")) used.add(name.replace(/\.md$/, ""));
		} catch (error) { if (error.code !== "ENOENT") throw error; }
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

	conversationEdit(agent, stamp, manual, failure) {
		return { action: "update", path: this.root(agent.name) + "conversations.json", update(raw) {
			const state = JSON.parse(raw ?? "{}");
			state.activityLog = stamp;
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
		if (reading.reviewUntil) return [];
		return agents.filter(({ data }) => AutomationStorage.awake(data) && AutomationStorage.acceptsInput(data, reading.sensor, reading) &&
			!reading.agentReceipts?.some(receipt => receipt.instanceId === data.instanceId));
	}

	inputGuard(agent, reading) {
		return { action: "update", path: this.definitionPath(agent.name), update: previous => {
			const data = AutomationStorage.readDefinition(previous);
			if (data.instanceId !== agent.data.instanceId || !AutomationStorage.awake(data) ||
				!AutomationStorage.acceptsInput(data, reading.sensor, reading)) {
				throw Object.assign(new Error("Agent subscriptions changed."), { code: "ESTALE" });
			}
			return previous;
		} };
	}

	async handoff(reading, attachments, targets, signal) {
		const files = [], receipts = [];
		if (!targets.length) return { files, receipts };
		const prompt = reading.automationPrompt ?? sensorPrompt(reading.sensor, (await new WorkspaceConfigStore(this.vfs).read()).pages?.sensorPrompts);
		const entry = await sensorInputEntry(reading, prompt, signal);
		if (attachments) entry.attachments = attachments;
		const messages = chatTurnMessages([entry], true);
		for (const agent of targets) {
			const placement = await new AutomationHistory(this, agent).place(reading, messages);
			if (!placement) {
				receipts.push({ name: agent.name, instanceId: agent.data.instanceId, skipped: "busy" });
				continue;
			}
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
		const root = this.root(agent.name) + "Knowledge/Experiences/";
		for (const file of await this.vfs.ls(root)) {
			if (!/^\d{4}(?:-\d\d){5}\.md$/.test(file)) continue;
			const note = await this.vfs.getasync(root + file);
			if (note.split("\n## Sources\n").at(-1).split("\n").some(line => line.endsWith(" · " + reading.sensor + " · " + reading.id))) {
				return { instanceId: agent.data.instanceId, name: agent.name, log: file.slice(0, -3) };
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
				const candidates = targets.filter(agent => !existing.some(receipt => receipt.instanceId === agent.data.instanceId));
				const active = await sensorProcessing.active(this.vfs);
				const fresh = [];
				for (const agent of candidates) {
					if (active.has("agent/" + agent.data.instanceId) || await AutomationStorage.hasPending(this.vfs, agent)) {
						existing.push({ name: agent.name, instanceId: agent.data.instanceId, skipped: "busy" });
					} else fresh.push(agent);
				}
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
