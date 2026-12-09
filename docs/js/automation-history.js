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

function sensorObservations(messages) {
	const observations = [];
	const calls = new Map();
	for (const [index, message] of messages.entries()) {
		if (message.role === "user" && message.sensorReading?.id) {
			observations.push({ row: message.sensorReading, index, start: index });
			continue;
		}
		for (const call of message.tool_calls ?? []) {
			if (call.function?.name?.startsWith("sensor_")) calls.set(call.id, call.function.name);
		}
		if (message.role !== "tool" || !calls.has(message.tool_call_id)) continue;
		let row;
		try { row = JSON.parse(message.content); } catch { continue; }
		if (typeof row?.sensor === "string" && typeof row.id === "string" &&
			calls.get(message.tool_call_id) === "sensor_" + row.sensor.replaceAll("-", "_")) {
			observations.push({ row, index, start: index - 2 });
		}
	}
	return observations;
}

function sensorTicket(ticket) {
	return typeof ticket === "string" ? { log: ticket } : ticket;
}

function sameSensorTicket(a, b) {
	return a && b && sensorTicket(a).log === sensorTicket(b).log && sensorTicket(a).id === sensorTicket(b).id;
}

class AutomationHistory {
	constructor(store, agent) {
		this.store = store;
		this.agent = agent;
		this.root = store.root(agent.name);
		this.path = this.root + "sensor-history.json";
	}
	async stored() {
		try {
			const source = await this.store.vfs.getasync(this.path);
			return { source, sessions: JSON.parse(source) };
		} catch (error) { if (error !== "Key not found") throw error; }
	}
	async read() {
		const state = await this.stored();
		if (state) return state;
		// Pre-session versions created one log per event. Recover only conversations
		// whose first user turn can be traced to a sensor reading.
		const sessions = [];
		for (const log of (await this.store.logs(this.agent)).reverse()) {
			const source = await this.store.vfs.getasync(this.store.logPath(this.agent, log));
			if (!source.includes('"sensor_') && !source.includes('"sensorReading"')) continue;
			let messages;
			try { messages = JSON.parse(source); } catch { continue; }
			if (!Array.isArray(messages)) continue;
			const observations = sensorObservations(messages);
			const start = messages.findIndex(message => message.role === "user");
			if (start >= 0 && observations[0]?.start === start) sessions.push({ log, closed: true });
		}
		return { source: undefined, sessions };
	}
	edit({ source, sessions }) {
		return { action: "update", path: this.path, update(previous) {
			if (previous !== source) throw Object.assign(new Error("Sensor history changed."), { code: "ESTALE" });
			return JSON.stringify(sessions);
		} };
	}
	policyGuard() {
		return this.store.runGuard(this.agent, true, current => {
			if (JSON.stringify(sensorHistoryPolicy(current)) !== JSON.stringify(sensorHistoryPolicy(this.agent.data))) {
				throw Object.assign(new Error("Sensor history limits changed."), { code: "ESTALE" });
			}
		});
	}
	async place(reading, messages) {
		const state = await this.read();
		const policy = sensorHistoryPolicy(this.agent.data);
		const now = Date.now(), captured = Date.parse(reading.capturedAt) || now;
		let active = state.sessions.at(-1);
		if (active && !active.closed && (now - active.lastDelivery >= policy.idleSeconds * 1000 ||
			Math.abs(captured - active.lastCapture) >= policy.idleSeconds * 1000 || active.count >= policy.maxReadings)) active.closed = true;
		const create = !active || active.closed;
		if (create) {
			active = { log: await this.store.freeTimestamp(this.agent, captured), count: 0 };
			state.sessions.push(active);
		}
		active.count++;
		active.lastCapture = captured;
		active.lastDelivery = now;
		if (active.count >= policy.maxReadings) active.closed = true;
		const path = this.store.logPath(this.agent, active.log);
		if (!create && sensorLogUnfinished(JSON.parse(await this.store.vfs.getasync(path)))) return;
		const write = create ? { action: "create", path, value: JSON.stringify(messages) } :
			{ action: "update", path, update: previous => {
				const history = JSON.parse(previous);
				if (sensorLogUnfinished(history)) throw Object.assign(new Error("Conversation is busy."), { code: "ESTALE" });
				return JSON.stringify([...history, ...messages]);
			} };
		const ticket = { log: active.log, id: messages[0].sensorReading?.id ?? messages[1].tool_calls[0].id };
		return { log: active.log, files: [this.edit(state), write, { action: "update", path: this.root + "pending.json",
			update: previous => {
				if (JSON.parse(previous ?? "[]").length) throw Object.assign(new Error("Agent already has a pending reply."), { code: "ESTALE" });
				return JSON.stringify([ticket]);
			} }] };
	}
}
