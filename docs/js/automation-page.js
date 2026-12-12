"use strict";

// Observe the capture owners without acquiring devices or joining their locks.
function showCaptureOwners(queues, names, output, signal) {
	const sources = new Map();
	let selected = [];
	function render() {
		const activity = selected.map(tag => {
			const phase = tag === "terminal" ? "manual input" : sources.get(tag)?.phase || "no live report";
			return (names.get(tag) ?? tag) + " · " + phase;
		}).join(" / ");
		output.textContent = activity ? "Workspace capture · " + activity : "";
	}
	for (const queue of queues) {
		if (queue.sensor === "terminal" || typeof BroadcastChannel === "undefined") continue;
		let channel;
		try { channel = new BroadcastChannel(queue.captureLock + ".state"); } catch { continue; }
		const source = { channel, lock: queue.captureLock, phase: "" };
		sources.set(queue.sensor, source);
		channel.onmessage = ({ data }) => {
			if (data?.type === "request-activity") return;
			source.phase = data?.type === "capture-activity" ? data.activity : "";
			if (!data) channel.postMessage({ type: "request-activity" });
			if (selected.includes(queue.sensor)) render();
		};
		channel.postMessage({ type: "request-activity" });
	}
	// A tab can close before it announces the release.
	const timer = setInterval(async () => {
		if (!navigator.locks?.query || signal.aborted || !selected.length) return;
		const { held } = await navigator.locks.query();
		if (signal.aborted) return;
		for (const tag of selected) {
			const source = sources.get(tag);
			if (source && !held.some(lock => lock.name === source.lock)) source.phase = "";
		}
		render();
	}, 3000);
	signal.addEventListener("abort", () => {
		clearInterval(timer);
		for (const source of sources.values()) source.channel.close();
	}, { once: true });
	return tags => { selected = tags; render(); };
}

(async () => {
	const el = id => document.getElementById(id);
	const status = message => { el("chat-status").textContent = message; };
	const errorText = error => String(error?.message || error);
	const store = new AutomationStorage(await window.vfsReady);
	const lifetime = new AbortController();
	// A Robot tab can keep an already-open sensor alive for the awake
	// instances this Automation dashboard runs. The browser releases it on exit.
	if (navigator.locks) {
		const closed = new Promise(resolve => lifetime.signal.addEventListener("abort", resolve, { once: true }));
		void navigator.locks.request(AutomationStorage.dashboardLock(store.vfs), { mode: "shared", signal: lifetime.signal }, () => closed)
			.catch(error => { if (!lifetime.signal.aborted) status(errorText(error)); });
	}
	const emitters = new RobotEmitterStore(store.vfs);
	const emitterDialog = el("automation-emitters");
	const emitterActivity = mountEmitterActivity(emitterDialog, emitters, { alertWindow: emitterDialog, signal: lifetime.signal });
	const runtime = new AutomationRuntime(store, emitters, entry => void emitterActivity.play(entry, true));
	el("show-emitters").onclick = () => { if (!emitterDialog.open) emitterDialog.show(); };
	el("close-emitters").onclick = () => emitterDialog.close();
	const sensorNames = WorkstationToolRegistry.sensorSources();
	const queues = [...sensorNames.keys()].map(tag => new SensorDeliveryQueue(store.vfs, tag));
	const showSources = showCaptureOwners(queues, sensorNames, el("capture-status"), lifetime.signal);
	const drafts = new Map(), errors = new Map();
	const execution = new AutomationExecution(runtime, { host: "Automation", signal: lifetime.signal,
		refresh: () => void update(), beginReply, finishReply });
	const running = execution.runs;
	let view, requestedLog = new URLSearchParams(location.search).get("log");

	const policyForm = el("history-policy");
	let shownPolicy, pendingStatus;
	const dialog = el("agent-dialog");
	const renderer = new ChatRenderer({ container: el("chat-log"), status: el("chat-status") });
	await renderer.prepare();
	let agent, log, source, canContinue = false, revision = 0, dialogAgent, disposed = false;
	let selectedId = sessionStorage.getItem("automation.instance");
	let requestedName = new URLSearchParams(location.search).get("name");
	const logKey = (id, stamp) => id + "/" + stamp;
	const selectedKey = () => logKey(selectedId, log);

	const scroll = el("chat-scroll");
	const nearBottom = () => scroll.scrollHeight - scroll.clientHeight - scroll.scrollTop < 50;
	const drawerAvailable = () => getComputedStyle(el("chat-project-toggle")).display !== "none";
	function showAgents(open) {
		el("chat").dataset.projectsOpen = String(open);
		el("chat-project-toggle").setAttribute("aria-expanded", String(open));
	}
	function closeDrawer() {
		if (drawerAvailable()) showAgents(false);
	}
	el("chat-project-toggle").onclick = () => showAgents(el("chat").dataset.projectsOpen !== "true");
	let narrow = drawerAvailable();
	showAgents(!narrow);
	new ResizeObserver(() => {
		const next = drawerAvailable();
		if (next !== narrow) showAgents(!next);
		narrow = next;
	}).observe(el("chat"));
	el("chat-workbench").addEventListener("pointerdown", event => {
		if (!el("chat-project-toggle").contains(event.target)) closeDrawer();
	});
	document.addEventListener("keydown", event => {
		if (event.key === "Escape" && drawerAvailable() && el("chat").dataset.projectsOpen === "true" && !document.querySelector("dialog[open]")) {
			closeDrawer();
			el("chat-project-toggle").focus();
		}
	});
	const header = document.querySelector(".chat-header");
	new ResizeObserver(() => {
		el("chat-projects").style.setProperty("--chat-header-height", header.offsetHeight + "px");
	}).observe(header);
	function sizeViewport() {
		const viewport = window.visualViewport;
		document.body.style.setProperty("--chat-viewport-height", viewport?.scale === 1 ? viewport.height + "px" : "100dvh");
	}
	window.visualViewport?.addEventListener("resize", sizeViewport);
	sizeViewport();

	const stream = document.createElement("div");
	stream.className = "stream-text";
	stream.setAttribute("aria-label", "Current reply");
	function showControls() {
		const run = running.get(selectedId);
		const active = Boolean(log && run?.stamp === log && !run.learning && run.kind !== "calibration");
		const busy = !!(run || view?.active);
		el("delete-log").disabled = !log || view?.active?.log === log || run?.stamp === log;
		el("chat-send").disabled = busy || !agent || !log || !el("chat-input").value.trim();
		el("chat-stop").hidden = !active;
		el("continue").hidden = busy || !(canContinue || pendingStatus);
		el("chat-send").hidden = active;
		const follow = nearBottom();
		const reply = active && el("chat-log").children[run.turn - 1]?.querySelector(".chat-reply");
		if (reply && run.thinking && run.thinking.details.parentNode !== reply) reply.append(run.thinking.details);
		if (active && run.text) {
			if (reply && stream.parentNode !== reply) reply.append(stream);
		} else stream.remove();
		const text = active ? run.text : "";
		if (stream.textContent !== text) {
			stream.textContent = text;
			if (follow) scroll.scrollTop = scroll.scrollHeight;
		}
		const failure = execution.learning.get(selectedId);
		el("retry-learning").hidden = !failure || !agent || !AutomationStorage.awake(agent.data);
		el("learning-status").textContent = (failure && "Learning paused. " + failure.message) ?? (run?.learning ? "Learning from " + run.learning + "…" : "");
		const idleStatus = failure && !el("experience-settings").open ? "Learning paused. Open Log settings for details." : "";
		const runStatus = run?.kind === "calibration" ? "Calibrating continuation urgency…" : active ? "Waiting for the robot…" : run?.learning ? "Learning from sensor history…" : run ? "The robot is replying in another log." : "";
		status(run?.stage || runStatus || pendingStatus || errors.get(selectedKey()) || view?.failures?.[log] || idleStatus);
	}

	function unfinished(messages) {
		const last = messages.at(-1);
		return last && (last.role !== "assistant" || last.tool_calls?.length);
	}

	function element(tag, className, text) {
		const node = document.createElement(tag);
		node.className = className;
		if (text) node.textContent = text;
		return node;
	}

	function drawMessages(messages, switched) {
		const follow = switched || nearBottom();
		const openThinking = new Set(switched ? [] : [...el("chat-log").querySelectorAll(".chat-reasoning[open]")]
			.map(details => details.dataset.messageIndex));
		const turns = document.createDocumentFragment();
		let article, replies;
		for (const [index, message] of messages.entries()) {
			if (message.role === "system") continue;
			if (message.role === "user" || !article) {
				article = element("article", "chat-turn");
				turns.append(article);
				const assistant = element("div", "chat-assistant");
				assistant.setAttribute("role", "group");
				assistant.setAttribute("aria-label", "Robot");
				const avatar = element("span", "chat-avatar");
				avatar.setAttribute("aria-hidden", "true");
				replies = element("div", "chat-reply");
				assistant.append(avatar, replies);
				article.append(assistant);
			}
			if (message.role === "user") {
				const user = element("div", "chat-user");
				user.setAttribute("role", "group");
				user.setAttribute("aria-label", "You");
				const prompt = element("div", "chat-prompt");
				const parts = Array.isArray(message.content) ? message.content : [{ type: "text", text: message.content }];
				const toolName = messages[index + 1]?.tool_calls?.[0]?.function?.name;
				const sensor = message.sensorReading?.sensor ?? toolName?.replace(/^sensor_/, "");
				const visualPair = ["camera", "screen", "window"].includes(sensor) &&
					parts.filter(part => part.type === "image_url").length === 2;
				let imageIndex = 0;
				for (const part of parts) {
					if (part.type === "text") prompt.append(element("div", "", part.text));
					if (part.type === "image_url" && /^data:image\/(?:png|jpeg);base64,/.test(part.image_url?.url)) {
						const img = document.createElement("img");
						img.src = part.image_url.url;
						const phase = visualPair ? ["Before", "After"][imageIndex++] : "";
						img.alt = phase ? phase + " the " + sensor + " change" : "Sensor capture";
						if (phase) prompt.append(element("div", "", phase));
						prompt.append(img);
					}
				}
				user.append(prompt);
				article.prepend(user);
			} else if (message.role === "tool") {
				const details = element("details", "chat-tool");
				details.append(element("summary", "", "Tool result"), element("pre", "", message.content));
				replies.append(details);
			} else if (message.role === "assistant") {
				if (message.reasoningText) {
					const view = renderer.reasoning(replies, message.reasoningText);
					view.details.dataset.messageIndex = String(index);
					view.details.open = openThinking.has(String(index));
					replies.append(view.details);
				}
				if (message.content) renderer.append(replies, message.content, message.model);
				if (message.fileReview) {
					const review = element("div", "chat-file-review");
					renderProjectFileReview(review, message.fileReview, store.root(agent.name) + "Mind/");
					replies.append(review);
				}
				for (const call of message.tool_calls ?? []) {
					const details = element("details", "chat-tool");
					details.append(element("summary", "", call.function.name), element("pre", "", call.function.arguments));
					replies.append(details);
				}
			}
		}
		el("chat-empty").hidden = !!article;
		el("chat-log").replaceChildren(turns);
		if (follow) scroll.scrollTop = scroll.scrollHeight;
	}

	async function refresh() {
		const version = ++revision;
		const found = await store.instances();
		if (version !== revision || disposed) return;
		for (const item of found) execution.checkVersion(item.data.instanceId, item.data.stopVersion ?? 0, item.data);
		const current = requestedName === null ? found.find(item => item.data.instanceId === selectedId) ?? found[0]
			: found.find(item => item.name === requestedName);
		const nextView = current ? await execution.view(current) : { logs: [], sensorLogs: new Set(), pending: [] };
		const { logs, sensorLogs, pending } = nextView;
		const id = current?.data.instanceId;
		const previous = requestedLog ?? sessionStorage.getItem("automation.log." + id);
		const missing = requestedLog && !logs.includes(requestedLog);
		const stamp = logs.includes(previous) ? previous : nextView.manualLog ?? logs[0];
		const latestSensorLog = logs.find(key => sensorLogs.has(key));

		const content = stamp ? await store.vfs.getasync(store.logPath(current, stamp)) : undefined;
		if (version !== revision || disposed) return;
		const switched = agent?.data.instanceId !== id || log !== stamp;
		const redraw = switched || content !== source;
		view = nextView;
		const waiting = pending.find(ticket => sensorTicket(ticket).log === stamp);
		pendingStatus = AutomationExecution.ticketStatus(waiting);
		if (missing) errors.set(logKey(id, stamp), "The requested log is unavailable. Showing the current conversation.");
		requestedLog = null;
		agent = current;
		if (current || requestedName === null) setRobotPageSelection({ name: current?.name, log: stamp });
		selectedId = id;
		if (current && requestedName !== null) {
			requestedName = null;
			sessionStorage.setItem("automation.instance", id);
		}
		log = stamp;
		source = content;
		const list = el("chat-project-list");
		const focusedId = document.activeElement?.dataset.instanceId;
		list.replaceChildren(...found.map(item => {
			const awake = AutomationStorage.awake(item.data);
			const button = document.createElement("button");
			button.type = "button";
			button.dataset.instanceId = item.data.instanceId;
			button.toggleAttribute("data-awake", awake);
			button.setAttribute("aria-label", item.name);
			button.setAttribute("aria-description", awake ? "Awake" : "Stopped");
			if (item.data.instanceId === id) button.setAttribute("aria-current", "true");
			const icon = document.createElement("img");
			icon.alt = "";
			icon.src = "icons/" + (awake ? "status-user-available.svg" : "status-user-offline.svg");
			const label = document.createElement("span");
			label.append(element("strong", "", item.name), element("small", "", awake ? "Awake" : "Stopped"));
			button.append(icon, label);
			button.onclick = async () => {
				requestedName = null;
				selectedId = item.data.instanceId;
				sessionStorage.setItem("automation.instance", selectedId);
				closeDrawer();
				await update();
				if (drawerAvailable()) el("chat-project-toggle").focus();
			};
			const row = document.createElement("li");
			row.append(button);
			return row;
		}));
		if (focusedId) [...list.querySelectorAll("button")].find(button => button.dataset.instanceId === focusedId)?.focus({ preventScroll: true });
		el("chat-projects-empty").hidden = found.length > 0;
		el("active-name").textContent = current?.name ?? "Select a robot";
		el("open-robot-sensors").hidden = el("agent-power").hidden = el("agent-state").hidden = !current;
		const openSensorLog = el("open-sensor-log");
		openSensorLog.hidden = !latestSensorLog || latestSensorLog === stamp;
		openSensorLog.value = latestSensorLog ?? "";
		if (!current) {
			showSources([]);
			el("renew-continuation-budget").hidden = true;
		}
		if (current) {
			const policy = sensorHistoryPolicy(current.data), signature = JSON.stringify([id, policy]);
			if (signature !== shownPolicy) {
				for (const [name, value] of Object.entries(policy)) policyForm.elements[name].defaultValue = value;
				policyForm.reset();
				const pause = policy.idleSeconds % 60 === 0 ? (policy.idleSeconds / 60) + " min" : policy.idleSeconds + " s";
				el("log-limits").textContent = `${policy.maxReadings} reading${policy.maxReadings === 1 ? "" : "s"} per log · ${pause} pause`;
				shownPolicy = signature;
			}
			const awake = AutomationStorage.awake(current.data);
			el("agent-power").textContent = awake ? "Stop robot" : "Start robot";
			const inputs = current.data.sensors.filter(tag => AutomationStorage.acceptsInput(current.data, tag));
			showSources(inputs.filter(tag => sensorNames.has(tag)));
			el("renew-continuation-budget").hidden = !(awake && inputs.includes("continuation") && current.data.continuationBudget?.pauseId);
			el("agent-state").textContent = (awake ? "Automatic processing on" : "Stopped · Manual chat available") +
				" · Subscriptions: " + (inputs.map(tag => robotSensors.get(tag)?.[0] ?? tag).join(", ") || "none") +
				(awake && inputs.includes("continuation") ? " · " + continuationSensor.status(current.data) : "") +
				" · " + pending.length + " pending sensor turn" + (pending.length === 1 ? "" : "s") +
				(awake ? "" : " · Starting checks retained readings");
			el("open-robot-sensors").href = robotUrl(current.name) + "#robot-sensors-title";
		}
		el("chat-empty-title").textContent = current ? "Start a conversation" : "Select a robot";
		el("chat-empty-description").textContent = current ? (stamp ? "Send a message to " + current.name + "." :
			"Choose New chat in the Robots sidebar to start a conversation.") : "Choose New Robot to create one from a template.";
		el("chat-input").disabled = !stamp;
		el("open-manual-log").hidden = !sensorLogs.has(stamp);
		const work = view.active;
		const activeLog = work?.log ?? pending.map(sensorTicket)[0]?.log;
		const open = el("open-execution-log");
		open.hidden = !activeLog || activeLog === stamp;
		open.value = activeLog ?? "";
		const head = pending.map(sensorTicket)[0];
		el("execution-status").textContent = [work && (work.host + " · " + work.kind + " · " + work.log),
			head && ("Pending sensor turn · " + head.log + " · " + AutomationExecution.ticketStatus(head))].filter(Boolean).join(" / ");
		el("learning-settings").disabled = !current;
		el("log-picker").hidden = el("rename-agent").hidden = !current;
		const picker = el("logs");
		picker.disabled = !stamp;
		if (logs.length !== picker.options.length || logs.some((key, index) => picker.options[index].value !== key)) {
			picker.replaceChildren(...logs.map(key => new Option(key, key)));
		}
		if (stamp && picker.value !== stamp) picker.value = stamp;
		if (stamp) sessionStorage.setItem("automation.log." + id, stamp);
		else if (id) sessionStorage.removeItem("automation.log." + id);
		if (switched) el("chat-input").value = drafts.get(selectedKey()) ?? "";
		if (redraw) {
			const messages = content ? JSON.parse(content) : [];
			canContinue = !!unfinished(messages);
			drawMessages(messages, switched);
		}
		showControls();
		for (const item of found.filter(item => AutomationStorage.awake(item.data))) execution.drain(item).catch(error => status(errorText(error)));
	}
	const update = () => refresh().catch(error => status(errorText(error)));

	function beginReply(run, item, stamp, options) {
		const id = item.data.instanceId, key = logKey(id, stamp);
		errors.delete(key);
		const redraw = () => { if (selectedId === id) showControls(); };
		redraw();
		return {
			onSaved(messages) {
				run.nextMessage = messages.length;
				if (run.thinking) run.thinking.finish();
				run.thinking = undefined;
				run.turn = messages.filter(message => message.role === "user").length;
				update();
			},
			onPromptSaved() {
				if (options.prompt && drafts.get(key) === options.prompt) {
					drafts.delete(key);
					if (selectedKey() === key) el("chat-input").value = "";
				}
			},
			onRound({ thinking }) {
				run.text = "";
				run.thinking = renderer.reasoning(document.createDocumentFragment());
				run.thinking.details.dataset.messageIndex = String(run.nextMessage);
				run.thinking.begin(thinking);
				redraw();
			},
			onStatus(message) { run.stage = message; redraw(); },
			onRestart() { run.stage = ""; run.text = ""; run.thinking?.restart(); redraw(); },
			onReasoning(text) { run.stage = ""; run.thinking?.append(text); redraw(); },
			onToken(text) { run.stage = ""; run.thinking?.finish(); run.text += text; redraw(); }
		};
	}

	function finishReply(run, item, stamp, failure) {
		run.thinking?.finish();
		if (failure && !run.recordedFailure) errors.set(logKey(item.data.instanceId, stamp), failure);
	}

	function manual(text) {
		if (!agent || !log || running.has(selectedId) || view?.active) return;
		execution.manual(agent, log, { prompt: text, expected: source }).catch(error => status(errorText(error)));
	}

	// Coalesce wake-ups from the other tabs, including a Start arriving while
	// this tab is already inspecting a different sensor.
	const toCollect = new Set();
	let collecting = false;
	async function collectReadings(queue, readings) {
		if (await store.collect(queue, lifetime.signal, readings) && !disposed) await update();
	}
	async function collect(sources = queues) {
		for (const queue of sources) toCollect.add(queue);
		if (collecting) return;
		collecting = true;
		try {
			while (toCollect.size && !disposed) {
				const [queue] = toCollect;
				toCollect.delete(queue);
				try { await collectReadings(queue); }
				catch (error) { if (!disposed) status(errorText(error)); }
			}
		} finally { collecting = false; }
	}
	function lifecycle(event) {
		execution.checkVersion(event.id, event.version);
		if (event.awake) collect();
		update();
	}
	el("renew-continuation-budget").onclick = async event => {
		const button = event.currentTarget;
		button.disabled = true;
		try { await store.releaseContinuationBudget(agent); await update(); }
		catch (error) { status(errorText(error)); }
		finally { button.disabled = false; }
	};
	el("agent-power").onclick = async () => {
		const item = agent;
		el("agent-power").disabled = true;
		try {
			lifecycle(await store.setAwake(item, !AutomationStorage.awake(item.data)));
			await update();
		} catch (error) { status(errorText(error)); }
		finally { el("agent-power").disabled = false; }
	};
	el("learning-settings").onclick = () => {
		policyForm.reset();
		el("policy-error").textContent = "";
		el("experience-settings").showModal();
		showControls();
	};
	el("experience-settings").onclose = showControls;
	policyForm.onsubmit = async event => {
		event.preventDefault();
		const item = agent;
		try {
			const sensorHistory = Object.fromEntries([...new FormData(policyForm)].map(([key, value]) => [key, Number(value)]));
			sensorHistoryPolicy({ sensorHistory });
			await store.lock("layout", () => store.fs.update(store.definitionPath(item.name), source => {
				const data = AutomationStorage.readDefinition(source);
				if (data.instanceId !== item.data.instanceId) throw new Error("The robot changed.");
				return JSON.stringify({ ...data, sensorHistory }, null, 2);
			}));
			store.changed();
			await update();
			el("experience-settings").close();
			status("Sensor history limits saved.");
		} catch (error) { el("policy-error").textContent = errorText(error); }
	};
	el("retry-learning").onclick = () => execution.retryLearning(agent);
	el("chat-input").oninput = () => { drafts.set(selectedKey(), el("chat-input").value); showControls(); };
	el("chat-input").onkeydown = event => {
		if (event.key === "Enter" && !event.shiftKey && !event.isComposing && event.keyCode !== 229) {
			event.preventDefault();
			if (!el("chat-send").disabled) el("chat-form").requestSubmit();
		}
	};
	el("chat-form").onsubmit = event => {
		event.preventDefault();
		if (!el("chat-send").disabled) manual(el("chat-input").value);
	};
	el("continue").onclick = () => manual();
	el("chat-stop").onclick = () => running.get(selectedId)?.controller.abort();
	async function openLog(stamp) {
		sessionStorage.setItem("automation.log." + selectedId, stamp);
		closeDrawer();
		await update();
		if (drawerAvailable()) el("chat-project-toggle").focus();
	}
	el("logs").onchange = () => openLog(el("logs").value);
	el("open-execution-log").onclick = () => openLog(el("open-execution-log").value);
	el("open-manual-log").onclick = () => view.manualLog ? openLog(view.manualLog) : el("new-log").click();
	el("open-sensor-log").onclick = () => openLog(el("open-sensor-log").value);
	el("delete-log").onclick = async () => {
		const item = agent, stamp = log, expected = source;
		if (!item || !stamp || !confirm(`Permanently delete conversation log ${stamp} from “${item.name}”?`)) return;
		try {
			await store.deleteLog(item, stamp, expected);
			const key = logKey(item.data.instanceId, stamp);
			drafts.delete(key);
			errors.delete(key);
			await update();
			(log ? el("logs") : el("new-log")).focus();
		} catch (error) {
			await update();
			status(errorText(error));
		}
	};
	el("new-log").onclick = async () => {
		const item = agent;
		try {
			const stamp = await store.newLog(item);
			closeDrawer();
			sessionStorage.setItem("automation.log." + item.data.instanceId, stamp);
			await update();
			el("chat-input").focus();
		} catch (error) { status(errorText(error)); }
	};

	el("rename-agent").onclick = () => {
		dialogAgent = agent;
		el("instance-name").value = dialogAgent.name;
		el("dialog-status").textContent = "";
		dialog.showModal();
		el("instance-name").select();
	};
	el("cancel").onclick = () => dialog.close();
	el("agent-form").onsubmit = async event => {
		event.preventDefault();
		el("confirm").disabled = true;
		try {
			await store.rename(dialogAgent, el("instance-name").value.trim());
			dialog.close();
			closeDrawer();
			await update();
		} catch (error) { el("dialog-status").textContent = errorText(error); }
		finally { el("confirm").disabled = false; }
	};
	store.channel?.addEventListener("message", event => {
		if (event.data?.type === "lifecycle") lifecycle(event.data);
		else {
			if (event.data?.type === "log-deleted") {
				const key = logKey(event.data.id, event.data.log);
				drafts.delete(key);
				errors.delete(key);
			}
			update();
		}
	});
	for (const queue of queues) {
		queue.maintain(lifetime.signal);
		queue.addEventListener("deliver", event => {
			collectReadings(queue, [event.detail]).catch(error => { if (!disposed) status(errorText(error)); });
		}, { signal: lifetime.signal });
	}
	window.addEventListener("focus", () => collect());
	window.addEventListener("focus", update);
	// Some browsers disable BroadcastChannel. Check the durable inbox there too.
	const timer = setInterval(() => { update(); if (!store.channel) collect(); }, 1750);
	window.addEventListener("pagehide", () => {
		disposed = true;
		lifetime.abort();
		clearInterval(timer);
		renderer.dispose();
		store.channel?.close();
		store.channel = null;
		emitters.channel?.close();
		for (const { controller } of running.values()) controller.abort();
	});
	window.addEventListener("pageshow", event => { if (event.persisted) location.reload(); });
	await update();
	await collect();
})().catch(error => { document.getElementById("chat-status").textContent = String(error?.message || error); });
