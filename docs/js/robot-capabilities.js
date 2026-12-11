"use strict";

async function readRobotRequirements(vfs) {
	async function permission(device) {
		try { return (await navigator.permissions.query({ name: device })).state; }
		catch { return "unknown"; }
	}
	const [saved, model, input, speech, camera, microphone] = await Promise.all([
		new WorkspaceConfigStore(vfs).read(), llmClient.createConfigStore(vfs).read(),
		stt.activeSettings(vfs).catch(() => undefined), tts.activeSettings(vfs).catch(() => undefined),
		permission("camera"), permission("microphone")
	]);
	const sound = emitterSettings(saved).sound.path;
	let soundProblem;
	if (sound) {
		try { await checkEmitterSoundFile(vfs, sound); }
		catch (error) { soundProblem = error.message; }
	}
	return { saved, model, input, speech, soundProblem, camera, microphone };
}

function robotInputRequirement(tag, context, config) {
	const { saved, input } = context;
	if (tag === "continuation") return;
	if (!navigator.locks) return ["Open Builder on HTTPS or localhost in a browser with Web Locks to share sensor capture."];
	if (["web-text", "web-source"].includes(tag) && !(config?.settings?.urls ?? saved.pages?.sensors?.[tag]?.urls)?.length) {
		if (config) return ["Add a page address using the pencil on this robot’s sensor tile.", "#robot-sensor-edit-" + tag];
		return ["Add a page address in Sensors.", "robot_configuration_sensors.html#" + tag + "-heading"];
	}
	if (tag === "microphone" && !input) {
		const method = stt.providerFor(saved.pages?.speech ?? {});
		const action = { off: "Select and test a transcription method in Voice Models.", system: "Choose another transcription method in Voice Models. System recognition is unavailable in this browser.",
			browser: "Select a supported Whisper model and download its files in Voice Models.", api: "Check the transcription endpoint, model, and required API key in Voice Models." };
		return [action[method], "configuration_voice_models.html#speech-to-text"];
	}
	if ((tag === "camera" || tag === "microphone") && context[tag] === "denied") {
		return ["Allow " + tag + " access in the browser’s site settings, then turn the sensor on again."];
	}
	if ((tag === "camera" || (tag === "microphone" && input.provider !== "system")) && !navigator.mediaDevices?.getUserMedia) {
		return ["Open in a browser with device capture on HTTPS or localhost."];
	}
	if (tag === "microphone" && input.provider !== "system" && (!(globalThis.AudioContext || globalThis.webkitAudioContext) || !globalThis.AudioWorkletNode)) {
		return ["Choose system speech recognition in Voice Models or use a browser with audio worklet support.", "configuration_voice_models.html#speech-to-text"];
	}
	if (["screen", "window"].includes(tag) && !navigator.mediaDevices?.getDisplayMedia) return ["Open in a browser with display sharing."];
	if (["camera", "screen", "window"].includes(tag) && context.model.chatProvider === "browser" && !llmLocal.supportsImages(llmClient.requestOptions(context.model))) {
		return ["Choose a vision-capable browser model in Chat Models to interpret the captured images.", "configuration_chat_models.html"];
	}
}

async function robotCapabilityReport(vfs, source, data, context, signal) {
	const { saved, model } = context;
	const profile = { id: "automation:" + AgentDefinition.localName(source), tools: profileToolNames(data.tools ?? []) };
	const { registry, tools, toolFree } = await buildRobotReplyTools(profile, data, saved, model, vfs, signal);
	const offered = new Map(tools.map(({ function: tool }) => [tool.name, tool.description]));
	await registry.mcp?.close();
	const rows = [], settings = emitterSettings(saved), choices = robotToolChoices(saved);
	const modelsLink = "configuration_chat_models.html";
	const noWorkerModel = model.workers?.[model.defaultWorker]?.models.length === 0;
	if (noWorkerModel) offered.clear();
	let modelNote, conditionalTools = false;
	if (noWorkerModel) modelNote = ["Add a model to the default worker in Chat Models before sending a request.", modelsLink];
	else if (toolFree) modelNote = ["Choose a tool-capable model in Chat Models to use the assigned tools.", modelsLink];
	else if (model.chatProvider === "browser") {
		const pair = llmLocal.modelPair(model.chatLocalPrimary, model.chatLocalFallback, model.chatLocalWebGL2);
		conditionalTools = pair.candidates.some(item => item.supportsTools === false);
		modelNote = conditionalTools
			? ["Tool calls depend on the active browser backend. Choose tool-capable models in Chat Models. Text-only selections: " +
				pair.candidates.filter(item => item.supportsTools === false).map(llmLocal.modelLabel).join(", ") + ".", modelsLink]
			: ["The browser loads the selected model on the first reply. Check model downloads in Chat Models.", modelsLink];
	} else modelNote = [model.model ? "The configured API endpoint must support these functions." : "Choose an API model in Chat Models.", modelsLink];
	const modelBlocked = toolFree || noWorkerModel;
	const offeredState = conditionalTools ? "Assigned · requires a tool-capable backend" : "Assigned · offered to model";
	for (const tag of data.sensors ?? []) {
		const key = typeof tag === "string" ? tag : tag?.tag;
		const sensor = robotSensors.get(key);
		const need = sensor && robotInputRequirement(key, context, data.sensorConfig?.[key]);
		rows.push({ title: sensor?.[0] ?? key ?? "Unknown sensor", icon: sensor?.[1], state: data.inputSubscriptions?.[key]?.paused ? "Input paused" : "Assigned input",
			help: need ?? [sensor ? sensor[2] : "This sensor has no capture adapter in this workspace."], needsSetup: !!need || !sensor });
	}
	for (const kind of robotEmitterSelection(data, settings)) {
		const tool = emitterTools.get(kind), name = "emit_" + kind;
		let help;
		if (kind === "speech" && (!context.speech || context.speech.provider === "system" && !tts.systemAvailable())) {
			const method = tts.outputProvider(saved.pages?.speechOutput ?? {});
			const action = { system: "Select a supported speech output method in Voice Models.",
				off: "Turn on speech output in Voice Models and use Test speech output.",
				browser: "Select and download a Chatterbox voice model in Voice Models.",
				api: "Check the speech endpoint, model, voice, and required API key in Voice Models." };
			help = [action[method] ?? "Select and test speech output in Voice Models.", "configuration_voice_models.html#speech-output"];
		}
		if (kind === "sound" && context.soundProblem) help = [context.soundProblem, "robot_configuration_emitter.html"];
		const description = offered.get(name) ?? settings[kind]?.description ?? "This emitter is unavailable in this workspace.";
		const guidance = modelBlocked && tool ? modelNote : [description];
		rows.push({ title: tool?.title ?? kind, icon: tool?.icon, state: offered.has(name) ? offeredState : "Assigned · unavailable",
			help: help ?? guidance, needsSetup: !!help || !tool });
	}
	for (const key of data.tools ?? []) {
		const name = WorkstationToolRegistry.normalizeName(key);
		const hasTool = offered.has(name);
		let help;
		if (hasTool) help = [offered.get(name) || name];
		else if (name.startsWith("mcp_") && !choices.has(name)) help = ["Discover this tool in MCP Connections.", "configuration_mcp.html"];
		else if (modelBlocked) help = modelNote;
		else if (name === "ask_experts") help = [llmClient.expertPanelRequirement, modelsLink];
		else help = ["This tool has no handler in the robot runtime."];
		rows.push({ title: choices.get(name) ?? name, icon: "category-preferences-system.svg",
			state: hasTool ? offeredState : "Assigned · unavailable", help, needsSetup: !hasTool && !modelBlocked });
	}
	return { rows, modelNote, conditionalTools, noWorkerModel, functions: [...offered.keys()], toolFree };
}

// Cache workspace checks separately from the editable grants. Typing in the mind or
// refreshing the dashboard does not probe permissions or rebuild the registry.
function mountRobotCapabilityReport(panel, vfs, onSettings) {
	let context, signature, request = 0, selection;
	const summary = panel.querySelector("summary"), body = panel.querySelector(".capability-body");
	const heading = summary.textContent;
	function refresh() {
		context = undefined;
		signature = undefined;
		if (selection) update(...selection);
	}
	window.addEventListener("focus", refresh);
	function update(source, data) {
		selection = [source, data];
		const key = JSON.stringify([source, data.sensors, data.robot?.emitters, data.tools, data.inputSubscriptions, data.sensorConfig]);
		if (signature === key) return;
		signature = key;
		const version = ++request;
		panel.setAttribute("aria-busy", "true");
		if (!context) {
			const pending = readRobotRequirements(vfs).then(value => {
				if (context === pending) onSettings?.(value.saved);
				return value;
			});
			context = pending;
		}
		context.then(settings => robotCapabilityReport(vfs, source, data, settings, new AbortController().signal)).then(report => {
			if (version !== request) return;
			const count = report.rows.filter(row => row.needsSetup).length;
			panel.removeAttribute("aria-busy");
			const notices = [];
			if (report.noWorkerModel) notices.push("Add a worker model");
			else if (report.toolFree) notices.push("Text-only model");
			if (count) notices.push(count === 1 ? "1 needs setup" : count + " need setup");
			summary.textContent = [heading, ...notices].join(" · ");
			const list = robotElement("ul");
			function help([text, href]) {
				const node = robotElement(href ? "a" : "span", text);
				if (href) {
					node.href = href;
					node.target = "_blank";
					node.rel = "noopener";
				}
				return node;
			}
			for (const row of report.rows) {
				const item = robotElement("li"), heading = robotElement("strong");
				heading.append(robotIcon(row.icon || "device-computer.svg"), row.title);
				item.append(heading, robotElement("small", row.state), help(row.help));
				list.append(item);
			}
			const functions = robotElement("details");
			const label = report.conditionalTools ? "Functions for a tool-capable backend" : "Functions offered to the model";
			const title = robotElement("summary", label + " (" + report.functions.length + ")");
			functions.open = body.querySelector("details")?.open ?? false;
			functions.append(title, robotElement("code", report.functions.join(", ") || "None"));
			body.replaceChildren(list, help(report.modelNote), functions);
		}).catch(error => {
			if (version !== request) return;
			panel.removeAttribute("aria-busy");
			summary.textContent = heading + " · Review settings";
			body.textContent = error.message || String(error);
		});
	}
	return { update, refresh };
}
