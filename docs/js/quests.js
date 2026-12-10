"use strict";

(() => {
	const journal = window.questJournal;
	const board = document.getElementById("quest-board");
	const page = location.pathname.split("/").pop().replace(/\.html$/, "") || "index";
	const params = new URLSearchParams(location.search);
	const launchMaker = board && params.get("start") === "maker";
	const $ = selector => document.querySelector(selector);
	const headline = "Everyone can make something.";
	const skill = "/Library/Skills/accessibility-review.md";
	const viewChapter = "/Library/Manual/10-reference/02-view.md";
	const manualQuery = "View and saved app preview";
	const skillSwitch = `input[data-library-file="${skill}"]`;
	const starterPicker = "#template-starter-picker:not([hidden]), #template-purpose:not([hidden])";
	const pages = { template: "Create App", configuration_chat_models: "Chat Models", chat: "Chat", view: "View", apps: "Apps", configuration_browser: "Browser Connector",
		"browser-lab": "the practice tab", library_editor: "Library Editor", app_build_codingagent: "Coding Agent", app_build_codestudio: "Code Studio", "app_build_unkernel-linux-bash": "Linux Terminal", configuration_unkernel: "Unkernel Relay", configuration_workspace: "Workspace" };

	function step(page, event, target, text, extra = {}) { return { page, event, target, text, ...extra }; }
	const chooseApp = step("apps", "project", "#project-list", "Choose an existing app below, or create a fresh practice app for this run.");
	const viewApp = step("view", "view", "#preview-frame", "Open View for your saved app and wait for its first page to appear.");
	const linuxPage = "app_build_unkernel-linux-bash";
	const zlibDir = run => "~/zlib-" + run.attempt.split("-")[0];
	const quests = {
		maker: { title: "Hello, Maker Night", medal: "Beacon Keeper", steps: [
			step("template", "landing", "#template-name", "Choose Landing page as the starter template, then enter Maker Night or your own app name."),
			step("template", "design", "#template-designs", "Pick a design for the landing page. Select its swatch to see it in the live preview."),
			step("template", "phone", "#template-phone", "Choose Phone view in the live preview to see how your design fits a narrow screen."),
			step("template", "created", "#template-create", "With Landing page selected, choose Create App to save it in the workspace.", { purpose: "landing" }), viewApp
		]},
		manual: { title: "Ask the Manual", medal: "Wayfinder", steps: [
			step("chat", "manual-search", "#chat-input", "Ask Chat where to see a saved change, or search the Manual on this device without a model.", { prompt: () => `Search the Builder Manual for ‘${manualQuery}’. Where can I see the changes Coding Agent makes to my app?` }),
			step("library_editor", "open-source", "#studio-editor", "Open “View and saved app preview” and find out how to see an edit after it is saved. You can open it from the Chat result or this guide.", { file: viewChapter }),
			step("apps", "manual-view", '#project-list a[data-action="play"]', "In Apps, choose View on a saved app. Its preview opens in a new tab. After a later edit, reload that tab to see the change.")
		]},
		remember: { title: "Remember Why", medal: "Memory Keeper", steps: [
			step("chat", "empty-chat", "#chat-project-new", "Choose New chat in the Timeline to give this decision its own conversation. An empty chat is ready to use."),
			step("chat", "decision", "#chat-input", "Tell Chat why visitors need written directions when they are offline, then wait for its reply.", { prompt: () => "For Maker Night we chose written directions because visitors may arrive offline. What should our venue page include?" }),
			step("chat", "notebook-saved", "#chat-create-notebook", "In the same conversation, choose Create Notebook Entry. Wait in Interaction Notebook while the entry is written and named."),
			step("library_editor", "studio-saved", "#studio-editor", "Choose Edit in Library Editor. Add “Use the north entrance.” below the title and save the file. Leave its Library checkbox checked."),
			step("app_build_codingagent", "empty-agent", "#chat-project-new", "Select a project with an empty conversation, or choose New project to create a practice project for the lookup.", { profile: "chat" }),
			step("app_build_codingagent", "notebook-search", "#chat-input", "Ask Coding Agent to search your Notebook for the decision. Expand the result to check the directions and the entrance.", { profile: "chat", prompt: run => "Search my Interaction Notebook for “" + run.file.split("/").pop().replace(/\.md$/i, "") + "”. Why did we choose written directions for Maker Night, and which entrance should visitors use?" }),
			step("library_editor", "open-source", "#studio-editor", "Open your entry from the Notebook search result. Compare the returned passage with your saved decision and entrance.")
		]},
		say: { title: "Say It, Build It", medal: "Wordsmith", steps: [
			chooseApp,
			step("configuration_chat_models", "browser-model", "#chat-provider-options", "Choose Browser model and Add to worker. The first chat may need time to download the model."),
			step("app_build_codingagent", "headline", "#chat-input", run => 'In Coding Agent, choose builder and use the workspace default browser model. Ask it to set the main heading in index.html to “' + run.headline + '”. Send the request and wait for the edit.', { profile: "builder", prompt: run => 'Set the main heading (h1) in index.html to “' + run.headline + '”. Add the heading if needed.' }),
			step("view", "headline-view", "#preview-frame", "Open View to reveal the new headline. If View was already open, reload it.")
		]},
		power: { title: "Power Up with Ollama", medal: "Local Legend", steps: [
			step("configuration_chat_models", "external", "#ollama-setup", "Open the Ollama setup instructions. Install Ollama, download a model with tool support, and allow browser connections. A compatible engine already running on your computer works too.", { confirm: "My local engine is ready" }),
			step("configuration_chat_models", "connected", "#chat-provider-options", "Choose API endpoint and select your inference engine. Ollama checks localhost on port 11434 by default. Use Check connection or Refresh list if your engine is already selected."),
			step("configuration_chat_models", "tested", "#model-list", "Select a coding model from Available models, or enter its model ID. Choose Run test. Wait for its reply."),
			step("configuration_chat_models", "saved", "#save-chat-model", "Choose Add to worker to use the tested model in Chat. If you select a different model, test it first.")
		]},
		operator: { title: "Give the Agent the Controls", medal: "Mission Control", steps: [
			step("configuration_browser", "practice", "#browser-practice-start", "Choose Open practice tab. Keep Browser Connector open for approvals."),
			step("browser-lab", "shared", "#lab-permission", "In the practice tab, choose Read and request actions, then Share with SUSI Builder."),
			step("app_build_codingagent", "requested", "#chat-input", "In the connected Coding Agent, choose a project and ask builder to mark the mobile navigation check as complete.", { profile: "builder", prompt: () => "In the shared practice tab, mark the mobile navigation check as complete." }),
			step("configuration_browser", "approved", "#browser-pending", "Return to the original Browser Connector tab. Review the Mark complete request and choose Approve once. The practice tab will mark the item complete. If the request expires or you deny it, ask Coding Agent to try again.")
		]},
		control: { title: "Total Control", medal: "Source Builder", steps: [
			step("configuration_unkernel", "relay-tested", "#relay-activate", "Start wisp.py on the computer running your browser with python3.12 wisp.py, or follow the host instructions below for another runtime. Keep the relay running, enter its WebSocket address (normally ws://127.0.0.1:6680/), and choose Activate & Test."),
			step(linuxPage, "git-installed", "#console-output", "Exit any shells using the old settings. Open a fresh Bash session and check the relay address above it. Update the package lists and install Git, Make, and the C compiler. The last command prints the Git version.", {
				command: () => "sudo apt-get -o APT::Update::Error-Mode=any update && sudo apt-get install --no-install-recommends git ca-certificates gcc libc6-dev make && git --version",
				output: /^git version \d+\.\d+\.\d+/
			}),
			step(linuxPage, "zlib-cloned", "#console-output", "Clone the zlib release into your Debian home directory and print its tag. If you already cloned it for this attempt, run the git -C part again.", {
				command: run => `git clone --depth 1 --branch v1.3.1 https://github.com/madler/zlib.git ${zlibDir(run)} && git -C ${zlibDir(run)} describe --tags --exact-match`,
				output: /^v1\.3\.1$/
			}),
			step(linuxPage, "minigzip-built", "#console-output", "Configure zlib and build its minigzip example with Make. The last command shows the executable’s size.", {
				command: run => `cd ${zlibDir(run)} && ./configure --static && make minigzip && test -x minigzip && du -h minigzip`,
				output: /^\d+[\d.]*[KMG]?\s+minigzip$/
			}),
			step(linuxPage, "minigzip-ran", "#console-output", "Run the program you built. The first minigzip compresses your message. The second reads those bytes and prints the original text.", {
				command: run => `cd ${zlibDir(run)} && echo 'Hello from zlib!' | ./minigzip | ./minigzip -d`,
				output: /^Hello from zlib!$/
			})
		]},
		ship: { title: "Ship It", medal: "Launch Captain", steps: [
			chooseApp, step("apps", "exported", ".app-download", "Choose Download as ZIP on your selected app’s card."),
			step("apps", "external", null, "Unzip the downloaded app on your computer. Open its index.html in a fresh browser tab, then return here.", { confirm: "I opened my exported app" })
		]},
		arcade: { title: "One-Room Arcade", medal: "Crystal Scout", steps: [
			step("template", "created", starterPicker, "Open a saved game below, or create a 2D game with a playfield and a reachable crystal.", { purpose: "game", reuse: true }), viewApp,
			step("view", "crystal", "#preview-frame", "Focus the game board and use the arrow keys, WASD, or the on-screen pad to collect a crystal.")
		]},
		crew: { title: "Teach the Crew", medal: "Guild Mentor", steps: [
			step("library_editor", "skill-preview", "#studio-explorer", "Open accessibility-review.md under Skills. If it is missing, choose Add default skills in Skill Creator."),
			step("library_editor", "skill-enabled", skillSwitch, "Open Explorer if needed, then check the box beside accessibility-review.md so planner can find this skill."),
			step("app_build_codingagent", "reviewed", "#chat-input", "Select a project and the planner profile. Ask planner to use the accessibility-review skill to check your project’s index.html for keyboard accessibility.", { profile: "planner", prompt: () => "Search the Skill Library for accessibility-review. Read this project’s index.html and use the skill to review its keyboard accessibility." })
		]},
		undo: { title: "The Undo Button", medal: "Time Tinkerer", steps: [
			chooseApp, step("app_build_codestudio", "selected", "#studio-editor", "Select a passage of text in the saved index.html, then open File chat. Look for Selection included."),
			step("app_build_codestudio", "edited", "#studio-chat-prompt", "In File chat, check that Selection included is visible. Ask it to shorten the passage, then review the saved edit.", { prompt: () => "Shorten this passage while keeping its meaning." }),
			step("app_build_codestudio", "undone", "#studio-chat-undo", "If File chat shows a reply, choose Continue to editor. Then choose Undo AI edit to restore the passage.")
		]},
		data: { title: "Data Detective", medal: "Signal Sleuth", steps: [
			step("template", "created", starterPicker, "Open a saved dashboard below, or create a Dashboard with the sample weekly chart and Community visitor table.", { purpose: "dashboard", reuse: true }), viewApp,
			step("view", "chart-answer", "#preview-frame", "Read the chart A signal over time. Which day has the highest value for This week?", { answers: ["Day 4","Day 6","Day 7"], correct: "Day 7" }),
			step("view", "filtered", "#preview-frame", "Scroll inside the preview to The details. Type Community into Filter entries to isolate that channel."),
			step("view", "table-answer", "#preview-frame", "How many visitors came from Community? Read the Visitors column.", { answers: ["1,610","2,410","4,820"], correct: "2,410" })
		]},
		worlds: { title: "A File in Two Worlds", medal: "Shell Traveler", steps: [
			step("app_build_unkernel-linux-bash", "shell-file", "#console-output", "At the Bash prompt, run this command to create your practice file. Then choose Check shared file.", { command: run => "echo 'Hello from Debian' > ~/susi" + run.file }),
			step("app_build_codestudio", "studio-saved", "#studio-editor", "Replace Hello from Debian with Hello from Studio on its own line. Save the file, then return to your Linux Terminal tab."),
			step("app_build_unkernel-linux-bash", "shell-read", "#console-output", "Read the same file back in Bash. The extra echo finishes the line even if you saved it without a newline.", { command: run => "cat ~/susi" + run.file + "; echo" })
		]},
		card: { title: "Move One Card", medal: "Board Keeper", steps: [
			step("template", "created", starterPicker, "Open a saved board below, or create a Kanban board with Backlog and Done columns.", { purpose: "kanban", reuse: true }),
			step("view", "card-created", "#preview-frame", "In Backlog, choose Add card. Title it “Test the RSVP link”. Add two checklist items, such as “Open the form” and “Submit a test RSVP”, then save the card."),
			step("view", "card-done", "#preview-frame", "Open your card and check both items. Choose Done under Move to column and save, or save the checks and drag the card into Done."),
			step("view", "card-reopened", "#preview-frame", "Reopen the board to see your card and its completed checklist in Done.")
		]},
		save: { title: "Save Point", medal: "Vault Keeper", steps: [
			step("configuration_workspace", "backup", "#backup-export", "Choose Download workspace backup and keep the ZIP on your computer."),
			step("configuration_workspace", "backup-file", "#backup-file", "Under Restore a workspace backup, choose the ZIP you just downloaded."),
			step("configuration_workspace", "inspected", "#backup-inspect", "Choose Inspect backup and read the summary. If you returned to this page, choose your saved ZIP again first.")
		]}
	};
	const rewards = {
		maker: "Your landing page is saved and open in View.",
		manual: "You followed the Builder Manual from a search result to a running preview of a saved app.",
		remember: "Coding Agent retrieved the decision you saved in Chat, including your edit to the Notebook entry.",
		say: "Your new headline is live in the preview. You just edited an app with the browser’s coding agent.",
		power: "Your local model answered, and its settings are saved for your next chat.",
		control: "You used the relay to install Git, cloned zlib from GitHub, and ran the compressor you built in Debian.",
		operator: "Your agent checked off mobile navigation with your approval.",
		ship: "Your exported app runs on its own. That ZIP is yours to keep or share.",
		arcade: "First crystal collected! Keep playing to find the rest and open the exit.",
		crew: "planner found your skill and used its instructions for a review.",
		undo: "The original passage is back. You can try another edit with confidence.",
		data: "Case solved. Community brought in 2,410 visitors.",
		worlds: "Bash printed the line you saved in Code Studio. Both tools used the same workspace file.",
		card: "Your RSVP card and its completed checklist are still in Done on the reopened board.",
		save: "You have a workspace backup, and Builder successfully read its contents."
	};
	const main = ["maker", "ship", "manual", "say", "power", "remember", "operator", "control"];
	const totalQuests = Object.keys(quests).length;
	const runOf = state => state.runs[state.active];
	const currentStep = state => quests[state.active]?.steps[runOf(state)?.step];
	const textFor = (item, run) => typeof item.text === "function" ? item.text(run) : item.text;
	const boardUrl = "quests.html";
	const keepPageOpen = ["configuration_browser", "browser-lab", "app_build_codestudio"].includes(page);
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
	let guide, content, announcement, marker, signature, frameRequest, projectRequest = 0;
	let previewCheckpoint;

	journal.makerTemplate = () => {
		const state = journal.state, item = currentStep(state);
		if (state.active !== "maker" || item?.page !== "template") return;
		const { appName, design } = runOf(state);
		return { appName, design, restore: item.event !== "landing", phoneSeen: item.event === "created" };
	};

	function locationFor(item, run) {
		const target = item.page;
		const query = new URLSearchParams();
		if (target === "view" && run.project) query.set("path", run.project);
		if (target === "app_build_codingagent" && run.project) query.set("project", run.project);
		if (target === "app_build_codingagent" && run.hub) query.set("browserSession", run.hub);
		if (item.profile) query.set("profile", item.profile);
		if (target === "app_build_codestudio") query.set("file", run.file || run.project + "index.html");
		if (target === "library_editor") query.set("file", item.file || run.file || skill);
		if (target === "chat" && run.chat) query.set("conversation", run.chat);
		return target + ".html" + (query.size ? "?" + query : "");
	}
	function isHere(item, run) {
		if (page === "library_notebook" && item.event === "notebook-saved" && $("#notebook-draft:not([hidden])")) return true;
		if (item.event === "manual-view" && page === "view") {
			return isVfsProjectIndex((params.get("path") || "").slice(1) + "index.html") && $("#preview-frame")?.hidden === false;
		}
		if (page !== item.page) return false;
		if (page === "chat" && run.chat) return $("button[data-project-path][aria-current=true]")?.dataset.projectPath === run.chat;
		if (page === "library_editor" && (item.file || run.file)) return $("#studio-path")?.textContent === (item.file || run.file).slice("/Library".length);
		if (item.event === "approved") return $("#browser-chat")?.href && new URL($("#browser-chat").href).searchParams.get("browserSession") === run.hub;
		if (page === "view") return params.get("path") === run.project;
		if (page === "app_build_codingagent" && run.hub) return params.get("browserSession") === run.hub;
		if (page === "app_build_codingagent" && run.project) return $("#chat-project-path")?.textContent === run.project;
		if (page === "app_build_codestudio") return $("#studio-path")?.textContent === (run.file || run.project + "index.html");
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
				const attempt = crypto.getRandomValues(new Uint32Array(4)).join("-");
				state.runs[id] = { attempt, step: 0 };
				if (id === "worlds") state.runs[id].file = "/two-worlds-" + attempt.split("-")[0] + ".txt";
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
		const destination = locationFor(item, runOf(state));
		if (launchMaker) location.replace(destination);
		else location.href = destination;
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
		if (data.attempt !== undefined && data.attempt !== run.attempt) return;
		if (event === "library-result") {
			const tool = item.event === "manual-search" ? "search_manual" : item.event === "notebook-search" ? "search_notebook" : null;
			if (!tool || data.tool !== tool || page !== item.page || (run.project && data.project !== run.project)) return;
			const file = tool === "search_manual" ? viewChapter : run.file;
			let matches;
			try { matches = JSON.parse(data.result).matches; } catch { /* Tool errors can be plain text. */ }
			if (!Array.isArray(matches) || !matches.some(match => match.path === file)) {
				return hint("Check that the source file is enabled in Library Editor, then try the search again.");
			}
			return advance({ file });
		}
		if (event === "created") {
			if (data.attempt !== run.attempt) return;
			const id = state.active, steps = quests[id].steps;
			const checkpoint = steps.findIndex(step => step.event === "created");
			if (checkpoint < run.step) return;
			const required = steps[checkpoint].purpose;
			if (required && data.purpose !== required) {
				if (id === "maker") return hint("Choose the Landing page starter to continue Hello, Maker Night.");
				return hint(textFor(steps[checkpoint], run));
			}
			let sample;
			if (steps[checkpoint].reuse) {
				sample = await savedSample(await window.vfsReady, data.project, required);
				if (!sample) return hint("This app does not have the sample needed for this quest. " + textFor(steps[checkpoint], run));
			}
			return journal.change(latest => {
				const active = runOf(latest);
				if (latest.active !== id || active?.attempt !== data.attempt || active.step > checkpoint) return false;
				// The saved app also covers setup steps performed in a different order.
				if (id === "maker" && active.step < checkpoint && !data.phonePreview) return false;
				Object.assign(active, sample, { project: data.project });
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
		case "relay-tested":
			if (page !== item.page || data.attempt !== run.attempt || !data.endpoint) return;
			return advance({ relay: data.endpoint });
		case "decision":
			if (page !== "chat" || run.chat !== data.chat) return;
			break;
		case "notebook-saved":
			if (page !== "library_notebook" || data.chat !== run.chat) return;
			return advance({ file: data.file });
		case "studio-saved":
			if (page !== item.page || data.file !== run.file) return;
			if (state.active === "remember" && !/north entrance/i.test(data.value)) return;
			if (state.active === "worlds" && data.value.trim() !== "Hello from Studio") return hint("Save Hello from Studio on its own line.");
			break;
		case "saved": if (data.provider !== "api" || data.model !== run.model || data.host !== run.host) return hint("Run the test again with the current endpoint and model, then save those settings."); break;
		case "practice": return advance({ hub: data.hub });
		case "shared":
			if (data.hub !== run.hub || data.permission !== "interact" || !data.practice) return;
			return advance({ tab: data.tab });
		case "requested": case "approved":
			if (data.hub !== run.hub || data.tab !== run.tab || !data.agent || data.label !== "Mark complete: Check mobile navigation") return;
			break;
		case "headline":
			if (data.project !== run.project) return;
			if (data.provider !== "browser" || data.profile !== "builder") return hint("In Coding Agent, select builder and the workspace default browser model, then send the quest prompt again.");
			try {
				const source = await (await window.vfsReady).getasync(run.project + "index.html");
				const title = new DOMParser().parseFromString(source, "text/html").querySelector("h1")?.textContent.trim();
				if (runOf(journal.state)?.attempt !== run.attempt || currentStep(journal.state)?.event !== event) return;
				if (title !== run.headline) return hint("The headline still differs. Ask the Builder to edit the first h1 in index.html using the exact words in the quest prompt.");
			} catch { return; }
			break;
		case "reviewed":
			if (data.profile !== "planner" || !data.usedSkill) return hint("Choose planner, then ask it to find the accessibility-review skill and use it to review your project.");
			break;
		case "edited": case "undone": if (data.file !== run.project + "index.html" || (event === "edited" && !data.selected)) return; break;
		case "exported": if (data.project !== run.project) return; break;
		}
		return advance();
	};

	// Only live PTY lines are reported here. Restoring scrollback does not count as a read.
	journal.terminalLine = (line, relay) => {
		const state = journal.state, item = currentStep(state);
		if (page !== linuxPage || !line) return;
		if (item?.event === "shell-read" && line === "Hello from Studio") return advance();
		if (state.active === "control" && relay && relay === runOf(state).relay && item?.output?.test(line)) return advance();
	};

	async function checkSharedFile(run) {
		try {
			const vfs = await window.vfsReady;
			const contents = await vfs.getasync(run.file);
			if (typeof contents !== "string" || contents.trim() !== "Hello from Debian") throw new Error();
			if (runOf(journal.state)?.attempt === run.attempt && currentStep(journal.state)?.event === "shell-file") await advance();
		} catch { hint("Run the command in Bash, wait for the prompt to return, then check the file again."); }
	}

	function hint(message) {
		const status = $("#quest-guide-status");
		if (status && status.textContent !== message) status.textContent = message;
	}

	async function searchManualLocally(trigger, run) {
		trigger.disabled = true;
		hint("Searching the Builder Manual…");
		try {
			const [vfs] = await Promise.all([window.vfsReady,
				typeof searchLibraryDocuments === "undefined" && loadBuilderScript("library-search.js")]);
			const result = await searchLibraryDocuments(vfs, "Manual", { query: manualQuery });
			if (trigger.isConnected) {
				await journal.signal("library-result", { attempt: run.attempt, tool: "search_manual", result: JSON.stringify(result) });
			}
		} catch (error) {
			if (trigger.isConnected) hint(error.message || "Could not search the Manual. Try again.");
		} finally {
			trigger.disabled = false;
		}
	}

	function checkPage() {
		const state = journal.state, item = currentStep(state), run = runOf(state);
		if (!item || document.visibilityState === "hidden" || !isHere(item, run)) return;
		let done = false;
		switch (item.event) {
		case "empty-chat": case "empty-agent": {
			const selected = $("button[data-project-path][aria-current=true]")?.dataset.projectPath;
			if (selected && $("#chat-input:enabled") && !$(".chat-user")) {
				void advance(item.event === "empty-chat" ? { chat: selected } : { project: selected });
			}
			return;
		}
		case "open-source": done = true; break; // isHere verified the open editor path.
		case "landing": {
			const name = $("#template-name");
			if ($("#template-purpose")?.value === "landing" && name.value.trim() && name.value !== name.defaultValue)
				void advance({ appName: name.value.trim() });
			return;
		}
		case "connected": done = !!$("#refresh-models[data-connected]:not([hidden]):enabled"); break;
		case "phone": done = $("#template-phone")?.getAttribute("aria-pressed") === "true"; break;
		case "manual-view": done = page === "view"; break;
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
	// The gate stays closed until every crystal is collected, so only floor tiles
	// are traversable when looking for the first crystal.
	function hasReachableCrystal(level) {
		const map = level.join("\n"), stride = level[0].length + 1;
		const pending = [map.indexOf("S")], seen = new Set(pending);
		while (pending.length) {
			const pos = pending.pop();
			for (const next of [pos - 1, pos + 1, pos - stride, pos + stride]) {
				if (map[next] === "*") return true;
				if (map[next] === "." && !seen.has(next)) { seen.add(next); pending.push(next); }
			}
		}
		return false;
	}

	// Dashboard templates embed the seven daily values in js/app.js. Read the
	// numeric array as data so a changed chart cannot teach the wrong answer.
	function hasQuestChart(source) {
		const match = /\bconst current\s*=\s*(?:coverage\s*\?[^;]+?:\s*)?(\[[\d.,\s-]+\])/.exec(source);
		if (!match) return false;
		const values = JSON.parse(match[1]);
		return values.length === 7 && values.slice(0, 6).every(value => value < values[6]);
	}

	async function savedSample(vfs, project, purpose) {
		try {
			// Inspect the saved page without running its scripts or fetching its resources.
			const template = document.createElement("template");
			template.innerHTML = await vfs.getasync(project + "index.html");
			const doc = template.content;
			if (purpose === "game") {
				if (!doc.querySelector("#game-board") || !doc.querySelector("#game-crystals") || !doc.querySelector('script[src="js/game.js"]') ||
					!doc.querySelector('script[src="js/game-data.js"]')) return;
				await vfs.fileSystem.stat(project + "js/game.js");
				const script = await vfs.getasync(project + "js/game-data.js");
				const match = /^\s*const\s+gameData\s*=\s*([\s\S]*?})\s*;?\s*$/.exec(script);
				if (match && hasReachableCrystal(templateEngine.gameData(JSON.parse(match[1])).level)) return {};
			}
			if (purpose === "dashboard") {
				if (!doc.querySelector('#sample-chart[aria-label="Sample weekly activity: this week and last week"]') ||
					!doc.querySelector("#table-filter") || doc.querySelector("#data-workspace")) return;
				const chartScript = doc.querySelector('script[src*="plotly"], script[src*="uPlot"], script[src*="uplot"]');
				if (!chartScript || !doc.querySelector('script[src="js/app.js"]')) return;
				await vfs.fileSystem.stat(project + chartScript.getAttribute("src"));
				if (!hasQuestChart(await vfs.getasync(project + "js/app.js"))) return;
				const table = doc.querySelector("#table-section table");
				const visitors = Array.from(table?.tHead?.rows[0]?.cells || [], cell => cell.textContent.trim()).indexOf("Visitors");
				if (Array.from(table?.tBodies[0]?.rows || []).some(row =>
					row.cells[0]?.textContent.trim() === "Community" && row.cells[visitors]?.textContent.trim() === "2,410")) return {};
			}
			if (purpose === "kanban" && doc.querySelector("#kanban-app") && doc.querySelector('script[src="js/kanban.js"]')) {
				await vfs.fileSystem.stat(project + "js/kanban.js");
				const { version, columns } = JSON.parse(await vfs.getasync(project + "kanban.json"));
				if (version !== 1 || !Array.isArray(columns) || !["Backlog", "Done"].every(name =>
					columns.some(column => column.id === name.toLowerCase() && column.name === name))) return;
				const existingCardIds = columns.flatMap(column => column.cards.filter(card => card.title === "Test the RSVP link").map(card => card.id));
				return { existingCardIds };
			}
		} catch { /* Missing or edited sample files can make a saved app unsuitable. */ }
	}

	async function offerTemplateApps(actions, item, run) {
		try {
			const vfs = await window.vfsReady, catalog = new ProjectCatalog(vfs);
			const paths = await catalog.listPaths();
			const matches = await Promise.all(paths.map(path => savedSample(vfs, path, item.purpose)));
			if (!actions.isConnected) return;
			const picker = element("select");
			picker.setAttribute("aria-label", "Saved app for this quest");
			paths.forEach((path, index) => { if (matches[index]) picker.add(new Option(path, path)); });
			if (!picker.length) {
				actions.append(element("p", "No matching saved app yet. Use Create App to make one."));
				return;
			}
			actions.append(picker, button("Open saved app", async () => {
				const project = picker.value;
				const sample = await savedSample(vfs, project, item.purpose);
				if (!actions.isConnected) return;
				if (!sample) return hint("This app has changed. Choose another saved app or create a fresh one.");
				const state = await atStep((latest, active, current) => {
					if (active.attempt !== run.attempt || current !== item) return false;
					Object.assign(active, sample, { project });
					move(latest, active);
					return true;
				});
				const selected = state && runOf(state);
				if (selected?.attempt === run.attempt && selected.project === project && currentStep(state)?.page === "view") goToStep(state);
			}));
			reposition();
		} catch (error) { journal.problem(error); }
	}
	async function offerSavedApp(actions, run) {
		// The project can be committed before the quest update, for example if the tab closes while saving.
		if (!run.appName) return;
		try {
			const vfs = await window.vfsReady;
			const apps = await new ProjectCatalog(vfs).list();
			if (!actions.isConnected) return;
			const matches = apps.filter(({ manifest }) => manifest?.name === run.appName && manifest.purpose === "landing");
			if (!matches.length) return;
			const picker = element("select");
			picker.setAttribute("aria-label", "Saved landing page");
			for (const { path } of matches) picker.add(new Option(path, path));
			actions.append(picker, button("Continue with saved landing page", async () => {
				const project = picker.value;
				try {
					if ((await vfs.fileSystem.stat(project + "index.html")).isDirectory) throw new Error();
				} catch { return hint("This landing page is no longer available. Choose Create App to save a new one."); }
				if (!actions.isConnected) return;
				await atStep((latest, active, item) => {
					if (latest.active !== "maker" || active.attempt !== run.attempt || item.event !== "created") return false;
					active.project = project;
					move(latest, active);
					return true;
				});
			}));
			reposition();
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
		$("#quest-tally").textContent = tally + " / " + totalQuests + " cleared";
		$("#quest-meter").max = totalQuests;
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
		if (journal.state.active === "maker" && page === "template" && $("#template-purpose")?.value !== "landing") return $(starterPicker);
		return $(item.target);
	}
	function reposition() {
		if (!guide || board || guide.hidden) return;
		const target = page === "index" ? $(".hero-actions") : marker;
		const rect = target?.getBoundingClientRect();
		if (page === "chat" || page === "app_build_codingagent") {
			const transcript = $(".chat-transcript")?.getBoundingClientRect();
			if (transcript) {
				guide.style.setProperty("--guide-left", (transcript.left + 8) + "px");
				guide.style.setProperty("--guide-top", (transcript.top + 6) + "px");
			}
		}
		guide.removeAttribute("data-position");
		if (journal.state.collapsed) return;
		const sidebar = $("#chat-projects");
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
				if (item.command) body.append(element("code", item.command(run), "qg-command"));
				if (run.project) body.append(element("div", run.project, "qg-project"));
				const actions = element("div", null, "qg-actions"); body.append(actions);
				if (!here) {
					const returnToTab = state.active === "operator" && ["shared", "approved"].includes(item.event);
					if (returnToTab) {
						actions.append(element("p", item.event === "shared" ? "Switch to the practice tab you opened." : "Switch to the Browser Connector tab that opened the checklist."));

					} else {
						const label = state.active === "manual" && item.event === "open-source"
							? "Open the View chapter ↗" : "Open " + pages[item.page] + " ↗";
						const open = link(label, locationFor(item, run));
						if (state.active === "worlds" && page === "app_build_codestudio" && item.page === "app_build_unkernel-linux-bash") {
							actions.append(element("p", "Switch back to your terminal tab, or open it here if you closed it."));
						}
						if ((state.active === "operator" && item.page === "app_build_codingagent") || (page === "app_build_unkernel-linux-bash" && item.page === "app_build_codestudio")) { open.target = "_blank"; open.rel = "noopener"; }
						actions.append(open);
					}
				} else if (item.event === "shell-file") {
					actions.append(button("Check shared file", () => checkSharedFile(run)));
				} else if (item.event === "card-reopened") {
					actions.append(link("Reopen board", locationFor(item, run)));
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
						else $("#quest-guide-status").textContent = item.retry || "Take another look at the " + (item.event === "chart-answer" ? "last point on the This week line." : "Community row.");
					}));
				} else {
					if (item.prompt) actions.append(button("Use quest prompt", () => {
						const prompt = $(item.target);
						if (!prompt || prompt.disabled) { hint("Wait for the chat or editor to be ready, then use the quest prompt."); return; }
						if (prompt.value.trim()) { $("#quest-guide-status").textContent = "Clear your draft first, or send your own request."; return; }
						prompt.value = item.prompt(run); prompt.dispatchEvent(new Event("input", { bubbles: true })); prompt.focus();
					}));
					if (item.event === "manual-search") {
						const search = button("Search Manual on this device", () => searchManualLocally(search, run));
						actions.append(search);
					}
					if (item.target) actions.append(button("Show control", () => {
						const target = findTarget(item, run);
						if (target?.getClientRects().length) target.scrollIntoView({ block: "center", inline: "nearest" });
						else $("#quest-guide-status").textContent = "Follow the instruction above to reveal this control.";
						reposition();
					}));
				}
				if (here && item.reuse) void offerTemplateApps(actions, item, run);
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
				body.append(element("small", Object.keys(state.cleared).length + " / " + totalQuests + " quests cleared"));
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
		const design = page === "template" && event.target.closest('input[name="design"]');
		if (design && currentStep(journal.state)?.event === "design") void advance({ design: design.value });
	});
	document.addEventListener("change", event => {
		const state = journal.state;
		const item = currentStep(state);
		if (page === "template" && state.active === "maker" && item?.page === "template" && item.event !== "landing") {
			const control = event.target, run = runOf(state);
			if (control.id === "template-name") {
				const value = control.value.trim();
				if (value && value !== run.appName) void atStep((latest, active) => { active.appName = value; return true; });
			} else if (control.name === "design") {
				if (item.event === "design") void advance({ design: control.value });
				else if (control.value !== run.design) void atStep((latest, active) => { active.design = control.value; return true; });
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
			attributes: true, attributeFilter: ["hidden", "aria-pressed", "aria-current", "data-projects-open", "data-connected", "disabled"] });
	}
	window.addEventListener("quest-journal-update", refresh);
	window.addEventListener("resize", syncPage);
	document.addEventListener("scroll", syncPage, { capture: true, passive: true });

	// Check the committed project file. A new View must read the same card to earn the medal.
	function kanbanFileObserver(run, reopening) {
		return async (method, path, file) => {
			if (path !== "kanban.json" || (method === "read" && !reopening)) return;
			const { columns } = JSON.parse(await file.text());
			if (!Array.isArray(columns)) return;
			await atStep((state, active, item) => {
				if (state.active !== "card" || active.attempt !== run.attempt || active.project !== run.project) return false;
				for (const column of columns) {
					const card = column.cards.find(c => !c.archived && c.checklist.length >= 2 &&
						(active.cardId ? c.id === active.cardId : c.title === "Test the RSVP link" && !active.existingCardIds?.includes(c.id)));
					if (!card) continue;
					if (item.event === "card-created") {
						if (method !== "write" || column.id !== "backlog") continue;
						active.cardId = card.id;
					} else {
						const expectedMethod = { "card-done": "write", "card-reopened": "read" }[item.event];
						if (method !== expectedMethod || column.id !== "done" || !card.checklist.every(check => check.done)) continue;
					}
					move(state, active);
					return true;
				}
				return false;
			});
		};
	}

	journal.previewOptions = folder => {
		const state = journal.state, run = runOf(state);
		if (run?.project !== folder) return {};
		if (state.active === "card") {
			return { onProjectFile: kanbanFileObserver(run, currentStep(state)?.event === "card-reopened") };
		}
		// These observers run inside the sandboxed preview and report only milestone names.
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
	if (launchMaker) void start("maker");
})();
