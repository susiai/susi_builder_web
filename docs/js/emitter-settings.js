"use strict";

(async () => {
	const el = id => document.getElementById("emitter-" + id);
	const settingsStatus = el("settings-status");
	const testStatus = el("test-status");
	const report = (node, message, error = false) => {
		node.textContent = message;
		node.toggleAttribute("data-error", error);
	};
	const vfs = await window.vfsReady;
	const output = new RobotEmitterStore(vfs);
	const robots = new AutomationStorage(vfs);
	const lifetime = new AbortController();
	const activity = mountEmitterActivity(document.querySelector(".emitter-activity"), output, { signal: lifetime.signal });
	window.addEventListener("pagehide", event => {
		if (event.persisted) return;
		lifetime.abort();
		output.channel?.close();
		robots.channel?.close();
	});
	const store = new WorkspaceConfigStore(vfs);
	let baseline = emitterSettings(await store.read());
	let drafts = structuredClone(baseline);
	let saving = false, testing = false;
	const fields = ["kind", "enabled", "description", "path"];
	const testDefaults = {
		speech: "Your robot is ready.", sound: "", notification: "The robot has a message for you.",
		action_log: "Checked the workspace.", question: "Should I continue?"
	};

	const target = el("target"), robotEnabled = el("robot-enabled");
	let accessDefaults = baseline;
	let instances = [], loadingTargets = true, savingAccess = false, refreshId = 0;
	function showAccess() {
		const robot = instances.find(item => item.data.instanceId === target.value);
		el("default-access").hidden = !!robot;
		el("robot-access").hidden = !robot;
		el("check-tools").hidden = !robot;
		if (robot) {
			el("check-tools").href = robotUrl(robot.name) + "#robot-capabilities";
			el("robot-label").textContent = "Enable for " + robot.name;
			if (!savingAccess) robotEnabled.checked = robotEmitterSelection(robot.data, accessDefaults).includes(el("kind").value);
		}
		target.disabled = loadingTargets || savingAccess || saving;
		robotEnabled.disabled = !robot || savingAccess || saving;
	}
	async function refreshTargets(initial = false) {
		const revision = ++refreshId;
		const [items, config] = await Promise.all([robots.instances(), store.read()]);
		if (revision !== refreshId || lifetime.signal.aborted) return;
		const previous = target.value;
		const requested = new URLSearchParams(location.search).get("name");
		accessDefaults = emitterSettings(config);
		const listChanged = items.length !== instances.length || items.some((item, index) =>
			instances[index].name !== item.name || instances[index].data.instanceId !== item.data.instanceId);
		instances = items;
		if (listChanged) target.replaceChildren(new Option("Workspace defaults", ""),
			...items.map(item => new Option(item.name, item.data.instanceId)));
		if (initial && requested !== null) {
			const matching = items.find(item => item.name === requested);
			target.value = matching?.data.instanceId ?? "";
			if (requested && !matching) report(el("access-status"), "That robot is unavailable. Select another robot to edit its emitters.", true);
		} else if (initial && items.length === 1) target.value = items[0].data.instanceId;
		else target.value = items.some(item => item.data.instanceId === previous) ? previous : "";
		setRobotPageSelection({ name: items.find(item => item.data.instanceId === target.value)?.name ?? "" });
		loadingTargets = false;
		showAccess();
	}
	target.addEventListener("change", () => {
		const item = instances.find(robot => robot.data.instanceId === target.value);
		setRobotPageSelection({ name: item?.name ?? "" });
		report(el("access-status"), "");
		showAccess();
	});
	robotEnabled.addEventListener("change", async () => {
		const robot = instances.find(item => item.data.instanceId === target.value);
		if (!robot || savingAccess) return;
		const kind = el("kind").value, enabled = robotEnabled.checked;
		savingAccess = true;
		updateControls();
		try {
			const data = await robots.setRobotTool(robot, "emitters", kind, enabled);
			++refreshId;
			const item = instances.find(item => item.data.instanceId === data.instanceId);
			if (item) item.data = data;
			report(el("access-status"), emitterTools.get(kind).title + (enabled ? " enabled for " : " disabled for ") + robot.name + ".");
		} catch (error) { report(el("access-status"), error.message || String(error), true); }
		finally { savingAccess = false; updateControls(); }
	});

	function changedFields() {
		return Object.entries(drafts).flatMap(([kind, draft]) =>
			Object.entries(draft).filter(([field, value]) => value !== baseline[kind][field])
				.map(([field, value]) => ({ kind, field, value })));
	}
	function updateControls() {
		for (const field of fields) el(field).disabled = saving || savingAccess;
		el("save").disabled = saving || savingAccess || !changedFields().length;
		el("test-text").disabled = el("test-send").disabled = testing;
		showAccess();
	}
	function showTool() {
		const kind = el("kind").value;
		const draft = drafts[kind];
		el("tool-name").textContent = "emit_" + kind;
		el("enabled").checked = draft.enabled;
		el("description").value = draft.description;
		el("voice-field").hidden = kind !== "speech";
		el("sound-field").hidden = kind !== "sound";
		el("path").value = draft.path ?? "";
		el("test-label").textContent = kind === "sound" ? "Audio file path" : kind === "question" ? "Question" : "Test text";
		el("test-text").value = kind === "sound" ? draft.path : testDefaults[kind];
		el("urgency-field").hidden = !["notification", "question"].includes(kind);
		el("choices-field").hidden = kind !== "question";
		report(testStatus, "");
		updateControls();
	}

	el("kind").addEventListener("change", () => { report(el("access-status"), ""); showTool(); });
	for (const field of fields.slice(1)) {
		el(field).addEventListener("input", () => {
			const kind = el("kind").value;
			drafts[kind][field] = field === "enabled" ? el(field).checked : el(field).value;
			report(settingsStatus, changedFields().length ? "Unsaved settings." : "Settings are up to date.");
			updateControls();
		});
	}
	el("settings-form").addEventListener("submit", async event => {
		event.preventDefault();
		if (saving) return;
		const changes = changedFields();
		if (!changes.length) return;
		saving = true;
		updateControls();
		try {
			for (const change of changes) {
				if (change.field === "description") change.value = emitterText(change.value, "The tool description", 1600);
				if (change.field === "path") {
					change.value = change.value.trim();
					if (change.value) emitterSoundType(change.value);
				}
			}
			const saved = await store.update(config => {
				const current = emitterSettings(config);
				const configured = (config.pages ??= {}).emitters ??= {};
				for (const { kind, field, value } of changes) {
					if (current[kind][field] !== baseline[kind][field] && current[kind][field] !== value) {
						throw new Error("An emitter setting changed in another tab. Reload and review it.");
					}
					(configured[kind] ??= {})[field] = value;
				}
				return config;
			});
			baseline = emitterSettings(saved);
			accessDefaults = baseline;
			robots.changed({ type: "emitter-defaults" });
			drafts = structuredClone(baseline);
			showTool();
			report(settingsStatus, "Workspace emitter settings saved.");
		} catch (error) { report(settingsStatus, error.message || String(error), true); }
		finally { saving = false; updateControls(); }
	});

	el("test-form").addEventListener("submit", async event => {
		event.preventDefault();
		if (testing) return;
		testing = true;
		updateControls();
		const kind = el("kind").value;
		try {
			const text = el("test-text").value;
			const entry = await output.emit(kind, {
				text, path: text.trim(), urgency: el("urgency").value,
				options: el("choices").value.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
			}, drafts[kind]);
			el("filter").value = "";
			await activity.refresh();
			report(testStatus, "Test added to Emitter activity.");
			if (kind === "speech" || kind === "sound") void activity.play(entry);
		} catch (error) { report(testStatus, error.message || String(error), true); }
		finally { testing = false; updateControls(); }
	});

	await refreshTargets(true);
	const refresh = () => refreshTargets().catch(error => report(el("access-status"), error.message || String(error), true));
	window.addEventListener("focus", refresh, { signal: lifetime.signal });
	robots.channel?.addEventListener("message", ({ data }) => {
		if (["robot-tools", "emitter-defaults", "robot-renamed", "robot-created", "robot-deleted"].includes(data?.type)) void refresh();
	}, { signal: lifetime.signal });
	window.addEventListener("pageshow", event => { if (event.persisted) void refresh(); });
	showTool();
	report(settingsStatus, "");
})().catch(error => {
	document.getElementById("emitter-settings-status").textContent = error.message || String(error);
});
