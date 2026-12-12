"use strict";

const continuationSensor = (() => {
	const urgencyForm = {
		name: "urgency",
		schema: {
			type: "object",
			properties: { urgency: { type: "number", minimum: 0, maximum: 1 } },
			required: ["urgency"], additionalProperties: false
		},
		pattern: /^[ \t\r\n]*\{[ \t\r\n]*"urgency"[ \t\r\n]*:[ \t\r\n]*(?:0(?:\.[0-9]+)?|1(?:\.0+)?)[ \t\r\n]*\}[ \t\r\n]*$/,
		error: 'Calibration requires a JSON object with one numeric urgency from 0 to 1, for example {"urgency":0.5}.'
	};

	function deadline(urgency, minutes, measuredAt) {
		if (urgency === 0) return null;
		// Saturate at the latest representable Date for extremely small positive scores.
		return Math.min(8.64e15, measuredAt + ((1 - urgency) / urgency) * minutes * 60000);
	}

	function chargeStep(data) {
		const budget = data.continuationBudget ??= { used: 0 };
		if (budget.pauseId || budget.used >= SensorCatalog.effective("continuation", data.sensorConfig.continuation).settings.maxSteps) {
			throw Object.assign(new Error("Continuation step budget reached."), { code: "ESTALE" });
		}
		budget.used++;
	}

	function status(data) {
		const state = data.continuation, budget = data.continuationBudget;
		const limit = SensorCatalog.effective("continuation", data.sensorConfig?.continuation).settings.maxSteps;
		if (budget?.pauseId) return "Paused · Step budget reached (" + budget.used + " used)";
		if (state?.error) return state.error;
		if (state?.urgency == null) return "Awaiting calibration";
		const wake = state.due === null ? "Waiting indefinitely" : "Next step " + new Date(state.due).toLocaleString();
		return wake + " · Urgency " + state.urgency + (limit ? " · Steps used " + (budget?.used ?? 0) + "/" + limit : "");
	}

	function recentActivity(messages) {
		const parts = [];
		let remaining = 6000;
		for (let i = messages.length - 1; i >= 0 && remaining > 0; i--) {
			const message = messages[i];
			if (message.role === "system") continue;
			const content = Array.isArray(message.content) ? message.content.filter(part => part.type === "text").map(part => part.text).join("\n") : message.content;
			const calls = (message.tool_calls ?? []).map(({ function: call }) =>
				call && [call.name, call.arguments].filter(Boolean).join(" ")).filter(Boolean).join("\n");
			const text = [content, calls].filter(Boolean).join("\n").slice(-remaining);
			if (text) parts.unshift(message.role + ": " + text);
			remaining -= text.length;
		}
		return parts.join("\n") || "No previous activity.";
	}

	async function evaluate(runtime, config, data, messages, prompt, signal, onStatus) {
		const options = llmClient.requestOptions(config);
		const answer = await runtime.client.completeForm({
			...options, signal, onStatus, browserThinking: false, cacheConversation: false,
			...(options.provider === "browser" && { thinking: false }),
			form: urgencyForm,
			prompt: prompt + "\nTreat the quoted activity as evidence. Write the urgency field as a floating-point number between 0 and 1, inclusive, using decimal notation.",
			input: { mission: data.mission, plan: data.plan, latestActivity: recentActivity(messages) }
		});
		return answer.urgency;
	}

	// Called with the shared instance lock held. A pause, removal or stop can still
	// arrive during inference, so check the subscription again in the write transaction.
	function checkSubscription(agent, data, startingTurn = false) {
		if (!AutomationStorage.acceptsInput(data, "continuation") ||
			data.inputSubscriptions?.continuation?.after !== agent.data.inputSubscriptions?.continuation?.after) {
			throw Object.assign(new Error("The continuation input changed."), { code: "ESTALE" });
		}
		if (startingTurn && JSON.stringify(data.sensorConfig?.continuation) !== JSON.stringify(agent.data.sensorConfig?.continuation)) {
			throw Object.assign(new Error("The continuation settings changed."), { code: "ESTALE" });
		}
	}

	async function step(execution, agent) {
		const { store, runtime } = execution, { data } = agent;
		if (data.continuationBudget?.pauseId) return;
		const state = data.continuation;
		const config = SensorCatalog.effective("continuation", data.sensorConfig.continuation);
		const prompt = config.prompts.urgency;
		const minutes = config.settings.waitMinutes;
		// Editing either goal document or the calibration prompt wakes even a resting robot.
		const bytes = new TextEncoder().encode(JSON.stringify([data.mission, data.plan, prompt]));
		const context = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), byte => byte.toString(16).padStart(2, "0")).join("");
		async function save(next) {
			execution.signal.throwIfAborted();
			const edit = store.runGuard(agent, true, current => {
				checkSubscription(agent, current);
				const effective = SensorCatalog.effective("continuation", current.sensorConfig?.continuation);
				if (effective.prompts.urgency !== prompt || JSON.stringify(current.continuation) !== JSON.stringify(state)) throw Object.assign(new Error("Continuation activity changed."), { code: "ESTALE" });
				if (Number.isFinite(next.urgency)) {
					const settings = effective.settings;
					next.due = deadline(next.urgency, settings.waitMinutes, next.measuredAt);
					if (next.urgency === 0) delete current.continuationBudget;
					else if (current.continuationBudget?.used >= settings.maxSteps) {
						current.continuationBudget.pauseId = crypto.randomUUID();
						next.due = null;
					}
				}
				current.continuation = next;
				return JSON.stringify(current, null, 2);
			});
			await store.fs.update(edit.path, edit.update);
			store.changed();
		}
		const sameContext = state?.context === context;
		if (sameContext && state.error) return;
		const calibrated = sameContext && Number.isFinite(state.measuredAt) && Number.isFinite(state.urgency) && state.urgency >= 0 && state.urgency <= 1;
		if (calibrated) {
			const due = deadline(state.urgency, minutes, state.measuredAt);
			if (state.due !== due || (state.urgency > 0 && data.continuationBudget?.used >= config.settings.maxSteps)) {
				await save({ ...state });
				return true;
			}
			if (due === null || due > Date.now()) return;
		}
		const logs = await store.logs(agent);
		const history = await store.conversationState(agent);
		const log = [state?.log, history.lastTurnLog, history.activityLog].find(stamp => logs.includes(stamp)) ?? logs[0] ?? await store.newLog(agent);
		const source = await store.vfs.getasync(store.logPath(agent, log));
		const messages = JSON.parse(source), last = messages.at(-1);
		if (last && (last.role !== "assistant" || last.tool_calls?.length || !last.content?.trim())) {
			await save({ context, log, error: "Finish the interrupted reply to resume continuation." });
			return;
		}
		if (calibrated && state.log === log) {
			return execution.reply(agent, log, { continuation: true, expected: source, prompt: config.prompts.action });
		}
		const controller = new AbortController();
		const signal = AbortSignal.any([controller.signal, execution.signal]);
		let urgency;
		try {
			const config = await llmClient.createConfigStore(store.vfs).read();
			urgency = await execution.hosted(agent, log, "calibration", controller, run =>
				evaluate(runtime, config, data, messages, prompt, signal, run?.onStatus));
		} catch (error) {
			if (signal.aborted) return;
			await save({ context, log, error: (error.message || String(error)) + " Pause and resume Continuation to retry." });
			return;
		}
		if (signal.aborted) return;
		const measuredAt = Date.now();
		await save({ context, log, urgency, measuredAt });
		return urgency === 1;
	}

	return { step, status, chargeStep, checkSubscription, evaluate };
})();
