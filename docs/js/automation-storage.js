"use strict";

class AutomationStorage {
	constructor(vfs) {
		this.vfs = vfs;
		this.fs = vfs.fileSystem;
		try { this.channel = new BroadcastChannel(vfs.databaseName + ":automation"); }
		catch { this.channel = null; }
	}

	static localLocks = new Map();

	lock(key, task) {
		return AutomationStorage.lock(this.vfs, key, task);
	}

	static lock(vfs, key, task) {
		const name = vfs.databaseName + ":automation:" + key;
		if (navigator.locks) return navigator.locks.request(name, task);
		const previous = AutomationStorage.localLocks.get(name) ?? Promise.resolve();
		const result = previous.catch(() => {}).then(task);
		AutomationStorage.localLocks.set(name, result);
		return result.finally(() => {
			if (AutomationStorage.localLocks.get(name) === result) AutomationStorage.localLocks.delete(name);
		});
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

	async setAwake(agent, awake) {
		const data = await this.lock("layout", () => this.fs.update(this.root(agent.name) + "definition.json", source => {
			const current = JSON.parse(source);
			if (current.instanceId !== agent.data.instanceId) throw new Error("The agent changed.");
			if (AutomationStorage.awake(current) === awake) return source;
			current.awake = awake;
			if (!awake) current.stopVersion = (current.stopVersion ?? 0) + 1;
			return JSON.stringify(current, null, 2);
		}));
		const current = JSON.parse(data);
		const event = { type: "lifecycle", id: current.instanceId, version: current.stopVersion ?? 0, awake };
		this.changed(event);
		return event;
	}

	root(name) {
		if (typeof name !== "string" || !name.trim() || name === "." || name === ".." || /[/\\\x00-\x1f\x7f]/u.test(name)) {
			throw new Error("Enter a single folder name.");
		}
		return "/Agents/" + name + "/";
	}

	instances() { return AutomationStorage.instances(this.vfs); }

	static async hasPending(vfs, agent) {
		try { return JSON.parse(await vfs.getasync("/Agents/" + agent.name + "/pending.json")).length > 0; }
		catch (error) { if (error === "Key not found" || error?.code === "ENOENT") return false; throw error; }
	}

	static async instances(vfs) {
		let names;
		try { names = await vfs.fileSystem.readdir("/Agents"); }
		catch (error) { if (error?.code === "ENOENT") return []; throw error; }
		const agents = await Promise.all(names.map(async name => {
			let data;
			try { data = JSON.parse(await vfs.getasync("/Agents/" + name + "/definition.json")); }
			catch (error) {
				if (error === "Key not found" || ["ENOENT", "ENOTDIR"].includes(error?.code) || error instanceof SyntaxError) return;
				throw error;
			}
			if (typeof data?.instanceId === "string" && typeof data.source === "string" &&
				data.source.startsWith("Automation/") && Array.isArray(data.sensors)) return { name, data };
		}));
		return agents.filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
	}

	async create(source) {
		const library = await AgentDefinitions.open(new WorkspaceConfigStore(this.vfs));
		if (!AgentDefinition.isAutomation(source) || !library.names().has(source)) throw new Error("Choose an Automation definition.");
		const record = library.record(source, library.config);
		new AgentDefinition(source, record);
		const data = { ...record, source, instanceId: crypto.randomUUID(), awake: false, stopVersion: 0 };
		const instance = await this.lock("layout", async () => {
			let time = Date.now();
			for (;;) {
				const timestamp = chatTimestamp(new Date(time));
				const name = AgentDefinition.localName(source) + "-" + timestamp;
				const entries = ["Log/", "History/", "Knowledge/"].map(path => ({ path, value: "" }));
				entries.push({ path: "sensor-history.json", value: "[]" }, { path: "definition.json", value: JSON.stringify(data, null, 2) },
					{ path: "Log/" + timestamp + ".json", value: "[]" });
				try {
					await this.vfs.addFolderTree(name, entries, { parent: "/Agents/", exclusive: true });
					return { name, data };
				} catch (error) {
					if (error?.code !== "EEXIST") throw error;
					time += 1000;
				}
			}
		});
		this.changed();
		return instance;
	}

	async rename(agent, name) {
		const root = this.root(name);
		if (name === agent.name) return;
		await this.lock(agent.data.instanceId, () => this.lock("layout", async () => {
			await this.definition(agent);
			await this.vfs.mv(this.root(agent.name), root, { overwrite: false });
		}));
		this.changed();
	}

	async definition(agent) {
		const data = JSON.parse(await this.vfs.getasync(this.root(agent.name) + "definition.json"));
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
		return { action: "update", path: this.root(agent.name) + "definition.json", update: previous => {
			const current = JSON.parse(previous);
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

	async newLog(agent) {
		const stamp = await this.lock("layout", async () => {
			await this.definition(agent);
			const key = await this.freeTimestamp(agent, Date.now());
			await this.fs.write(this.logPath(agent, key), "[]", { exclusive: true });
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
		return agents.filter(({ data }) => AutomationStorage.awake(data) && data.sensors.includes(reading.sensor) &&
			!reading.agentReceipts?.some(receipt => receipt.instanceId === data.instanceId));
	}

	async handoff(reading, attachments, targets, signal) {
		const files = [], receipts = [];
		if (!targets.length) return { files, receipts };
		const prompt = reading.automationPrompt ?? sensorPrompt(reading.sensor, (await new WorkspaceConfigStore(this.vfs).read()).pages?.sensorPrompts);
		const entry = await sensorInputEntry(reading, prompt, signal);
		if (attachments) entry.attachments = attachments;
		const messages = chatTurnMessages([entry], true);
		for (const agent of targets) {
			const root = this.root(agent.name);
			const placement = await new AutomationHistory(this, agent).place(reading, messages);
			if (!placement) {
				receipts.push({ name: agent.name, instanceId: agent.data.instanceId, skipped: "busy" });
				continue;
			}
			files.push({ action: "update", path: root + "definition.json", update: previous => {
				const current = JSON.parse(previous);
				if (current.instanceId !== agent.data.instanceId || !AutomationStorage.awake(current) ||
					!current.sensors.includes(reading.sensor)) throw Object.assign(new Error("Agent subscriptions changed."), { code: "ESTALE" });
				return previous;
			} }, ...placement.files);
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
