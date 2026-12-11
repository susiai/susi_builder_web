"use strict";

(() => {
	const byId = name => document.getElementById("wireframe-" + name);
	const picker = byId("robot");
	const reload = byId("reload");
	const sourceStatus = byId("source-status");
	const empty = byId("empty");
	const title = byId("preview-name");
	const stats = byId("preview-stats");
	const chat = byId("chat");
	const prompt = byId("prompt");
	const send = byId("send");
	const cancel = byId("cancel");
	const undoButton = byId("undo");
	const chatStatus = byId("chat-status");
	const reply = byId("reply");
	const params = new URLSearchParams(location.search);
	const directPath = params.get("file");
	let vfs, store, render, active, undo;
	let robots = [], busy = false, committing = false, refreshPending = false, edit;

	function status(node, message, error = false) {
		node.textContent = message;
		node.toggleAttribute("data-error", error);
	}

	function updateControls() {
		const selected = Boolean(active);
		picker.disabled = busy || !robots.length;
		reload.disabled = busy || !vfs;
		byId("view").disabled = !selected;
		prompt.disabled = busy || !selected;
		send.disabled = prompt.disabled || !prompt.value.trim();
		send.hidden = Boolean(edit);
		cancel.hidden = !edit;
		cancel.disabled = committing;
		undoButton.hidden = !selected || undo?.saved !== active;
		undoButton.disabled = busy;
		chat.setAttribute("aria-busy", String(Boolean(edit)));
	}

	async function perform(feedback, operation) {
		if (busy) return;
		busy = true;
		updateControls();
		try {
			await operation();
		} catch (error) {
			if (edit?.signal.aborted) status(feedback, "AI edit canceled.");
			else if (error.code === "EEXIST") status(feedback, "This robot already has a wireframe.obj. Reload to review its current model.", true);
			else if (error.code === "ESTALE") status(feedback, "The wireframe changed. Choose Reload before editing again.", true);
			else status(feedback, error.message || String(error), true);
		} finally {
			edit = undefined;
			busy = committing = false;
			updateControls();
			if (refreshPending) { refreshPending = false; refreshRobotList(); }
		}
	}

	function displayPath(path) {
		byId("path").textContent = path ?? "";
		byId("location").hidden = !path;
	}

	function savePath(file) {
		return file.agent ? store.root(file.agent.name) + "wireframe.obj" : file.path;
	}

	function show(file) {
		active = file;
		render(file?.mesh);
		empty.hidden = Boolean(file);
		title.textContent = file ? file.agent?.name ?? file.path.split("/").pop() : "Wireframe preview";
		displayPath(file?.path);
		stats.textContent = file ? `${file.mesh.vertices.length.toLocaleString()} vertices · ${file.mesh.edges.length.toLocaleString()} edges` : "";
	}

	async function load(path, agent) {
		displayPath(path);
		if (!agent && (!/\.obj$/i.test(path) || path !== vfs.fileSystem.resolvePath("/", path))) {
			throw new Error("Choose an existing OBJ using its absolute workspace path, such as /Models/cube.obj.");
		}
		const file = agent ? await readRobotWireframeFile(vfs, path, agent.name) : await vfs.fileSystem.readFile(path);
		const next = { agent, path, file, ...decodeWireframeFile(file) };
		show(next);
		status(chatStatus, "Edits save to " + savePath(next) + ".");
	}

	async function reloadFile() {
		undo = undefined;
		reply.hidden = true;
		show(undefined);
		status(sourceStatus, "");
		status(chatStatus, "");
		empty.textContent = "The OBJ file could not be loaded.";
		await load(directPath);
	}

	async function select(id) {
		const selected = robots.find(robot => robot.data.instanceId === id);
		if (active?.agent.data.instanceId !== id) prompt.value = "";
		picker.value = id;
		setRobotPageSelection({ name: selected?.name });
		undo = undefined;
		reply.hidden = true;
		show(undefined);
		status(sourceStatus, "");
		status(chatStatus, "");
		empty.textContent = robots.length ? "Choose a robot to see its wireframe." : "Create a robot to start designing its wireframe.";
		if (!selected) return;
		empty.textContent = "This robot’s wireframe could not be loaded.";
		const agent = { name: selected.name, data: await store.definition(selected) };
		await load(robotWireframePath(agent), agent);
	}

	async function refresh(initialName, listOnly = false) {
		const previous = picker.value;
		robots = await store.instances();
		picker.replaceChildren(new Option(robots.length ? "Choose a robot…" : "No robots yet", ""),
			...robots.map(agent => new Option(agent.name, agent.data.instanceId)));
		byId("create").hidden = Boolean(robots.length);
		const selected = initialName ? robots.find(agent => agent.name === initialName) :
			robots.find(agent => agent.data.instanceId === previous);
		if (listOnly && selected && selected.name === active?.agent.name && selected.data.instanceId === active.agent.data.instanceId) {
			picker.value = previous;
			return;
		}
		await select(selected?.data.instanceId ?? "");
		if (initialName && !selected) status(sourceStatus, "This robot is unavailable in this workspace.");
	}

	function refreshRobotList() {
		if (busy) refreshPending = true;
		else void perform(sourceStatus, () => refresh(undefined, true));
	}

	picker.addEventListener("change", () => void perform(sourceStatus, () => select(picker.value)));
	reload.addEventListener("click", () => void perform(sourceStatus, directPath === null ? refresh : reloadFile));

	async function save(previous, source, mesh) {
		const { agent, path } = previous;
		const target = savePath(previous);
		if (!agent) {
			const bytes = new TextEncoder().encode(source);
			const mtime = await vfs.fileSystem.write(path, source, { expectedFile: previous.file, returnMtime: true });
			show({ path, source, mesh, file: { bytes, mtime } });
			store.changed({ type: "robot-wireframe", path });
			return;
		}
		const stale = () => Object.assign(new Error("The robot or its wireframe changed."), { code: "ESTALE" });
		// Compare the input and bind the edited OBJ to this instance in one transaction.
		const files = [{ action: "update", path, expectedFile: previous.file, update(value) {
			if (!previous.file && value !== previous.source) throw stale();
			return path === target ? source : value;
		} }];
		if (target !== path) files.push({ action: "create", path: target, value: source });
		await vfs.fileSystem.updateWithFiles(store.definitionPath(agent.name), raw => {
			if (!raw) throw stale();
			const current = AutomationStorage.readDefinition(raw);
			if (current.instanceId !== agent.data.instanceId || robotWireframePath({ name: agent.name, data: current }) !== path ||
				current.robot?.wireframeRevision !== agent.data.robot?.wireframeRevision) throw stale();
			current.robot ??= {};
			current.robot.wireframe = "wireframe.obj";
			current.robot.wireframeRevision = (current.robot.wireframeRevision ?? 0) + 1;
			return JSON.stringify(current, null, 2);
		}, files);
		show({ agent: { name: agent.name, data: await store.definition(agent) }, path: target, mesh, source });
		store.changed({ type: "robot-wireframe", id: agent.data.instanceId });
	}

	prompt.addEventListener("input", updateControls);
	prompt.addEventListener("keydown", event => {
		if (event.key === "Enter" && !event.shiftKey && !event.isComposing && !send.disabled) {
			event.preventDefault();
			chat.requestSubmit(send);
		}
	});
	cancel.addEventListener("click", () => edit?.abort());
	window.addEventListener("pagehide", () => edit?.abort());
	chat.addEventListener("submit", event => {
		event.preventDefault();
		void perform(chatStatus, async () => {
			const previous = active;
			const request = prompt.value.trim();
			if (!request || !previous) return;
			edit = new AbortController();
			updateControls();
			cancel.focus();
			reply.hidden = true;
			const { signal } = edit;
			status(chatStatus, "Preparing File chat…");
			const [config, definition] = await Promise.all([
				readBuilderModelConfig(), readBuilderAgentDefinition("coding"),
				loadBuilderScript("studio-file-chat.js"),
				loadBuilderScripts("tool-registry.js", "sensor-definitions.js", "workstation-tools.js", "agent-settings.js", "agent-runtime.js")
			]);
			const configFile = await new WorkspaceConfigStore(vfs).read();
			const profile = agentProfiles(configFile).builder;
			const tools = agentEnabledTools(profile, "file");
			if (!tools.has("edit_file") && !tools.has("write_file")) {
				throw new Error("Enable Edit file or Write file for Builder in Robot Profiles.");
			}
			signal.throwIfAborted();
			const instructions = [
				"This UTF-8 file is a Wavefront OBJ wireframe, with Y up and +Z forward. It uses v vertices, l polylines, and optionally f polygon boundaries.",
				"Use file tools to inspect and edit the selected OBJ file. Keep all geometry indices valid, preserve the existing geometry where possible, and summarize the change.",
				request
			].join("\n\n");
			const result = await ChatThinking.during(chat, thinking => StudioFileChat.run({ ...thinking,
				client: llmClient.create({ readApiKey: readLLMApiKey }),
				config, path: savePath(previous), source: previous.source, instruction: instructions,
				definition, profile, toolSettings: agentSettings(configFile), signal,
				onStatus: message => status(chatStatus, message)
			}));
			signal.throwIfAborted();
			if (result.text !== previous.source) {
				const mesh = parseWireframeObj(result.text);
				committing = true;
				updateControls();
				await save(previous, result.text, mesh);
				undo = { saved: active, previous };
				prompt.value = "";
				status(chatStatus, "Saved the AI edit.");
			} else {
				status(chatStatus, "File chat finished with no changes to the OBJ.");
			}
			reply.textContent = result.reply;
			reply.hidden = !result.reply;
		});
	});
	undoButton.addEventListener("click", () => void perform(chatStatus, async () => {
		if (!undo || undo.saved !== active) return;
		await save(active, undo.previous.source, undo.previous.mesh);
		undo = undefined;
		reply.hidden = true;
		status(chatStatus, "Undid the last AI edit.");
	}));

	void perform(sourceStatus, async () => {
		render = mountWireframePreview(byId("canvas"), {
			speed: byId("speed"), azimuth: byId("azimuth"), elevation: byId("elevation")
		});
		vfs = await window.vfsReady;
		if (!vfs) throw new Error("Workspace storage is unavailable. Reload the page to try again.");
		store = new AutomationStorage(vfs);
		if (directPath !== null) {
			byId("picker-field").hidden = true;
			byId("file-controls").hidden = false;
			byId("file-controls").append(reload);
			await reloadFile();
			return;
		}
		store.channel?.addEventListener("message", ({ data }) => {
			if (!["robot-created", "robot-deleted", "robot-renamed"].includes(data?.type)) return;
			refreshRobotList();
		});
		await refresh(params.get("name"));
	});
})();
