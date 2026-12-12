"use strict";

function mountRobotAgent(item, store, runtime, onAgent, signal, onRemoved) {
	const byId = name => document.getElementById("robot-" + name);
	const panel = byId("console");
	const state = byId("run-state"), power = byId("power"), powerState = byId("power-state");
	const prompt = byId("latest-prompt"), reply = byId("latest-reply"), error = byId("agent-error");
	const learningStatus = byId("learning-status"), retryLearning = byId("retry-learning");
	const form = byId("message"), input = byId("message-input"), send = byId("message-send");
	const activationHelp = byId("activation-help"), activationDialog = byId("activation-dialog");
	const id = item.data.instanceId;
	const content = message => Array.isArray(message?.content)
		? message.content.filter(part => part.type === "text").map(part => part.text).join("\n") : message?.content ?? "";
	let current = item, stamp, loaded, refreshTask, switching = false, submitting = false;
	let activating = false, view, resumeLog, displayedFailure;
	const execution = new AutomationExecution(runtime, { host: "Dashboard", signal, refresh: tick, beginReply,
		finishReply(run, agent, log, failure) {
			if (failure) error.textContent = failure;
			if (run.recordedFailure) displayedFailure = failure;
		} });

	function showState(mode, label) {
		if (panel.dataset.mode !== mode) panel.dataset.mode = mode;
		if (state.textContent !== label) state.textContent = label;
	}

	function controls() {
		const awake = AutomationStorage.awake(current.data);
		const powerLabel = awake ? "Robot online" : "Robot offline";
		if (powerState.textContent !== powerLabel) powerState.textContent = powerLabel;
		byId("power-panel").dataset.active = String(awake);
		byId("power-label").textContent = awake ? "Terminate Robot" : "Activate Robot";
		power.disabled = switching;
		const running = execution.runs.get(id);
		const externalBusy = !!view?.active && !running;
		retryLearning.hidden = !awake || !execution.learning.has(id) || Boolean(running) || externalBusy;
		byId("new-conversation").disabled = switching || submitting || !!running || externalBusy;
		byId("continue").hidden = !awake || !resumeLog || switching || submitting || !!running || externalBusy;
		activationHelp.hidden = awake || switching;
		input.placeholder = awake ? "" : "Activate Robot to send a message";
		if (activationHelp.hidden && activationDialog.open) activationDialog.close();
		input.disabled = send.disabled = !view || !awake || switching;
		if (running?.stage) showState("generating", running.stage);
		else if (running?.kind === "calibration") showState("generating", "Calibrating continuation urgency…");
		else if (running?.learning) showState("learning", "Learning from sensor history…");
		else if (!running) {
			if (externalBusy) showState("shared", view.active.host + " · " + view.active.kind + " in another tab");
			else if (error.textContent === "Reply stopped.") showState("idle", "Reply stopped");
			else if (error.textContent) showState("attention", "Needs attention");
			else showState("idle", awake ? "Idle" : "Awaiting activation");
		}
	}

	function linkLog(control, log, label) {
		control.hidden = !log;
		if (!log) { control.removeAttribute("href"); return; }
		control.href = "robot_build_automation.html?" + new URLSearchParams({ name: current.name, log });
		control.textContent = label + " · " + log;
	}

	async function latest() {
		try { return { ...current, data: await store.definition(current) }; }
		catch (failure) {
			const renamed = (await store.instances()).find(agent => agent.data.instanceId === id);
			if (renamed) return renamed;
			onRemoved();
			throw failure;
		}
	}

	const toolLog = byId("tool-log");
	function showCalls(calls, results) {
		toolLog.replaceChildren();
		for (const call of calls) {
			const result = results.find(item => item.tool_call_id === call.id);
			toolLog.append(robotElement("li", call.function.name + " · " + (result?.content?.slice(0, 320) || "Running…")));
		}
		if (!calls.length) toolLog.append(robotElement("li", "No calls in this turn."));
	}
	function showLog(messages) {
		const turn = messages.findLastIndex(message => message.role === "user" ||
			(message.role === "tool" && message.sensorReading));
		const exchange = turn < 0 ? [] : messages.slice(turn + 1);
		const review = exchange.at(-1)?.fileReview;
		renderProjectFileReview(byId("file-review"), review, store.root(current.name) + "Mind/");
		if (turn < 0) {
			prompt.textContent = "Waiting for input.";
			reply.textContent = "Waiting for a reply.";
			prompt.setAttribute("data-empty", "");
			reply.setAttribute("data-empty", "");
			showCalls([], []);
			return;
		}
		showCalls(exchange.flatMap(message => message.tool_calls ?? []).filter(call => !WorkstationToolRegistry.sensorLabel(call.function.name)),
			exchange.filter(message => message.role === "tool"));
		const reading = sensorObservations(messages.slice(turn)).find(observation => observation.start === 0)?.row;
		prompt.textContent = reading?.sensor === "terminal" ? reading.text : content(messages[turn]);
		prompt.removeAttribute("data-empty");
		const answer = exchange.filter(message => message.role === "assistant")
			.map(content).filter(Boolean).join("\n\n");
		reply.toggleAttribute("data-empty", !answer);
		reply.textContent = answer || "Waiting for a reply.";
	}

	function refresh() {
		return refreshTask ??= readState().finally(() => { refreshTask = undefined; });
	}

	async function readState() {
		if (signal.aborted) return;
		try {
			current = await latest();
			if (signal.aborted) return;
			onAgent(current, activating);
			view = await execution.view(current);
			if (signal.aborted) return;
			const { pending, active, activityLog, manualLog } = view;
			execution.checkVersion(id, current.data.stopVersion ?? 0, current.data);
			const head = pending.map(sensorTicket)[0];
			byId("pending-turns").textContent = pending.length + " pending sensor turn" + (pending.length === 1 ? "" : "s") +
				(head ? " · " + AutomationExecution.ticketStatus(head) : "");
			linkLog(byId("pending-log"), head?.log, "Open pending turn");
			linkLog(byId("manual-log"), manualLog, "Manual conversation");
			linkLog(byId("activity-log"), activityLog, active ? active.host + " · " + active.kind : "Activity log");
			const problem = execution.learning.get(id);
			learningStatus.textContent = problem ? "Learning paused. " + problem.message : "";
			linkLog(byId("learning-log"), problem?.log, "Open learning log");
			resumeLog = head?.log;
			const running = execution.runs.get(id);
			if (!running && activityLog) {
				const source = await store.vfs.getasync(store.logPath(current, activityLog));
				if (!execution.runs.has(id)) {
					const savedFailure = view.failures[activityLog];
					if (savedFailure || error.textContent === displayedFailure) error.textContent = savedFailure || "";
					displayedFailure = savedFailure;
					const messages = JSON.parse(source);
					const last = messages.at(-1);
					if (!resumeLog && last && (last.role !== "assistant" || last.tool_calls?.length)) resumeLog = activityLog;
					if (source !== loaded || stamp !== activityLog) showLog(messages);
					stamp = activityLog;
					loaded = source;
				}
			} else if (!running && !activityLog) { stamp = loaded = undefined; showLog([]); }
			controls();
		} catch (failure) { if (!signal.aborted) error.textContent = failure.message || String(failure); }
	}

	function beginReply() {
		let streaming = "";
		const calls = [], results = [];
		error.textContent = "";
		loaded = undefined;
		showState("generating", "Generating a reply…");
		controls();
		return {
			onSaved(messages) { showLog(messages); },
			onToolStart(call) {
				calls.push(call);
				showCalls(calls, results);
				showState("generating", call.function.name === "emit_question" ? "Waiting for your answer…" : "Using " + call.function.name);
			},
			onToolResult(call, result) { results.push(result); showCalls(calls, results); },
			onRound() { streaming = ""; showState("generating", "Generating a reply…"); },
			onRestart() { streaming = ""; },
			onStatus(message) { showState("generating", message || "Generating a reply…"); },
			onToken(text) {
				streaming += text;
				reply.removeAttribute("data-empty");
				reply.textContent = streaming;
			}
		};
	}

	retryLearning.onclick = () => execution.retryLearning(current);

	power.onclick = async () => {
		if (switching) return;
		const awake = !AutomationStorage.awake(current.data);
		activating = awake;
		switching = true;
		controls();
		try {
			const agent = await latest();
			await store.setAwake(agent, awake);
			if (!awake) execution.runs.get(id)?.controller.abort();
			current = await latest();
			onAgent(current, activating);
		} catch (failure) { error.textContent = failure.message || String(failure); }
		finally { switching = activating = false; controls(); }
	};

	activationHelp.onclick = () => {
		if (!activationHelp.hidden && !activationDialog.open) activationDialog.showModal();
	};
	byId("activate-for-message").onclick = () => {
		activationDialog.close();
		if (!AutomationStorage.awake(current.data) && !switching) power.click();
	};

	async function conversationAction(action) {
		if (switching || execution.runs.has(id) || view?.active || submitting) return;
		submitting = true;
		controls();
		error.textContent = "";
		try { await action(); }
		catch (failure) { if (!signal.aborted) error.textContent = failure.message || String(failure); }
		finally {
			await refreshTask;
			await refresh();
			submitting = false;
			controls();
		}
	}
	form.onsubmit = event => {
		event.preventDefault();
		const text = input.value.trim();
		if (!text || !AutomationStorage.awake(current.data)) return;
		const log = view?.manualLog;
		input.value = "";
		let saved = false;
		void execution.manual(current, log, { prompt: text, onPromptSaved() { saved = true; } }, { requireAwake: true })
			.catch(failure => { if (!signal.aborted) error.textContent = failure.message || String(failure); })
			.finally(() => {
				if (!saved && !signal.aborted) input.value = [text, input.value].filter(Boolean).join("\n");
			});
	};
	byId("new-conversation").onclick = () => conversationAction(() => store.newLog(current));
	byId("continue").onclick = () => {
		const log = resumeLog;
		if (log) void conversationAction(() => execution.manual(current, log, { expected: log === stamp ? loaded : undefined }, { requireAwake: true }));
	};
	function tick() {
		void refresh().then(() => execution.drain(current)).catch(failure => {
			if (!signal.aborted) error.textContent = failure.message || String(failure);
		});
	}
	const timer = setInterval(tick, 1750);
	store.channel?.addEventListener("message", ({ data }) => {
		if (data?.id === id && data.type === "lifecycle") execution.checkVersion(id, data.version);
		tick();
	}, { signal });
	signal.addEventListener("abort", () => clearInterval(timer), { once: true });
	controls();
	tick();
	return tick;
}
