"use strict";

function robotSystemPrompt({ systemPrompt, mission, plan }) {
	const sections = [`# Instructions\n\n${systemPrompt}`];
	if (mission?.trim()) sections.push(`# Mission\n\n${mission}`);
	if (plan?.trim()) sections.push(`# Plan\n\n${plan}`);
	return sections.join("\n\n");
}

// Building a registry only describes tools. The inspector reads its schemas without dispatching
// a call, connecting to a server, or acquiring a device.
async function buildRobotReplyTools(profile, data, saved, model, vfs, signal, binding = {}) {
	const toolFree = llmClient.requiresToolFreeChat(model);
	const { store, agent, output, guard, play } = binding;
	const enabledTools = agentEnabledTools(profile, "conversation");
	for (const name of robotMindTools()) enabledTools.add(name);
	// The capability inspector has no live instance. It can list the same tools
	// without obtaining access to files or starting Linux.
	const inspectOnly = () => { throw new Error("Open a robot to use its Mind."); };
	const execution = agent && createProjectExecutionContext({
		vfs, root: store.root(agent.name) + "Mind/", review: binding.review, onStatus: binding.onStatus,
		guard: { path: store.definitionPath(agent.name), robotId: data.instanceId, stopVersion: data.stopVersion ?? 0 }
	});
	const registry = await WorkstationToolRegistry.forProfile({ profile, libraryVfs: vfs,
		vfs: execution?.files ?? inspectOnly, runBash: execution?.runBash ?? inspectOnly,
		readInstanceTools: agent ? async () => (await store.definition(agent)).tools : async () => data.tools,
		enabledTools: toolFree ? new Set() : enabledTools }, toolFree ? undefined : saved, signal);
	if (!toolFree) {
		registerRobotEmitterTools(registry, output, saved, agent, guard, play, data);
		if (Object.keys(data.sensorConfig ?? {}).length) {
			registry.register({ type: "function", function: { name: "read_sensor_configuration",
				description: "Read this robot’s activated sensors with their prompts and typed settings.",
				parameters: { type: "object", properties: {}, additionalProperties: false }
			} }, async () => (await store.definition(agent)).sensorConfig ?? {});
			const settingValue = { anyOf: [{ type: "number" }, { type: "string" }, { type: "array", items: { type: "string" } }] };
			registry.register({ type: "function", function: { name: "edit_sensor_setting",
				description: "Change one setting on this robot. Read its sensor configuration first and supply the previous value. Only the operator can set the autonomous step limit.",
				parameters: { type: "object", properties: { sensor: { type: "string" }, key: { type: "string" }, previous: settingValue, value: settingValue },
					required: ["sensor", "key", "previous", "value"], additionalProperties: false }
			} }, async ({ sensor, key, previous, value }, { signal }) => {
				if (SensorCatalog.definitions.get(sensor)?.settings[key]?.operatorOnly) throw new Error("Only the operator can change this setting.");
				await store.saveSensorConfig(agent, sensor, [{ group: "settings", key, before: previous, value }], signal);
				return "Sensor setting saved.";
			});
			registry.register({ type: "function", function: { name: "read_sensor_prompts",
				description: "Read this robot’s saved sensor instructions, keyed by prompt name.",
				parameters: { type: "object", properties: {}, additionalProperties: false }
			} }, async () => SensorCatalog.savedPrompts(await store.definition(agent)));
			registry.register({ type: "function", function: { name: "edit_sensor_prompt",
				description: "Edit one of this robot’s activated sensor prompts. Use read_sensor_prompts to get its key and current text first.",
				parameters: { type: "object", properties: { key: { type: "string" }, previous: { type: "string" }, prompt: { type: "string" } },
					required: ["key", "previous", "prompt"], additionalProperties: false }
			} }, async ({ key, previous, prompt }, { signal }) => {
				await store.saveSensorPrompt(agent, key, previous, prompt, signal);
				return "Sensor prompt saved.";
			});
		}
	}
	const tools = registry.listTools(agentSettings(saved).toolDescriptions)
		.filter(tool => tool.function.name !== "ask_experts" || llmClient.hasExpertPanel(model));
	return { registry, tools, toolFree, execution };
}

function nextAutomationTicket(inbox, now = Date.now()) {
	const seen = new Set();
	let retryAt;
	for (const entry of inbox) {
		const { log, paused, retryAt: deadline } = sensorTicket(entry);
		if (seen.has(log)) continue;
		seen.add(log);
		if (paused) continue;
		if (!deadline || deadline <= now) return { ticket: entry };
		retryAt = Math.min(retryAt ?? Infinity, deadline);
	}
	return { retryAt };
}

// Keep whole turns, including matching tool calls and results. Persist the full
// transcript; only the inference projection drops the oldest turns.
function recentSensorContext(history) {
	const turns = [];
	for (const message of history) {
		if (message.role === "user" || !turns.length) turns.push([]);
		turns.at(-1).push(message);
	}
	let serializedSize = 0, textSize = 0;
	for (let i = turns.length - 1; i >= 0; i--) {
		const turn = turns[i];
		serializedSize += JSON.stringify(turn).length;
		textSize += JSON.stringify(turn, (key, value) => key === "image_url" ? undefined : value).length;
		if (i < turns.length - 1 && (serializedSize > 1000000 || textSize > 16000)) return turns.slice(i + 1).flat();
	}
	return history;
}

class AutomationRuntime {
	constructor(storage, emitters, playEmitter) {
		this.storage = storage;
		this.emitters = emitters;
		this.playEmitter = playEmitter;
		this.client = llmClient.create({ readApiKey: readLLMApiKey });
	}

	async pending(agent) {
		try { return JSON.parse(await this.storage.vfs.getasync(this.storage.root(agent.name) + "pending.json")); }
		catch (error) { if (error === "Key not found") return []; throw error; }
	}

	// Older versions removed tickets before inference. Restore missing tickets
	// from sensor turns, even when a later turn in the same log already has a reply.
	async recoverPending(agent) {
		const store = this.storage;
		const history = await new AutomationHistory(store, agent).read();
		const logs = new Set(await store.logs(agent));
		const unanswered = [];
		for (const { log } of history.sessions) {
			if (!logs.has(log)) continue;
			const messages = JSON.parse(await store.vfs.getasync(store.logPath(agent, log)));
			for (const { index } of sensorObservations(messages)) {
				const message = messages[index];
				const end = messages.findIndex((m, n) => n > index && m.role === "user");
				const last = messages[(end < 0 ? messages.length : end) - 1];
				if (last.role === "assistant" && !last.tool_calls?.length && last.content?.trim()) continue;
				unanswered.push({ log, id: message.sensorReading?.id ?? message.tool_call_id });
			}
		}
		if (!unanswered.length) return;
		await store.fs.updateWithFile(store.root(agent.name) + "pending.json", previous => {
			const queue = JSON.parse(previous ?? "[]");
			// Preserve the original turn order and any backoff or pause already saved.
			const ordered = unanswered.map(ticket => queue.find(other => sameSensorTicket(other, ticket)) ?? ticket);
			const remaining = queue.filter(other => !unanswered.some(ticket => sameSensorTicket(other, ticket) || other === ticket.log));
			return JSON.stringify([...ordered, ...remaining]);
		}, store.runGuard(agent, true));
	}

	async defer(agent, ticket, error, paused) {
		const store = this.storage;
		await store.fs.updateWithFile(store.root(agent.name) + "pending.json", previous => {
			const queue = JSON.parse(previous ?? "[]");
			return JSON.stringify(queue.map(item => {
				if (!sameSensorTicket(item, ticket)) return item;
				const attempts = (item.attempts ?? 0) + 1;
				const retryAt = Date.now() + Math.min(300000, 5000 * 2 ** Math.min(attempts - 1, 6));
				return { ...sensorTicket(item), error, attempts, retryAt, paused };
			}));
		}, store.runGuard(agent));
		store.changed();
	}

	// Direct runtime consumers also mark their receiver busy for sensor delivery.
	reply(agent, stamp, options) {
		const id = agent.data.instanceId;
		return sensorProcessing.run(this.storage.vfs, "agent/" + id, async () => {
			this.storage.changed({ type: "reply-started", id, stamp });
			try { return await this.runReply(agent, stamp, options); }
			finally { this.storage.changed({ type: "reply-ended", id, stamp }); }
		});
	}

	async runReply(agent, stamp, { prompt, pending, manual = false, continuation = false, expected, signal, onToken, onRound, onRestart = onRound, onReasoning, onStatus, onToolStart, onToolResult, onSaved, onPromptSaved }) {
		const store = this.storage;
		const path = store.logPath(agent, stamp);
		const data = await store.definition(agent);
		store.verifyRun(agent, data);
		if (pending && !manual && !AutomationStorage.awake(data)) return;
		const source = await store.vfs.getasync(path);
		if (expected !== undefined && expected !== source) throw new Error("The conversation changed. Review it before sending.");
		const all = JSON.parse(source);
		let end = all.length;
		if (pending && sensorTicket(pending).id) {
			const index = all.findIndex(message => (message.role === "user" && message.sensorReading?.id === pending.id) ||
				(message.role === "tool" && message.tool_call_id === pending.id));
			if (index < 0) throw new Error("The queued reading is missing from its log.");
			const next = all.findIndex((message, offset) => offset > index && message.role === "user");
			if (next >= 0) end = next;
		}
		const messages = all.slice(0, end);
		let baseline = JSON.stringify(messages);
		if (pending && !(await this.pending(agent)).some(ticket => sameSensorTicket(ticket, pending))) return;
		let selectConversation = true;
		async function save(complete = false) {
			const next = JSON.stringify(messages);
			signal.throwIfAborted();
			const files = [store.runGuard(agent, continuation || (!!pending && !manual), current => {
				if (continuation) {
					continuationSensor.checkSubscription(agent, current, selectConversation);
					// Charge exactly once, in the same commit that appends the autonomous prompt.
					if (selectConversation) continuationSensor.chargeStep(current);
				}
				if ((selectConversation || complete) && AutomationStorage.acceptsInput(current, "continuation")) {
					// A new turn supersedes the old timer, including when a tab closes mid-reply.
					current.continuation = { log: stamp };
					return JSON.stringify(current, null, 2);
				}
			})];
			if (selectConversation) files.push(store.conversationEdit(agent, stamp, !continuation && !pending && !sensorObservations(all).length, undefined, { turn: true }));
			if (pending && complete) files.push({ action: "update", path: store.root(agent.name) + "pending.json", update: previous => {
				const queue = JSON.parse(previous ?? "[]");
				if (!queue.some(ticket => sameSensorTicket(ticket, pending))) throw new Error("The reading was already handled.");
				return JSON.stringify(queue.filter(ticket => !sameSensorTicket(ticket, pending)));
			} });
			await store.fs.updateWithFiles(path, previous => {
				signal.throwIfAborted();
				const current = JSON.parse(previous);
				if ((continuation && selectConversation && current.length !== end) || JSON.stringify(current.slice(0, end)) !== baseline) throw new Error("The conversation changed. Reopen this log.");
				// New deliveries can already own the tail. Insert this reply before their prompts.
				return JSON.stringify([...messages, ...current.slice(end)]);
			}, files);
			selectConversation = false;
			baseline = next;
			end = messages.length;
			store.changed();
			onSaved?.(messages);
		}
		// A posted emitter may outlive its tab. Resume the exact assistant call and its
		// saved sibling results before asking the model for another decision.
		const batchStart = messages.findLastIndex(message => message.role !== "tool");
		const intent = messages[batchStart];
		let resumeBatch, batchId;
		if (intent?.emitterBatch && intent.tool_calls?.length) {
			const results = messages.slice(batchStart + 1);
			if (results.some((result, index) => result.tool_call_id !== intent.tool_calls[index]?.id)) throw new Error("Invalid saved tool results in this conversation.");
			if (prompt && results.length < intent.tool_calls.length) throw new Error("Choose Continue reply to finish the interrupted emitter call first.");
			if (!prompt) {
				const { emitterBatch, ...message } = intent;
				if (typeof emitterBatch.id !== "string" || !emitterBatch.id || !Number.isSafeInteger(emitterBatch.used) || emitterBatch.used < 0) {
					throw new Error("Invalid saved emitter call in this conversation.");
				}
				batchId = emitterBatch.id;
				resumeBatch = { ...emitterBatch, message, results };
			}
		}
		if (prompt) {
			messages.push({ role: "user", content: prompt });
			await save();
			onPromptSaved?.();
		} else if (!messages.length) return;
		else if (messages.at(-1).role === "assistant" && !messages.at(-1).tool_calls?.length) {
			if (messages.at(-1).content?.trim()) {
				if (pending) await save(true);
				return;
			}
			messages.pop();
		}
		signal.throwIfAborted();

		const saved = await new WorkspaceConfigStore(store.vfs).read();
		const config = await llmClient.createConfigStore(store.vfs).read();
		const profile = customAgentProfile(new AgentDefinition(data.source, data));
		const settings = agentSettings(saved);
		const review = createChatFileReview(store.vfs, store.root(agent.name) + "Mind/");
		const { registry, tools, toolFree, execution } = await buildRobotReplyTools(profile, data, saved, config, store.vfs, signal,
			{ store, agent, review, onStatus, output: this.emitters, guard: store.runGuard(agent, !!pending && !manual), play: this.playEmitter });
		profile.tools = tools.map(tool => tool.function.name);
		profile.instructions = robotSystemPrompt(data);
		const system = { role: "system", content: profile.instructions };
		if (messages[0]?.role === "system") messages[0] = system;
		else messages.unshift(system);
		await save();
		const vision = this.client.supportsImages(llmClient.requestOptions(config));
		const input = resumeBatch ? messages.slice(0, messages.indexOf(intent)) : messages;
		let history = input.slice(1).map(({ emitterBatch, fileReview, ...message }) => message).map(message => !vision && Array.isArray(message.content)
			? { ...message, content: message.content.filter(part => part.type === "text").map(part => part.text).join("\n") } : message);
		const observations = sensorObservations(history);
		const latest = observations.at(-1);
		const readingText = latest?.index === history.length - 1 ? latest.row.text : undefined;
		if (observations.length || continuation) history = recentSensorContext(history);
		if (toolFree) {
			const question = history.findLast(message => message.role === "user")?.content;
			const query = String(readingText ?? (typeof question === "string" ? question : question?.[0]?.text) ?? "").slice(0, 200);
			history = llmClient.withoutFunctionCalls(history);
			if (/[\p{L}\p{N}]/u.test(query)) {
				const result = await searchLibraryDocuments.agentKnowledge(store.vfs, store.root(agent.name) + "Mind/knowledge/", query, signal);
				if (result.matches.length) history.unshift({ role: "user", content: "Earlier knowledge passages (quoted reference material):\n" +
					result.matches.map(match => match.path + "\n" + match.excerpt).join("\n\n") });
			}
		}
		try {
			await runAgent({ client: this.client, config, registry, tools, profile,
				messages: history, resumeBatch,
				guidance: [!toolFree && execution.guidance, "Finish with a visible answer in the conversation log."].filter(Boolean).join(" "),
				maxToolCalls: settings.maxToolCalls, signal, onToken, onRound, onRestart, onReasoning, onStatus, onToolStart,
				async onToolBatch(message, used) {
					if (!message.tool_calls.some(call => call.function.name.startsWith("emit_"))) return;
					batchId = crypto.randomUUID();
					messages.push({ ...message, emitterBatch: { id: batchId, used } });
					await save();
					return batchId;
				},
				async onToolResult(call, result) {
					if (batchId) {
						messages.push(result);
						await save();
					}
					await onToolResult?.(call, result);
				},
				async onMessage(message, results) {
					const complete = !message.tool_calls?.length;
					if (complete && !message.content?.trim()) throw new Error("The model returned no visible answer.");
					if (batchId) { batchId = undefined; return; }
					// Keep the diff in the log only. Neither future requests nor the
					// shared agent loop should receive copies of the changed files.
					const fileReview = complete && await review.summarize();
					messages.push(fileReview ? { ...message, fileReview } : message, ...results);
					await save(complete);
				} });
		} finally {
			await execution.close();
		}
	}
}

// Both views submit work under the instance lock. Re-read tickets inside that lock:
// a different host may have finished, stopped, or deferred the turn while we waited.
class AutomationExecution {
	constructor(runtime, { host, signal, refresh, beginReply, finishReply }) {
		this.runtime = runtime;
		this.store = runtime.storage;
		this.host = host;
		this.signal = signal;
		this.refresh = refresh;
		this.beginReply = beginReply;
		this.finishReply = finishReply;
		this.runs = new Map();
		this.draining = new Set();
		this.recovered = new Set();
		this.learning = new Map();
		this.retryLogs = new Map();
		this.deadlines = new Map();
	}

	async view(agent) {
		const [logs, history, pending, owners, state] = await Promise.all([this.store.logs(agent),
			new AutomationHistory(this.store, agent).read(), this.runtime.pending(agent), sensorProcessing.active(this.store.vfs),
			this.store.conversationState(agent)]);
		const sensorLogs = new Set(history.sessions.map(session => session.log));
		for (const ticket of pending) sensorLogs.add(sensorTicket(ticket).log);
		const manualLog = logs.includes(state.manualLog) && !sensorLogs.has(state.manualLog)
			? state.manualLog : logs.find(log => !sensorLogs.has(log));
		let active;
		const prefix = "execution/" + encodeURIComponent(agent.data.instanceId) + "/";
		for (const key of owners) if (key.startsWith(prefix)) {
			const [host, kind, log] = key.slice(prefix.length).split("/");
			active = { host, kind, log };
			break;
		}
		const activityLog = active?.log ?? (logs.includes(state.activityLog) ? state.activityLog : logs[0]);
		return { logs, sensorLogs, manualLog, activityLog, active, pending, failures: state.failures ?? {} };
	}

	static ticketStatus(entry) {
		if (!entry) return "";
		const ticket = sensorTicket(entry);
		if (ticket.paused) return (ticket.error || "Reply paused.") + " Choose Continue reply to resume.";
		if (ticket.error) return ticket.error + " · Next attempt " + new Date(ticket.retryAt).toLocaleTimeString();
		return "Waiting for a sensor reply.";
	}

	checkVersion(id, version, data) {
		const run = this.runs.get(id);
		if (run && (run.version !== version || (data && ["calibration", "continuation"].includes(run.kind) &&
			(!AutomationStorage.acceptsInput(data, "continuation") || run.after !== data.inputSubscriptions?.continuation?.after)))) run.controller.abort();
	}

	async hosted(agent, log, kind, controller, task) {
		const id = agent.data.instanceId;
		const run = { stamp: log, kind, after: agent.data.inputSubscriptions?.continuation?.after, version: agent.data.stopVersion ?? 0, controller, text: "",
			...(kind === "learning" && { learning: log }) };
		run.onStatus = message => {
			if (run.stage !== message && this.runs.get(id) === run) {
				run.stage = message;
				this.refresh();
			}
		};
		const key = "execution/" + encodeURIComponent(id) + "/" + this.host + "/" + kind + "/" + log;
		try {
			return await sensorProcessing.run(this.store.vfs, key, async () => {
				this.runs.set(id, run);
				this.store.changed();
				this.refresh();
				return task(run);
			});
		} finally {
			this.runs.delete(id);
			if (!this.signal.aborted) { this.store.changed(); this.refresh(); }
		}
	}

	async reply(agent, log, options) {
		const controller = new AbortController();
		const signal = AbortSignal.any([controller.signal, this.signal]);
		return this.hosted(agent, log, options.continuation ? "continuation" : options.pending ? "sensor" : "manual", controller, async run => {
			const callbacks = this.beginReply(run, agent, log, options);
			let failure, saved = false;
			try {
				await this.runtime.runReply(agent, log, { ...options, ...callbacks, signal,
					onSaved(messages) { saved = true; callbacks.onSaved?.(messages); } });
				return true;
			} catch (error) {
				failure = signal.aborted ? "Reply stopped." : error.message || String(error);
				if ((options.pending || saved) && !this.signal.aborted) {
					const latest = await this.store.definition(agent);
					if ((latest.stopVersion ?? 0) === run.version) {
						if (options.pending) await this.runtime.defer(agent, options.pending, failure, signal.aborted);
						else {
							const edit = this.store.conversationEdit(agent, log, false, failure);
							await this.store.fs.updateWithFile(edit.path, edit.update, this.store.runGuard(agent));
						}
						run.recordedFailure = true;
					}
				}
				return false;
			} finally { if (!this.signal.aborted) this.finishReply(run, agent, log, failure); }
		});
	}

	manual(agent, log, options, { requireAwake = false } = {}) {
		return this.store.lock(agent.data.instanceId, async () => {
			this.signal.throwIfAborted();
			const data = await this.store.definition(agent);
			this.store.verifyRun(agent, data, requireAwake);
			const current = { ...agent, data };
			const waiting = (await this.runtime.pending(current)).filter(ticket => sensorTicket(ticket).log === log);
			if (waiting.length) {
				if (options.prompt && options.expected !== undefined && await this.store.vfs.getasync(this.store.logPath(current, log)) !== options.expected) {
					throw new Error("The conversation changed. Review it before sending.");
				}
				for (const ticket of waiting) {
					if (!await this.reply(current, log, { pending: ticket, manual: true })) return;
				}
				if (!options.prompt) return;
				options = { ...options, expected: await this.store.vfs.getasync(this.store.logPath(current, log)) };
			}
			if (!log) {
				const view = await this.view(current);
				log = view.manualLog ?? await this.store.newLog(current);
			}
			await this.reply(current, log, options);
		});
	}

	retryLearning(agent) {
		const id = agent.data.instanceId;
		this.retryLogs.set(id, this.learning.get(id)?.log);
		this.learning.delete(id);
		this.deadlines.delete(id);
		this.refresh();
	}

	async maintain(agent) {
		const id = agent.data.instanceId;
		if (this.deadlines.get(id) > Date.now()) return;
		const controller = new AbortController();
		const signal = AbortSignal.any([this.signal, controller.signal]);
		try {
			const result = await automationLearning.step(this.runtime, agent, signal,
				(log, task) => {
					this.retryLogs.delete(id);
					return this.hosted(agent, log, "learning", controller, task);
				}, this.retryLogs.get(id));
			const previous = this.learning.get(id);
			if (result.problem) this.learning.set(id, result.problem);
			else this.learning.delete(id);
			if (!result.changed) this.retryLogs.delete(id);
			// Recheck for work introduced by another host, including lost tab-close notifications.
			this.deadlines.set(id, result.changed ? 0 : Math.min(result.deadline ?? Infinity, Date.now() + 1500));
			if (result.changed) this.store.changed();
			if (result.changed || previous?.message !== result.problem?.message) this.refresh();
			return result.changed;
		} catch (error) {
			if (signal.aborted) return;
			this.deadlines.set(id, Date.now() + (error.code === "ESTALE" ? 100 : 60000));
			if (error.code !== "ESTALE") { this.learning.set(id, { message: error.message || String(error) }); this.refresh(); }
		}
	}

	async drain(item) {
		const id = item.data.instanceId;
		if (this.draining.has(id) || this.signal.aborted || !AutomationStorage.awake(item.data)) return;
		this.draining.add(id);
		try {
			let more;
			do {
				more = await this.store.lock(id, async () => {
					if (this.signal.aborted) return;
					const agent = { ...item, data: await this.store.definition(item) };
					if (!AutomationStorage.awake(agent.data)) return;
					if (!this.recovered.has(id)) {
						await this.runtime.recoverPending(agent);
						this.recovered.add(id);
					}
					const inbox = await this.runtime.pending(agent);
					const { ticket } = nextAutomationTicket(inbox);
					if (ticket) {
						await this.reply(agent, sensorTicket(ticket).log, { pending: ticket });
						return true;
					}
					if (await this.maintain(agent)) return true;
					if (!inbox.length && agent.data.sensorConfig?.continuation && AutomationStorage.acceptsInput(agent.data, "continuation")) {
						try { return await continuationSensor.step(this, agent); }
						catch (error) { if (error.code !== "ESTALE" && !this.signal.aborted) throw error; }
					}
				});
			} while (more && !this.signal.aborted);
		} finally { this.draining.delete(id); }
	}
}
