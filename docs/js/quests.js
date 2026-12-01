"use strict";

(() => {
	const journal = window.questJournal;
	const board = document.getElementById("quest-board");
	const page = location.pathname.split("/").pop().replace(/\.html$/, "") || "index";
	const params = new URLSearchParams(location.search);
	const $ = selector => document.querySelector(selector);
	const headline = "Everyone can make something.";
	const skill = "/Library/Skills/accessibility-review.md";
	const skillSwitch = `input[data-library-file="${skill}"]`;
	const pages = { template: "Create App", configuration_models: "Models", chat: "Chat", view: "View", apps: "Apps", configuration_browser: "Browser Connector",
		"browser-lab": "the practice tab", library_editor: "Library Editor", build_codestudio: "Code Studio", configuration_workspace: "Workspace" };

	function step(page, event, target, text, extra = {}) { return { page, event, target, text, ...extra }; }
	const chooseApp = step("apps", "project", "#project-list", "Choose an existing app below, or create a fresh practice app for this run.");
	const viewApp = step("view", "view", "#preview-frame", "Open View for your saved app and wait for its first page to appear.");
	const quests = {
		maker: { title: "Hello, Maker Night", medal: "Beacon Keeper", steps: [
			step("template", "landing", "#template-name", "Enter Maker Night as the app name, or choose your own name. Under Give it a purpose, choose Landing page."),
			step("template", "design", "#template-designs", "Pick a design for the landing page. Select its swatch to see it in the live preview."),
			step("template", "phone", "#template-phone", "Choose Phone view in the live preview to see how your design fits a narrow screen."),
			step("template", "created", "#template-create", "Choose Create App to save your app in the workspace."), viewApp
		]},
		say: { title: "Say It, Build It", medal: "Wordsmith", steps: [
			chooseApp,
			step("configuration_models", "browser-model", "#chat-provider-options", "Choose Browser model and Save settings. The first chat may need time to download the model."),
			step("chat", "headline", "#chat-input", run => 'Choose the Builder profile. Ask Chat to set the main heading in index.html to “' + run.headline + '”. Send the request and wait for the edit.', { profile: "builder", prompt: run => 'Set the main heading (h1) in index.html to “' + run.headline + '”. Add the heading if needed.' }),
			step("view", "headline-view", "#preview-frame", "Open View to reveal the new headline. If View was already open, reload it.")
		]},
		power: { title: "Power Up with Ollama", medal: "Local Legend", steps: [
			step("configuration_models", "external", "#ollama-setup", "Open the Ollama setup instructions. Install Ollama, download a model with tool support, and allow browser connections. A compatible engine already running on your computer works too.", { confirm: "My local engine is ready" }),
			step("configuration_models", "connected", "#chat-provider-options", "Choose API endpoint and select your inference engine. Ollama checks localhost on port 11434 by default. For another engine, enter its address and port to load its models."),
			step("configuration_models", "tested", "#model-list", "Select a coding model from Available models, or enter its model ID. Choose Run test. Wait for its reply."),
			step("configuration_models", "saved", "#save-chat-model", "Choose Save settings to use the tested model in Chat. If you select a different model, test it first.")
		]},
		operator: { title: "Give the Agent the Controls", medal: "Mission Control", steps: [
			step("configuration_browser", "practice", "#browser-practice-start", "Choose Open practice tab. Keep Browser Connector open for approvals."),
			step("browser-lab", "shared", "#lab-permission", "In the practice tab, choose Read and request actions, then Share with SUSI Builder."),
			step("chat", "requested", "#chat-input", "In the connected Coding Agent, choose a project and ask Builder to mark the mobile navigation check as complete.", { profile: "builder", prompt: () => "In the shared practice tab, mark the mobile navigation check as complete." }),
			step("configuration_browser", "approved", "#browser-pending", "Return to the original Browser Connector tab. Review the Mark complete request and choose Approve once. The practice tab will mark the item complete. If the request expires or you deny it, ask Chat to try again.")
		]},
		ship: { title: "Ship It", medal: "Launch Captain", steps: [
			chooseApp, step("apps", "exported", ".app-download", "Choose Download as ZIP on your selected app’s card."),
			step("apps", "external", null, "Unzip the downloaded app on your computer. Open its index.html in a fresh browser tab, then return here.", { confirm: "I opened my exported app" })
		]},
		arcade: { title: "One-Room Arcade", medal: "Crystal Scout", steps: [
			step("template", "created", "#template-purpose", "Choose the 2D game template, keep its playfield, name your game, and choose Create App.", { purpose: "game" }), viewApp,
			step("view", "crystal", "#preview-frame", "Focus the game board and use the arrow keys, WASD, or the on-screen pad to collect a crystal.")
		]},
		crew: { title: "Teach the Crew", medal: "Guild Mentor", steps: [
			step("library_editor", "skill-preview", "#studio-explorer", "Open accessibility-review.md under Skills. If it is missing, choose Add default skills in Skill Creator."),
			step("library_editor", "skill-enabled", skillSwitch, "Open Explorer if needed, then check the box beside accessibility-review.md so Chat can find this skill."),
			step("chat", "reviewed", "#chat-input", "Select a project and the Planner profile. Ask Planner to use the accessibility-review skill to check your project’s index.html for keyboard accessibility.", { profile: "planner", prompt: () => "Search the Skill Library for accessibility-review. Read this project’s index.html and use the skill to review its keyboard accessibility." })
		]},
		undo: { title: "The Undo Button", medal: "Time Tinkerer", steps: [
			chooseApp, step("build_codestudio", "selected", "#studio-editor", "Select a passage of text in the saved index.html, then open File chat. Look for Selection included."),
			step("build_codestudio", "edited", "#studio-chat-prompt", "In File chat, check that Selection included is visible. Ask it to shorten the passage, then review the saved edit.", { prompt: () => "Shorten this passage while keeping its meaning." }),
			step("build_codestudio", "undone", "#studio-chat-undo", "Choose Undo AI edit to restore the passage you started with.")
		]},
		data: { title: "Data Detective", medal: "Signal Sleuth", steps: [
			step("template", "created", "#template-purpose", "Choose Dashboard with its sample chart and table. Name the dashboard and choose Create App.", { purpose: "dashboard" }), viewApp,
			step("view", "chart-answer", "#preview-frame", "Read the chart A signal over time. Which day has the highest value for This week?", { answers: ["Day 4","Day 6","Day 7"], correct: "Day 7" }),
			step("view", "filtered", "#preview-frame", "Scroll inside the preview to The details. Type Community into Filter entries to isolate that channel."),
			step("view", "table-answer", "#preview-frame", "How many visitors came from Community? Read the Visitors column.", { answers: ["1,610","2,410","4,820"], correct: "2,410" })
		]},
		save: { title: "Save Point", medal: "Vault Keeper", steps: [
			step("configuration_workspace", "backup", "#backup-export", "Choose Download workspace backup and keep the ZIP on your computer."),
			step("configuration_workspace", "backup-file", "#backup-file", "Under Restore a workspace backup, choose the ZIP you just downloaded."),
			step("configuration_workspace", "inspected", "#backup-inspect", "Choose Inspect backup and read the summary. If you returned to this page, choose your saved ZIP again first.")
		]}
	};
	const rewards = {
		maker: "Your landing page is open in View. Take it to Chat for the next build.",
		say: "Your new headline is live in the preview. You just edited an app with the browser’s coding agent.",
		power: "Your local model answered, and its settings are saved for your next chat.",
		operator: "Your agent checked off mobile navigation with your approval.",
		ship: "Your exported app runs on its own. That ZIP is yours to keep or share.",
		arcade: "First crystal collected! Keep playing to find the rest and open the exit.",
		crew: "Chat found your skill and used its instructions for a review.",
		undo: "The original passage is back. You can try another edit with confidence.",
		data: "Case solved. Community brought in 2,410 visitors.",
		save: "You have a workspace backup, and Builder successfully read its contents."
	};
	const main = ["maker", "say", "power", "operator", "ship"];
	const runOf = state => state.runs[state.active];
	const currentStep = state => quests[state.active]?.steps[runOf(state)?.step];
	const textFor = (item, run) => typeof item.text === "function" ? item.text(run) : item.text;
	const boardUrl = "quests.html";
	const keepPageOpen = ["configuration_browser", "browser-lab", "build_codestudio"].includes(page);
	const practicePage = `<!doctype html>
<html lang="en">
<head>
	<meta charset="utf-8">
	<meta name="viewport" content="width=device-width, initial-scale=1">
	<title>Maker Night</title>
	<style>
		:root { color-scheme: dark; font: 110%/1.6 system-ui, sans-serif; background: #101725; color: #eff3ff; }
		main { max-width: 38rem; margin: 12vh auto; padding: 2rem; border-top: 4px solid #dafc3d; }
		h1 { margin: 0; font-size: clamp(2.6rem, 8vw, 5rem); line-height: 1.1; }
	</style>
</head>
<body>
	<main>
		<h1>Maker Night</h1>
		<p>Come spend an evening making things together. Everyone is welcome to bring an idea and try it out with other makers.</p>
	</main>
</body>
</html>`;
	let guide, content, announcement, marker, signature, frameRequest, restoredAttempt, projectRequest = 0;
	let previewCheckpoint;

	function locationFor(item, run) {
		const target = item.page;
		const query = new URLSearchParams();
		if (target === "view" && run.project) query.set("path", run.project);
		if (target === "chat" && run.project) query.set("project", run.project);
		if (target === "chat" && run.hub) query.set("browserSession", run.hub);
		if (item.profile) query.set("profile", item.profile);
		if (target === "build_codestudio" && run.project) query.set("file", run.project + "index.html");
		if (target === "library_editor") query.set("file", skill);
		return target + ".html" + (query.size ? "?" + query : "");
	}
	function isHere(item, run) {
		if (page !== item.page) return false;
		if (item.event === "approved") return $("#browser-chat")?.href && new URL($("#browser-chat").href).searchParams.get("browserSession") === run.hub;
		if (page === "view") return params.get("path") === run.project;
		if (page === "chat" && run.hub) return params.get("browserSession") === run.hub;
		if (page === "chat" && run.project) return $("#chat-project-path")?.textContent === run.project;
		if (page === "build_codestudio" && run.project) return $("#studio-path")?.textContent === run.project + "index.html";
		return true;
	}

	function move(state, run) {
		run.step++;
		if (run.step === quests[state.active].steps.length) {
			state.cleared[state.active] = true;
			run.awardPending = true;
			if (state.active === "maker") state.makerProject = run.project;
		}
	}

	// An IndexedDB transaction rechecks both the attempt and the checkpoint.
	// Two tabs seeing the same result can advance it only once.
	function atStep(action) {
		const before = journal.state, id = before.active, previous = runOf(before);
		if (!previous || !currentStep(before)) return Promise.resolve();
		return journal.change(state => {
			const run = runOf(state);
			if (state.active !== id || run?.attempt !== previous.attempt || run.step !== previous.step) return false;
			return action(state, run, currentStep(state));
		}).catch(journal.problem);
	}
	function advance(values = {}) {
		return atStep((state, run) => { Object.assign(run, values); move(state, run); return true; });
	}
	function start(id, fresh = false) {
		if (!Object.hasOwn(quests, id)) return;
		return journal.change(state => {
			const run = state.runs[id];
			if (!run || fresh || run.step >= quests[id].steps.length) {
				state.runs[id] = { attempt: crypto.getRandomValues(new Uint32Array(4)).join("-"), step: 0 };
			}
			state.active = id;
			state.collapsed = false;
			return true;
		}).then(state => goToStep(state)).catch(journal.problem);
	}
	function goToStep(state) {
		const item = currentStep(state);
		if (!item) { location.href = boardUrl; return; }
		// A connected practice tab has its own pairing token. Return to its hub
		// if the presenter resumes after closing the practice session.
		if (state.active === "operator" && runOf(state).step > 0) {
			if (!board) return;
			guide?.scrollIntoView({ block: "nearest" });
			return;
		}
		location.href = locationFor(item, runOf(state));
	}
	function journalLink(text) {
		const node = link(text, boardUrl);
		if (keepPageOpen) {
			node.target = "_blank";
			node.rel = "noopener";
		}
		return node;
	}
	function pause() {
		const id = journal.state.active;
		return journal.change(state => {
			if (state.active !== id) return false;
			state.active = null; return true;
		}).catch(journal.problem);
	}

	// App controllers report successful operations from their normal entry points.
	journal.signal = async (event, data = {}) => {
		const state = journal.state, run = runOf(state), item = currentStep(state);
		if (!item) return;
		if (event === "created") {
			if (data.attempt !== run.attempt) return;
			const id = state.active, steps = quests[id].steps;
			const checkpoint = steps.findIndex(step => step.event === "created");
			if (checkpoint < run.step) return;
			const required = steps[checkpoint].purpose;
			if (required && data.purpose !== required) return hint(textFor(steps[checkpoint], run));
			if (required === "game" && !data.blocks.includes("playfield")) return hint("Choose 2D game with its playfield, then create your quest app.");
			if (required === "dashboard" && (!data.blocks.includes("table") ||
				templateCatalog.dataAssets.blocks.some(id => data.blocks.includes(id)) ||
				!data.libraries.some(id => ["plotly", "uplot"].includes(id)))) return hint("Choose Dashboard with its sample chart and searchable table, then create your quest app.");
			return journal.change(latest => {
				const active = runOf(latest);
				if (latest.active !== id || active?.attempt !== data.attempt || active.step > checkpoint) return false;
				// The saved app also covers setup steps performed in a different order.
				if (id === "maker" && active.step < checkpoint && !(data.purpose === "landing" && data.phonePreview)) return false;
				active.project = data.project;
				active.step = checkpoint;
				move(latest, active);
				return true;
			}).catch(journal.problem);
		}
		if (event === "tested" && state.active === "power" && ["tested", "saved"].includes(item.event)) {
			if (data.provider !== "api") return;
			return atStep((state, run, step) => {
				run.model = data.model; run.host = data.host;
				if (step.event === "tested") move(state, run);
				return true;
			});
		}
		if (event === "backup" || event === "inspected") {
			if (state.active !== "save" || run.attempt !== data.attempt) return;
			return journal.change(latest => {
				const active = runOf(latest), checkpoint = currentStep(latest);
				if (latest.active !== "save" || active?.attempt !== data.attempt || !checkpoint) return false;
				if (event === "backup") {
					active.backupSize = data.size;
					active.step = quests.save.steps.findIndex(step => step.event === "backup-file");
				} else {
					if (checkpoint.event === "backup" || active.backupSize !== data.size) return false;
					// Successful inspection also confirms selection if the file picker just closed.
					if (checkpoint.event === "backup-file") move(latest, active);
					move(latest, active);
				}
				return true;
			}).catch(journal.problem);
		}
		if (event === "saved" && item.event === "browser-model" && data.provider === "browser") return advance();
		if (item.event !== event) return;
		switch (event) {
		case "saved": if (data.provider !== "api" || data.model !== run.model || data.host !== run.host) return; break;
		case "practice": return advance({ hub: data.hub });
		case "shared":
			if (data.hub !== run.hub || data.permission !== "interact" || !data.practice) return;
			return advance({ tab: data.tab });
		case "requested": case "approved":
			if (data.hub !== run.hub || data.tab !== run.tab || !data.agent || data.label !== "Mark complete: Check mobile navigation") return;
			break;
		case "headline":
			if (data.project !== run.project || data.provider !== "browser" || data.profile !== "builder") return;
			try {
				const source = await (await window.vfsReady).getasync(run.project + "index.html");
				const title = new DOMParser().parseFromString(source, "text/html").querySelector("h1")?.textContent.trim();
				if (runOf(journal.state)?.attempt !== run.attempt || currentStep(journal.state)?.event !== event) return;
				if (title !== run.headline) return hint("The headline still differs. Ask the Builder to edit the first h1 in index.html using the exact words in the quest prompt.");
			} catch { return; }
			break;
		case "reviewed":
			if (!data.usedSkill) return hint("Ask Chat to search for accessibility-review and use the returned checklist in its reply.");
			break;
		case "edited": case "undone": if (data.file !== run.project + "index.html" || (event === "edited" && !data.selected)) return; break;
		case "exported": if (data.project !== run.project) return; break;
		}
		return advance();
	};

	function hint(message) {
		const status = $("#quest-guide-status");
		if (status && status.textContent !== message) status.textContent = message;
	}

	function checkPage() {
		const state = journal.state, item = currentStep(state), run = runOf(state);
		if (!item || document.visibilityState === "hidden" || !isHere(item, run)) return;
		const name = page === "template" && $("#template-name");
		if (name && state.active === "maker" && run.appName && restoredAttempt !== run.attempt) {
			restoredAttempt = run.attempt;
			if (name.value === name.defaultValue) {
				name.value = run.appName;
				name.dispatchEvent(new Event("change", { bubbles: true }));
			}
		}
		let done = false;
		switch (item.event) {
		case "landing":
			if ($("#template-purpose")?.value === "landing" && name.value.trim() && name.value !== name.defaultValue)
				void advance({ appName: name.value.trim() });
			return;
		case "phone": done = $("#template-phone")?.getAttribute("aria-pressed") === "true"; break;
		case "view": done = $("#preview-frame")?.hidden === false; break;
		case "crystal": case "filtered": case "headline-view":
			done = previewCheckpoint?.attempt === run.attempt && previewCheckpoint.event === item.event;
			break;
		case "skill-preview": done = $("#studio-path")?.textContent === skill.slice("/Library".length); break;
		case "shared":
			if ($("#lab-permission")?.disabled && $("#lab-permission").value !== "interact")
				hint("This checklist is read-only. Use Lost the connection? below to start a fresh practice session with actions enabled.");
			break;
		case "skill-enabled": done = !!$(skillSwitch + ":checked:enabled"); break;
		case "selected": done = !!$("#studio-chat:not([hidden]) #studio-chat-selection:not([hidden])"); break;
		case "backup-file": {
			const file = $("#backup-file")?.files[0];
			done = file && file.size === run.backupSize;
			if (file && !done) hint("Choose the workspace backup you downloaded for this quest.");
			break;
		}
		}
		if (done) void advance();
	}

	function element(tag, text, className) {
		const node = document.createElement(tag);
		if (text) node.textContent = text;
		if (className) node.className = className;
		return node;
	}

	let awardOverlay, awardTimer, claimingAward;
	function dismissAward() {
		clearTimeout(awardTimer);
		awardOverlay?.remove();
		awardOverlay = null;
	}
	function showAward(id) {
		dismissAward();
		const quest = quests[id], isMain = main.includes(id);
		const overlay = awardOverlay = element("div", null, "quest-award");
		overlay.setAttribute("aria-hidden", "true"); // The guide announces the medal in its live region.
		const card = element("div", null, "quest-award-card");
		card.dataset.kind = isMain ? "main" : "side";
		const crest = element("div", null, "quest-award-crest");
		const medal = element("img");
		medal.alt = "";
		medal.width = medal.height = 112;
		medal.src = "assets/quest-firefly.webp";
		crest.append(medal);
		const copy = element("div", null, "quest-award-copy");
		copy.append(element("span", isMain ? "Main quest cleared" : "Side quest cleared", "quest-award-label"),
			element("strong", quest.medal, "quest-award-name"), element("span", quest.title, "quest-award-quest"));
		card.append(crest, copy);
		overlay.append(card);
		if (overlay.showPopover) overlay.popover = "manual";
		document.body.append(overlay);
		overlay.showPopover?.();
		awardTimer = setTimeout(dismissAward, 3400);
	}
	function claimAward() {
		const state = journal.state, id = state.active, run = runOf(state);
		if (!run?.awardPending || claimingAward === run.attempt ||
			document.visibilityState !== "visible" || !document.hasFocus()) return;
		// The final action can finish in another tab. Only one foreground page gets the medal.
		claimingAward = run.attempt;
		let claimed = false;
		journal.change(latest => {
			const current = runOf(latest);
			if (latest.active !== id || current?.attempt !== run.attempt || !current.awardPending ||
				document.visibilityState !== "visible" || !document.hasFocus()) return false;
			delete current.awardPending;
			claimed = true;
			return true;
		}).then(latest => {
			if (claimed && runOf(latest)?.attempt === run.attempt) showAward(id);
		}).catch(journal.problem).finally(() => {
			if (claimingAward === run.attempt) claimingAward = null;
		});
	}
	function button(text, action) {
		const node = element("button", text); node.type = "button"; node.addEventListener("click", action); return node;
	}
	function link(text, url) {
		const node = element("a", text); node.href = url; return node;
	}
	async function offerSavedApp(actions, run) {
		// An earlier version could save the project and leave its quest at Create App.
		if (!run.appName) return;
		try {
			const { project } = await pageSettings.read("chat");
			if (!project) return;
			const vfs = await window.vfsReady;
			const manifest = await new ProjectCatalog(vfs).readManifest(project);
			if (manifest?.name !== run.appName || !manifest.purpose) return;
			await vfs.fileSystem.stat(project + "index.html");
			if (actions.isConnected) actions.append(button("Continue with saved app " + project, () => advance({ project })));
		} catch { /* A deleted or moved project is no longer a continuation option. */ }
	}
	async function projectChoice(container, state, run) {
		const request = ++projectRequest;
		try {
			const vfs = await window.vfsReady, catalog = new ProjectCatalog(vfs);
			const paths = await catalog.listPaths();
			if (request !== projectRequest || !container.isConnected) return;
			const picker = element("select"); picker.setAttribute("aria-label", "Practice project");
			for (const path of paths) picker.add(new Option(path, path));
			if (paths.includes(state.makerProject)) picker.value = state.makerProject;
			async function choose(create) {
				for (const control of container.querySelectorAll("button,select")) control.disabled = true;
				try {
					const project = create ? await catalog.create("Maker Night practice", { indexHtml: practicePage }) : picker.value;
					const source = await vfs.getasync(project + "index.html");
					const title = new DOMParser().parseFromString(source, "text/html").querySelector("h1")?.textContent.trim();
					await atStep((latest, activeRun, item) => {
						if (item.event !== "project" || activeRun.attempt !== run.attempt) return false;
						Object.assign(activeRun, { project, headline: title === headline ? "Make something together tonight." : headline });
						move(latest, activeRun);
						return true;
					});
					if (runOf(journal.state)?.attempt === run.attempt) goToStep(journal.state);
				} catch (error) {
					journal.problem(error);
					for (const control of container.querySelectorAll("button,select")) control.disabled = false;
				}
			}
			if (paths.length) container.append(picker, button("Use selected app", () => choose(false)));
			container.append(button("Create a practice app", () => choose(true)));
		} catch (error) { journal.problem(error); }
	}
	function updateBoard(state) {
		if (!board) return;
		const tally = Object.keys(quests).filter(id => state.cleared[id]).length;
		$("#quest-tally").textContent = tally + " / 10 cleared";
		$("#quest-meter").value = tally;
		for (const card of board.querySelectorAll("[data-quest]")) {
			const id = card.dataset.quest, quest = quests[id], run = state.runs[id];
			const unfinished = run && run.step < quest.steps.length;
			const active = unfinished && state.active === id;
			card.dataset.state = active ? "active" : unfinished ? "paused" : state.cleared[id] ? "completed" : "available";
			card.toggleAttribute("data-cleared", !!state.cleared[id]);
			card.querySelector(".quest-state").textContent = active ? "In progress" : unfinished ? "Paused" : state.cleared[id] ? "✓ Completed" : "Available";
			const trigger = card.querySelector("[data-track]");
			trigger.disabled = false;
			trigger.textContent = unfinished ? "Resume quest" : state.cleared[id] ? "Replay quest" : "Start quest";
			trigger.setAttribute("aria-label", trigger.textContent + " · " + quest.title);
			if (!card.querySelector(".quest-restart")) {
				const restart = button("Restart from step one", () => start(id, true));
				restart.className = "quest-restart";
				card.querySelector("details").append(restart);
			}
			card.querySelector(".quest-restart").hidden = !unfinished;
		}
	}

	function findTarget(item, run) {
		if (!item?.target || !isHere(item, run)) return null;
		if (item.event === "exported") return Array.from(document.querySelectorAll(".app-download")).find(node => node.closest("li")?.querySelector("h2")?.textContent === run.project);
		return $(item.target);
	}
	function reposition() {
		if (!guide || board || guide.hidden) return;
		const rect = marker?.getBoundingClientRect();
		if (page === "chat") {
			const transcript = $(".chat-transcript")?.getBoundingClientRect();
			if (transcript) {
				guide.style.setProperty("--guide-left", (transcript.left + 8) + "px");
				guide.style.setProperty("--guide-top", (transcript.top + 6) + "px");
			}
		}
		guide.removeAttribute("data-position");
		if (journal.state.collapsed) return;
		const sidebar = page === "chat" && $("#chat-projects");
		if (sidebar?.offsetWidth && getComputedStyle(sidebar).position === "absolute") {
			guide.dataset.position = "bottom";
			return;
		}
		if (!rect) return;
		const box = guide.getBoundingClientRect();
		const overlap = (left, top) =>
			Math.max(0, Math.min(rect.right, left + box.width) - Math.max(rect.left, left)) *
			Math.max(0, Math.min(rect.bottom, top + box.height) - Math.max(rect.top, top));
		const leftOverlap = overlap(box.left, box.top);
		if (!leftOverlap) return;
		const rightOverlap = overlap(document.documentElement.clientWidth - box.width - 12, box.top);
		const bottomOverlap = overlap(12, innerHeight - box.height - 10);
		if (rightOverlap < leftOverlap && rightOverlap <= bottomOverlap) guide.dataset.position = "right";
		else if (bottomOverlap < leftOverlap) guide.dataset.position = "bottom";
	}
	function highlight() {
		const state = journal.state, item = currentStep(state);
		const target = item && !state.collapsed ? findTarget(item, runOf(state)) : null;
		if (target !== marker) {
			marker?.classList.remove("quest-target");
			marker = target;
			marker?.classList.add("quest-target");
		}
		reposition();
	}
	function syncPage() {
		if (frameRequest || !journal.state.active) return;
		frameRequest = requestAnimationFrame(() => {
			frameRequest = 0;
			render();
			checkPage();
		});
	}

	function render() {
		const state = journal.state, run = runOf(state), quest = quests[state.active], item = currentStep(state);
		if (!quest) { guide?.remove(); guide = null; signature = ""; highlight(); return; }
		const here = item && isHere(item, run);
		const key = [state.revision, here].join(":");
		if (key === signature) { highlight(); return; }
		signature = key;
		const hadFocus = guide?.contains(document.activeElement);
		const focusAction = hadFocus && document.activeElement.dataset.focus;
		if (!guide) {
			guide = element("aside", null, "quest-guide");
			guide.setAttribute("aria-label", "Quest guide");
			announcement = element("span", null, "qg-announcement");
			announcement.setAttribute("role", "status");
			content = element("div");
			guide.append(announcement, content);
			if (board) board.querySelector(".journal-cover").after(guide);
			else document.body.append(guide);
		}
		content.replaceChildren();
		const spoken = item ? "Step " + (run.step + 1) + ". " + textFor(item, run) : quest.title + " complete. " + quest.medal + " medal earned.";
		if (spoken !== announcement.textContent) announcement.textContent = spoken;
		guide.toggleAttribute("data-compact", !!state.collapsed && !board);
		const top = element("div", null, "qg-top");
		const label = element("span", item ? "✦  Quest guide" : "✓  Quest cleared");
		top.append(label);
		if (!board) {
			const toggle = button(state.collapsed ? "Expand" : "Collapse", () => journal.change(s => {
				if (s.active !== state.active) return false;
				s.collapsed = !s.collapsed; return true;
			}).catch(journal.problem));
			toggle.dataset.focus = "collapse"; toggle.setAttribute("aria-expanded", String(!state.collapsed)); top.append(toggle);
		}
		const title = element("strong", quest.title, "qg-title");
		title.tabIndex = -1;
		content.append(top, title);
		if (!state.collapsed || board) {
			const body = element("div", null, "qg-body");
			content.append(body);
			if (item) {
				body.append(element("small", "Step " + (run.step + 1) + " of " + quest.steps.length + " · " + pages[item.page]));
				const progress = element("progress");
				progress.max = quest.steps.length; progress.value = run.step;
				progress.setAttribute("aria-label", "Quest steps completed");
				body.append(progress);
				body.append(element("p", textFor(item, run)));
				if (run.project) body.append(element("div", run.project, "qg-project"));
				const actions = element("div", null, "qg-actions"); body.append(actions);
				if (!here) {
					const returnToTab = state.active === "operator" && ["shared", "approved"].includes(item.event);
					if (returnToTab) {
						actions.append(element("p", item.event === "shared" ? "Switch to the practice tab you opened." : "Switch to the Browser Connector tab that opened the checklist."));

					} else {
						const open = link("Open " + pages[item.page] + " ↗", locationFor(item, run));
						if (state.active === "operator" && item.page === "chat") { open.target = "_blank"; open.rel = "noopener"; }
						actions.append(open);
					}
				} else if (item === chooseApp) {
					void projectChoice(actions, state, run);
				} else if (item.confirm) {
					actions.append(button(item.confirm, () => advance()));
					if (state.active === "power") actions.append(button("Show setup instructions", () => {
						$("#open-ollama-guide")?.click();
					}));
				} else if (item.answers) {
					for (const answer of item.answers) actions.append(button(answer, () => {
						if (answer === item.correct) void advance();
						else $("#quest-guide-status").textContent = "Take another look at the " + (item.event === "chart-answer" ? "last point on the This week line." : "Community row.");
					}));
				} else {
					if (item.prompt) actions.append(button("Use quest prompt", () => {
						const prompt = $(item.target);
						if (!prompt) return;
						if (prompt.value.trim()) { $("#quest-guide-status").textContent = "Clear your draft first, or send your own request."; return; }
						prompt.value = item.prompt(run); prompt.dispatchEvent(new Event("input", { bubbles: true })); prompt.focus();
					}));
					if (item.target) actions.append(button("Show control", () => {
						const target = findTarget(item, run);
						if (target?.getClientRects().length) target.scrollIntoView({ block: "center", inline: "nearest" });
						else $("#quest-guide-status").textContent = "Follow the instruction above to reveal this control.";
						reposition();
					}));
				}
				if (here && state.active === "maker" && item.event === "created") void offerSavedApp(actions, run);
				if (state.active === "operator" && run.step > 0) {
					const recovery = element("details", null, "qg-recovery");
					recovery.append(element("summary", "Lost the connection?"),
						element("p", "Open a fresh checklist to pair the tabs again."),
						button("Reconnect practice session", () => start("operator", true)));
					body.append(recovery);
				}
				if (item.event === "undone" && here && history.state?.studioUndo?.path !== run.project + "index.html") {
					actions.append(button("Repeat the practice edit", () => atStep((latest, activeRun) => {
						activeRun.step = 1;
						return true;
					})));
				}
				const status = element("p"); status.id = "quest-guide-status"; status.setAttribute("role", "status"); body.append(status);
			} else {
				body.append(element("p", rewards[state.active]));
				body.append(element("small", Object.keys(state.cleared).length + " / 10 quests cleared"));
				const next = main[main.indexOf(state.active) + 1];
				const actions = element("div", null, "qg-actions");
				if (main.includes(state.active) && next) actions.append(button("Next main quest →", () => start(next)));
				actions.append(button("Replay quest", () => start(state.active, true)));
				body.append(actions);
			}
			const footer = element("footer");
			if (item) footer.append(button("Pause quest", () => {
				if (keepPageOpen) {
					window.open(boardUrl, "_blank", "noopener");
					void pause();
				} else pause().then(() => { location.href = boardUrl; });
			}));
			if (!board) footer.append(journalLink("Quest journal"));
			if (!item) footer.append(button(board ? "Back to board" : "Dismiss guide", () => {
				journal.change(latest => {
					if (latest.active !== state.active || runOf(latest)?.attempt !== run.attempt) return false;
					latest.active = null; return true;
				}).catch(journal.problem);
			}));
			body.append(footer);
		}
		if (hadFocus && !focusAction) title.focus({ preventScroll: true });
		if (focusAction) guide.querySelector('[data-focus="collapse"]')?.focus({ preventScroll: true });
		highlight();
	}

	board?.addEventListener("click", event => {
		const trigger = event.target.closest("[data-track]");
		if (trigger) void start(trigger.dataset.track);
	});
	document.addEventListener("click", event => {
		if (currentStep(journal.state)?.event === "design" && page === "template" && event.target.closest('input[name="design"]')) void advance();
	});
	document.addEventListener("change", event => {
		const state = journal.state;
		if (event.target.id === "template-name" && state.active === "maker" && currentStep(state)?.page === "template") {
			const value = event.target.value.trim(), run = runOf(state);
			if (run.step > 0 && value && value !== run.appName) {
				void atStep((latest, activeRun) => { activeRun.appName = value; return true; });
			}
		}
		syncPage();
	});
	document.addEventListener("visibilitychange", () => {
		if (document.hidden) dismissAward();
		else { claimAward(); syncPage(); }
	});
	window.addEventListener("pagehide", dismissAward);
	document.addEventListener("input", syncPage);
	const observer = new MutationObserver(records => {
		if (records.some(record => !guide?.contains(record.target) && !board?.contains(record.target))) syncPage();
	});
	function refresh() {
		updateBoard(journal.state); render(); checkPage(); claimAward();
		observer.disconnect();
		if (journal.state.active && !board) observer.observe(document.body, { subtree: true, childList: true, characterData: true,
			attributes: true, attributeFilter: ["hidden", "aria-pressed", "aria-current", "data-projects-open", "disabled"] });
	}
	window.addEventListener("quest-journal-update", refresh);
	window.addEventListener("resize", syncPage);
	document.addEventListener("scroll", syncPage, { capture: true, passive: true });

	// These self-contained observers run only in the selected quest's sandboxed
	// preview. Only milestone names cross back through the existing preview bridge.
	journal.previewOptions = folder => {
		const state = journal.state, run = runOf(state);
		if (run?.project !== folder) return {};
		let observe;
		if (state.active === "arcade") observe = function (report) {
			const count = document.getElementById("game-crystals");
			if (!count) return;
			const check = () => {
				if (parseInt(count.textContent, 10) > 0) { watch.disconnect(); report("crystal"); }
			};
			const watch = new MutationObserver(check);
			watch.observe(count, { childList: true, characterData: true, subtree: true });
			check();
		};
		if (state.active === "data") observe = function (report) {
			const filter = document.getElementById("table-filter");
			const check = () => report(filter?.value.trim().toLowerCase() === "community" ? "filtered" : "");
			filter?.addEventListener("input", check);
			check();
		};
		if (state.active === "say") observe = function (report) {
			const heading = document.querySelector("h1")?.textContent.trim();
			if (heading === "Everyone can make something." || heading === "Make something together tonight.") report(heading);
		};
		if (!observe) return {};
		return { observe, onObservation(value) {
			if (runOf(journal.state)?.attempt !== run.attempt) return;
			// A player can act before the preceding checkpoint commits. Recheck what
			// this preview showed when the guide reaches the matching step.
			let event;
			if (state.active === "say" && value === run.headline) event = "headline-view";
			if (state.active === "arcade" && value === "crystal") event = "crystal";
			if (state.active === "data" && value === "filtered") event = "filtered";
			previewCheckpoint = { attempt: run.attempt, event };
			checkPage();
		} };
	};
	refresh();
})();
