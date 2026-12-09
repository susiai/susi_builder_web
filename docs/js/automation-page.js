"use strict";

(async () => {
	const el = id => document.getElementById(id);
	const status = message => { el("chat-status").textContent = message; };
	const errorText = error => String(error?.message || error);
	const store = new AutomationStorage(await window.vfsReady);
	const runtime = new AutomationRuntime(store);
	const lifetime = new AbortController();
	const sensorNames = WorkstationToolRegistry.sensorSources();
	const queues = [...sensorNames.keys()].map(tag => new SensorDeliveryQueue(store.vfs, tag));
	const running = new Map(), draining = new Set(), recovered = new Set(), drafts = new Map(), errors = new Map();
	const learningErrors = new Map(), wakeTimers = new Map();
	const policyForm = el("history-policy");
	let shownPolicy, pendingStatus;
	const dialog = el("agent-dialog");
	const renderer = new ChatRenderer({ container: el("chat-log"), status: el("chat-status") });
	await renderer.prepare();
	let agent, log, source, canContinue = false, revision = 0, mode, dialogAgent, disposed = false;
	let selectedId = sessionStorage.getItem("automation.instance");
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
		const active = Boolean(log && run?.stamp === log);
		el("delete-log").disabled = !log || active || run?.learning === log;
		el("chat-send").disabled = !!run || !agent || !log || !el("chat-input").value.trim();
		el("chat-stop").hidden = !active;
		el("continue").hidden = !!run || !(canContinue || pendingStatus);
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
		const failure = learningErrors.get(selectedId);
		el("retry-learning").hidden = !failure || !agent || !AutomationStorage.awake(agent.data);
		el("learning-status").textContent = failure?.message ?? (run?.learning ? "Learning from " + run.learning + "…" : "");
		status(errors.get(selectedKey()) ?? (active ? "Waiting for the agent…" : pendingStatus || (run?.learning ? "Learning from sensor history…" : run ? "The agent is replying in another log." : failure && !el("experience-settings").open ? "Learning paused. Open Log settings for details." : "")));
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
				assistant.setAttribute("aria-label", "Agent");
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
		for (const item of found) cancelOlderRun(item.data.instanceId, item.data.stopVersion ?? 0);
		const current = found.find(item => item.data.instanceId === selectedId) ?? found[0];
		const [logs, history, pending] = current ? await Promise.all([store.logs(current), new AutomationHistory(store, current).stored(), runtime.pending(current)]) : [[], null, []];
		const id = current?.data.instanceId;
		const previous = sessionStorage.getItem("automation.log." + id);
		const stamp = logs.includes(previous) ? previous : logs[0];
		const latestSensorLog = history?.sessions.findLast(session => logs.includes(session.log))?.log;
		const content = stamp ? await store.vfs.getasync(store.logPath(current, stamp)) : undefined;
		if (version !== revision || disposed) return;
		const switched = agent?.data.instanceId !== id || log !== stamp;
		const redraw = switched || content !== source;
		const failed = pending.find(ticket => ticket.log === stamp && ticket.error);
		pendingStatus = failed ? failed.error + (failed.paused ? " Choose Continue reply to resume." :
			" · Next attempt " + new Date(failed.retryAt).toLocaleTimeString()) : "";
		agent = current;
		selectedId = id;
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
		el("active-name").textContent = current?.name ?? "Select an agent";
		el("agent-power").hidden = el("agent-state").hidden = !current;
		const openSensorLog = el("open-sensor-log");
		openSensorLog.hidden = !latestSensorLog || latestSensorLog === stamp;
		openSensorLog.value = latestSensorLog ?? "";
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
			el("agent-power").textContent = awake ? "Stop agent" : "Start agent";
			const assigned = current.data.sensors.map(tag => sensorNames.get(tag) ?? tag).join(", ");
			el("agent-state").textContent = awake ? (assigned ? "Awake · Listening to " + assigned : "Awake · No sensors assigned") : "Stopped · Manual chat available";
		}
		el("chat-empty-title").textContent = current ? "Start a conversation" : "Select an agent";
		el("chat-empty-description").textContent = current ? (stamp ? "Send a message to " + current.name + "." :
			"Choose New chat in the Agents sidebar to start a conversation.") : "Choose New Agent to start from an Automation definition.";
		el("chat-input").disabled = !stamp;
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
		for (const item of found.filter(item => AutomationStorage.awake(item.data))) drain(item).catch(error => status(errorText(error)));
	}
	const update = () => refresh().catch(error => status(errorText(error)));

	async function run(item, stamp, options) {
		const id = item.data.instanceId, key = logKey(id, stamp);
		const run = { stamp, version: item.data.stopVersion ?? 0, controller: new AbortController(), text: "" };
		running.set(id, run);
		errors.delete(key);
		const redraw = () => { if (selectedId === id) showControls(); };
		redraw();
		try {
			await runtime.reply(item, stamp, { ...options, signal: run.controller.signal,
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
				onRestart() { run.text = ""; run.thinking?.restart(); redraw(); },
				onReasoning(text) { run.thinking?.append(text); redraw(); },
				onToken(text) { run.thinking?.finish(); run.text += text; redraw(); } });
		} catch (error) {
			if (options.pending) {
				if (!disposed && !lifetime.signal.aborted) {
					const latest = await store.definition(item);
					if ((latest.stopVersion ?? 0) === run.version) {
						await runtime.defer(item, options.pending, run.controller.signal.aborted ? "Reply stopped." : errorText(error), run.controller.signal.aborted);
					}
				}
			} else errors.set(key, run.controller.signal.aborted ? "Reply stopped." : errorText(error));
			return false;
		} finally {
			run.thinking?.finish();
			running.delete(id);
			await update();
		}
	}

	function wakeAt(id, deadline) {
		clearTimeout(wakeTimers.get(id));
		wakeTimers.delete(id);
		if (deadline && !disposed) wakeTimers.set(id, setTimeout(update, Math.max(1, deadline - Date.now())));
	}

	async function maintain(item) {
		const id = item.data.instanceId, previous = learningErrors.get(id);
		if (previous && previous.retryAt > Date.now()) return false;
		try {
			const result = await store.lock(id, async () => {
				if (disposed) return {};
				const data = await store.definition(item);
				if (!AutomationStorage.awake(data)) return {};
				const controller = new AbortController();
				try {
					return await automationLearning.step(runtime, { ...item, data }, controller.signal, log => {
						running.set(id, { version: data.stopVersion ?? 0, learning: log, controller });
						if (selectedId === id) showControls();
					});
				} finally { running.delete(id); }
			});
			learningErrors.delete(id);
			wakeAt(id, result.deadline);
			if (result.changed) { store.changed(); await update(); }
			return result.changed;
		} catch (error) {
			if (!disposed && error.name !== "AbortError") {
				const retryAt = Date.now() + (error.code === "ESTALE" ? 100 : 60000);
				learningErrors.set(id, { message: "Learning paused. " + errorText(error), retryAt });
				wakeAt(id, retryAt);
			}
			return false;
		} finally { if (selectedId === id) showControls(); }
	}
	async function drain(item) {
		const id = item.data.instanceId;
		if (draining.has(id) || disposed) return;
		draining.add(id);
		try {
			if (!recovered.has(id)) {
				await store.lock(id, () => runtime.recoverPending(item));
				recovered.add(id);
			}
			while (!disposed) {
				const latest = await store.definition(item);
				if (!AutomationStorage.awake(latest)) break;
				item = { ...item, data: latest };
				const inbox = await runtime.pending(item);
				const seenLogs = new Set();
				let retryAt;
				const ticket = inbox.find(entry => {
					const { log, paused, retryAt: deadline } = sensorTicket(entry);
					if (seenLogs.has(log)) return false;
					seenLogs.add(log);
					if (paused) return false;
					if (!deadline || deadline <= Date.now()) return true;
					retryAt = Math.min(retryAt ?? Infinity, deadline);
					return false;
				});
				const stamp = ticket && sensorTicket(ticket).log;
				if (!stamp) {
					if (inbox.length) { wakeAt(id, retryAt); break; }
					if (await maintain(item) || (await runtime.pending(item)).length) continue;
					break;
				}
				await store.lock(id, async () => {
					const head = (await runtime.pending(item)).find(entry => sensorTicket(entry).log === stamp);
					if (disposed || !sameSensorTicket(head, ticket) || head.paused || head.retryAt > Date.now()) return;
					await run(item, stamp, { pending: head });
				});
				await maintain(item);
			}
		} finally { draining.delete(id); }
	}

	function manual(text) {
		const item = agent, stamp = log;
		let expected = source;
		if (!item || !stamp || running.has(item.data.instanceId)) return;
		store.lock(item.data.instanceId, async () => {
			if (disposed) return;
			// A sensor event remains the first turn even when someone opens it immediately.
			const waiting = (await runtime.pending(item)).filter(ticket => sensorTicket(ticket).log === stamp);
			for (const ticket of waiting) {
				if (await run(item, stamp, { pending: ticket, manual: true }) === false) return;
			}
			if (waiting.length) {
				if (!text) return;
				expected = await store.vfs.getasync(store.logPath(item, stamp));
			}
			if (!text && await store.vfs.getasync(store.logPath(item, stamp)) !== expected) return;
			await run(item, stamp, { prompt: text, expected });
		}).catch(error => status(errorText(error)));
	}

	function cancelOlderRun(id, version) {
		const run = running.get(id);
		if (run && run.version < version) run.controller.abort();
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
		cancelOlderRun(event.id, event.version);
		if (event.awake) collect();
		update();
	}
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
			await store.lock("layout", () => store.fs.update(store.root(item.name) + "definition.json", source => {
				const data = JSON.parse(source);
				if (data.instanceId !== item.data.instanceId) throw new Error("The agent changed.");
				return JSON.stringify({ ...data, sensorHistory }, null, 2);
			}));
			store.changed();
			await update();
			el("experience-settings").close();
			status("Sensor history limits saved.");
		} catch (error) { el("policy-error").textContent = errorText(error); }
	};
	el("retry-learning").onclick = () => { learningErrors.delete(selectedId); update(); };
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

	async function openDialog(rename) {
		dialogAgent = agent;
		mode = rename ? "rename" : "create";
		el("dialog-title").textContent = rename ? "Rename agent" : "New Agent";
		el("definition-label").hidden = rename;
		el("name-label").hidden = !rename;
		el("definition-help").hidden = true;
		el("confirm").textContent = rename ? "Save name" : "Create agent";
		el("dialog-status").textContent = "";
		el("confirm").disabled = false;
		if (rename) el("instance-name").value = dialogAgent.name;
		else {
			const library = await AgentDefinitions.open(new WorkspaceConfigStore(store.vfs));
			const names = [...library.names()].filter(name => AgentDefinition.isAutomation(name)).sort();
			el("definitions").replaceChildren(...names.map(name => new Option(AgentDefinition.localName(name), name)));
			el("definition-help").hidden = !!names.length;
			el("confirm").disabled = !names.length;
		}
		dialog.showModal();
		if (rename) el("instance-name").select();
	}

	el("chat-project-new").onclick = () => openDialog(false).catch(error => status(errorText(error)));
	el("rename-agent").onclick = () => openDialog(true).catch(error => status(errorText(error)));
	el("cancel").onclick = () => dialog.close();
	el("agent-form").onsubmit = async event => {
		event.preventDefault();
		el("confirm").disabled = true;
		try {
			if (mode === "rename") await store.rename(dialogAgent, el("instance-name").value.trim());
			else {
				const created = await store.create(el("definitions").value);
				selectedId = created.data.instanceId;
				sessionStorage.setItem("automation.instance", selectedId);
			}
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
	const timer = store.channel ? undefined : setInterval(() => { update(); collect(); }, 3000);
	window.addEventListener("pagehide", () => {
		disposed = true;
		lifetime.abort();
		clearInterval(timer);
		for (const timer of wakeTimers.values()) clearTimeout(timer);
		renderer.dispose();
		store.channel?.close();
		store.channel = null;
		for (const { controller } of running.values()) controller.abort();
	});
	window.addEventListener("pageshow", event => { if (event.persisted) location.reload(); });
	el("chat-project-new").disabled = false;
	await update();
	await collect();
})().catch(error => { document.getElementById("chat-status").textContent = String(error?.message || error); });
