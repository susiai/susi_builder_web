"use strict";

function mountChatWorkbench({ workspace, conversationStore, timeline = false, notebook = false, fixedProfile, projectsRoot, showProjectPreview,
	modelHref = "configuration_chat_models.html", toolsHref = "robot_profiles.html", demo = false, container = document.body }) {
	const sidebarTitle = timeline ? "Timeline" : "Projects";
	const modelPickerLabel = timeline ? "Model for this chat" : "Model for this project";
	const chooseItem = timeline ? "Choose a chat" : "Choose a project";
	const listError = timeline ? "Unable to load chats." : "Unable to load projects.";
	const example = timeline ? "Help me plan a weekend camping trip." : "Add a camping checklist that I can tick off and reset.";
	const initialProfile = fixedProfile ?? "builder";
	const fixedName = agentProfileDefaults.find(profile => profile.id === fixedProfile)?.name;
	if (document.getElementById("chat")) throw new Error("Chat is already mounted.");
	const footer = container.querySelector(":scope > footer");
	(footer || container).insertAdjacentHTML(footer ? "beforebegin" : "beforeend", chatMarkup(container !== document.body));
	const toolSettingsLink = document.getElementById("chat-tool-settings");
	toolSettingsLink.href = toolsHref;
	if (toolsHref !== "robot_profiles.html") toolSettingsLink.textContent = "Tools";
	const chatAttach = document.getElementById("chat-attach");
	const attachmentInfo = document.getElementById("chat-attachment-info");
	if (attachmentInfo) {
		chatAttach.after(attachmentInfo);
		attachmentInfo.hidden = false;
	}
	for (const link of document.querySelectorAll('#chat a[href="configuration_chat_models.html"]')) {
		link.href = modelHref;
		if (link.closest("#chat-model-warning") && modelHref !== "configuration_chat_models.html") link.textContent = "Choose a model in Configuration";
	}
	const chat = document.getElementById("chat");
	const dropHint = document.getElementById("chat-file-drop");
	let fileDragTarget;
	function clearFileDrag() {
		fileDragTarget = null;
		dropHint.hidden = true;
	}
	function overFiles(event) {
		if (!event.dataTransfer?.types.includes("Files")) return;
		event.preventDefault();
		event.dataTransfer.dropEffect = chatAttach.disabled ? "none" : "copy";
		fileDragTarget = event.target;
		dropHint.hidden = chatAttach.disabled;
	}
	chat.addEventListener("dragenter", overFiles);
	chat.addEventListener("dragover", overFiles);
	chat.addEventListener("dragleave", event => {
		// Moving between descendants enters the next target before leaving the previous one.
		if (event.target === fileDragTarget && !chat.contains(event.relatedTarget)) clearFileDrag();
	});
	chat.addEventListener("drop", event => {
		clearFileDrag();
		const transfer = event.dataTransfer;
		if (!transfer?.types.includes("Files")) return;
		event.preventDefault();
		if (!chatAttach.disabled) void addAttachments(Array.from(transfer.files));
	});
	chat.addEventListener("dragend", clearFileDrag);
	window.addEventListener("blur", clearFileDrag);
	if (demo) {
		document.getElementById("chat-status").textContent = "Create the app to configure a model and start chatting.";
		document.getElementById("chat-projects-empty").textContent = timeline ? "Your saved conversations will appear here." : projectsRoot
			? `Projects will be stored under ${projectsRoot}.` : "Projects will appear here.";
		if (projectsRoot) document.getElementById("chat-project-path").textContent = projectsRoot;
		document.getElementById("chat-agent").disabled = true;
		return;
	}
	const conversations = conversationStore || ConversationStore.forBrowser();
	const chatLog = document.getElementById("chat-log");
	const chatScroll = document.getElementById("chat-scroll");
	const chatLatest = document.getElementById("chat-latest");
	const chatEmpty = document.getElementById("chat-empty");
	const chatModel = document.getElementById("chat-model-name");
	const chatModelPicker = document.getElementById("chat-model-picker");
	const chatModelWarning = document.getElementById("chat-model-warning");
	const chatModelLoading = document.getElementById("chat-model-loading");
	const updateDownloadHelp = bindChatDownloadHelp(chatModelLoading.querySelector("[role=status]"));
	const chatForm = document.getElementById("chat-form");
	const chatInput = document.getElementById("chat-input");
	const useExample = document.getElementById("chat-use-example");
	const chatRecord = document.getElementById("chat-record");
	const chatStopRecording = document.getElementById("chat-stop-recording");
	const attachmentInput = document.getElementById("chat-attachment-input");
	const documentAccept = attachmentInput.accept;
	const attachmentList = document.getElementById("chat-attachments");
	const attachmentDestination = document.getElementById("chat-attachment-destination");
	const attachmentModelHelp = document.getElementById("chat-attachment-model-help");
	const attachmentTranscriptionHelp = document.getElementById("chat-attachment-transcription-help");
	const attachmentStatus = document.getElementById("chat-attachment-status");
	const imageModelNotice = document.getElementById("chat-image-model-notice");
	const attachmentProgress = document.getElementById("chat-attachment-progress");
	const cancelAttachment = document.getElementById("chat-attachment-cancel");
	const chatStatus = document.getElementById("chat-status");
	const chatStorage = document.getElementById("chat-storage");
	const chatSend = document.getElementById("chat-send");
	const panelSend = document.getElementById("chat-expert-panel");
	const sendLabel = chatSend.firstElementChild;
	const promptShortcut = document.getElementById("chat-prompt-shortcut");
	const chatStop = document.getElementById("chat-stop");
	const queuePanel = document.getElementById("chat-queue");
	const queueList = queuePanel.querySelector("ol");
	const queueCount = document.getElementById("chat-queue-count");
	const queueResume = document.getElementById("chat-queue-resume");
	const sensorSelect = document.getElementById("chat-sensor");
	let receiver, checkingSensor = false;
	if (workspace.openSensor) {
		for (const [source, label] of workspace.sensorSources) sensorSelect.add(new Option(label, source));
		sensorSelect.parentElement.hidden = false;
		sensorSelect.addEventListener("change", () => {
			const source = sensorSelect.value;
			disconnectSensor();
			if (!source) return;
			sensorSelect.value = source;
			const controller = new AbortController();
			const changed = () => {
				if (controller.signal.aborted) return;
				receiver.pending = true;
				void checkSensor();
			};
			receiver = { controller, key: historyKey(), input: workspace.openSensor(source, changed, controller.signal, historyKey()) };
			changed();
		});
	}

	function disconnectSensor() {
		receiver?.controller.abort();
		receiver = undefined;
		sensorSelect.value = "";
	}

	function canReceiveSensor(key) {
		return key === historyKey() && canSendPrompt() && !replyBusy() && !session.history.unsaved &&
			!session.pendingSave && !promptQueues.has(key) && !dictation.busy && !loadingAttachments &&
			!chatNewDialog.open && !retryDialog.open && !chatDeleteDialog?.open;
	}

	async function checkSensor() {
		const current = receiver;
		if (!current?.pending || checkingSensor || !canReceiveSensor(current.key)) return;
		checkingSensor = true;
		current.pending = false;
		try {
			const delivery = await current.input.next();
			if (!delivery || receiver !== current) return;
			if (!canReceiveSensor(current.key)) {
				current.pending = true;
				return;
			}
			if (!await refreshBeforeSend() || receiver !== current || !canReceiveSensor(current.key)) {
				current.pending = true;
				return;
			}
			const accepted = session.acceptTurn(delivery.entry, delivery.commit);
			updateControls();
			const turn = await accepted;
			if (!turn) return;
			// Start the reply before yielding control to another send. The exchange is already durable.
			const reply = pageActive && !workspace.wasReset && startReply(turn, appendTurn(turn));
			await Promise.all([delivery.acknowledge(), reply]);
			if (turn.state !== "complete" && receiver === current) disconnectSensor();
			current.pending = true;
		} catch (error) {
			if (receiver !== current) return;
			if (error.code === "ESENSORBUSY") {
				setTimeout(() => {
					if (receiver !== current) return;
					current.pending = true;
					void checkSensor();
				}, 500);
			} else if (error.code === "ESTALE") current.pending = true;
			else {
				disconnectSensor();
				setStatus("Sensor delivery stopped. " + (error.message || error), true);
			}
		} finally {
			checkingSensor = false;
			updateControls();
		}
	}
	const queuePreview = document.getElementById("chat-queue-preview");
	const chatNew = document.getElementById("chat-new");
	const chatNewDialog = document.getElementById("chat-new-dialog");
	const chatCopyStatus = document.getElementById("chat-copy-status");
	const chatExport = document.getElementById("chat-export");
	const notebookButton = document.getElementById("chat-create-notebook");
	let openingNotebook = false;
	const chatExportMarkdown = document.getElementById("chat-export-markdown");
	const searchToggle = document.getElementById("chat-search-toggle");
	const searchForm = document.getElementById("chat-search");
	const searchInput = document.getElementById("chat-search-input");
	const searchStatus = document.getElementById("chat-search-status");
	const searchPrevious = document.getElementById("chat-search-previous");
	const searchNext = document.getElementById("chat-search-next");
	const retryDialog = document.getElementById("chat-retry-dialog");
	const retryInput = document.getElementById("chat-retry-input");
	const retryError = document.getElementById("chat-retry-error");
	const copyDialog = document.getElementById("chat-copy-dialog");
	const copyInput = document.getElementById("chat-copy-reply-input");
	let retryTarget, searchMatch;
	function downloadConversation(text, type, filename) {
		const url = URL.createObjectURL(new Blob([text], { type }));
		const link = document.createElement("a");
		link.href = url;
		link.download = filename;
		link.click();
		setTimeout(() => URL.revokeObjectURL(url), 30000);
	}
	chatExport.addEventListener("click", () => downloadConversation(
		timeline ? workspace.exportJSON(session.turns, activeProject) : ConversationStore.export(activeProject, session.turns),
		"application/json", timeline ? activeProject + ".json" : "conversation.json"));
	chatExportMarkdown.addEventListener("click", () => downloadConversation(
		ConversationStore.exportMarkdown(timeline ? undefined : activeProject, session.turns), "text/markdown;charset=utf-8", "conversation.md"));
	notebookButton?.addEventListener("click", async () => {
		if (notebookButton.disabled) return;
		openingNotebook = true;
		updateControls();
		const snapshot = { turns: structuredClone(session.turns), config: currentConfig,
			project: activeProject, profile: agentChoice.value };
		try {
			const vfs = await window.vfsReady;
			const definition = await AgentDefinitions.load(vfs, "chat-summary");
			await notebookEntry.open(vfs, workspace.notebookContext(snapshot, definition), snapshot.config, timeline ? snapshot.project : undefined);
		} catch (error) {
			setStatus("Could not open Interaction Notebook. " + (error.message || error), true);
		} finally {
			openingNotebook = false;
			updateControls();
		}
	});

	const agentChoice = document.getElementById("chat-agent");
	let activeTask;
	let stopWatchingRuns;
	let chatPreferences = {};
	function connectRunControl() {
		stopWatchingRuns = workspace.watchRunStop?.(() => session.stop("Stopped from Workspace."));
	}

	const projectList = document.getElementById("chat-project-list");
	const projectEmpty = document.getElementById("chat-projects-empty");
	const projectStatus = document.getElementById("chat-project-status");
	const historySearch = document.getElementById("chat-history-search");
	const historyQuery = document.getElementById("chat-history-query");
	const historyClear = document.getElementById("chat-history-clear");
	const historyNoMatches = document.getElementById("chat-history-no-matches");
	const projectNew = document.getElementById("chat-project-new");
	const chatImport = document.getElementById("chat-import-json");
	const importFileInput = document.getElementById("chat-import-file");
	const projectToggle = document.getElementById("chat-project-toggle");
	const projectPath = document.getElementById("chat-project-path");
	const projectDialog = document.getElementById("chat-project-dialog");
	const projectForm = document.getElementById("chat-project-form");
	const projectName = document.getElementById("chat-project-name");
	const projectError = document.getElementById("chat-project-error");
	const projectCreate = document.getElementById("chat-project-create");
	const projectCancel = document.getElementById("chat-project-cancel");
	const chatDeleteDialog = document.getElementById("chat-delete-dialog");
	const importPrevious = document.getElementById("chat-import");
	const panelIsNarrow = () => chat.getBoundingClientRect().width <=
		42 * parseFloat(getComputedStyle(document.documentElement).fontSize);
	let narrow = panelIsNarrow();
	const projectRows = new Map();
	const promptQueues = new Map();
	const maxAttachmentFiles = 8;
	const maxAttachmentBytes = 96 * 1024;
	const maxAttachmentPayload = 120000;
	const hasImageAttachments = files => files?.some(file => file.imageUrl);
	const { supportsImages } = workspace;
	const fallbackAttachmentTypes = {
		txt: "text/plain", md: "text/markdown", csv: "text/csv", tsv: "text/tab-separated-values", log: "text/plain", jsonl: "text/plain"
	};
	let attachments = [];
	let loadingAttachments;
	const dictation = stt.createDictation({
		recordButton: chatRecord, stopButton: chatStopRecording, microphonePanel: document.getElementById("chat-microphone"),
		update: updateControls, report: setAttachmentStatus
	});
	let speechSettings;
	let speechRequest = 0;
	const replySpeech = createReplySpeech();
	let speechOutputRequest = 0;
	let activeProject;
	let projectPaths = [];
	let creatingProject = false;
	let projectRequest = 0;
	let configRequest = 0;
	let refreshModelAfterReply = false;
	let previousConversation = [];
	const renderer = new ChatRenderer({
		container: chatLog,
		status: chatCopyStatus,
		onLayoutChange: followLatest,
		async loadMarkdown() {
			if (typeof loadBuilderScript === "function") {
				await Promise.allSettled([
					typeof window.markdownit !== "function" && loadBuilderScript("vendor/markdown-it-15.0.3.min.js"),
					typeof hljs === "undefined" && loadBuilderScript("highlight.min.js")
				]);
			}
			return { markdownit: window.markdownit, highlighter: typeof hljs === "undefined" ? undefined : hljs };
		}
	});

	let currentConfig;
	let defaultModelConfig;
	let modelProject;
	let changingModel = false;
	let modelCatalog;
	let modelReady = false;
	let selectedModel;
	const hasModel = () => modelProject === activeProject && (modelReady || selectedModel?.canPrepareOnDemand);
	let settlingReply = false;
	let pageActive = true;
	const session = new ChatSession({
		store: conversations,
		runReply: workspace.runReply,
		finishReply: workspace.finishReply,
		async prepareHistory(turns) {
			if (turns.some(turn => turn.messages.some(message => message.role === "assistant" && message.content))) {
				await renderer.prepare();
			}
		},
		canPersist: () => !workspace.wasReset && !workspace.recovering(),
		canReload: () => !settlingReply && !chatNewDialog.open,
		onHistoryChange: updateHistory
	});
	connectRunControl();
	const replyBusy = () => session.running || settlingReply;
	let following = true;
	let selectionRequest = 0;

	function updateSearch(direction = 0, jump = false) {
		if (searchForm.hidden) return;
		const query = searchInput.value.trim().toLowerCase();
		const matches = [];
		if (query) session.turns.forEach((turn, index) => {
			const contains = text => text?.toLowerCase().includes(query);
			if (contains(turn.prompt) || contains(turn.draft) ||
				turn.messages.some(message => message.role === "assistant" && contains(message.content)) ||
				turn.attachments?.some(file => contains(file.name)) ||
				turn.fileReview?.files.some(file => contains(file.path))) {
				matches.push(chatLog.children[index]);
			}
		});
		searchMatch?.removeAttribute("data-search-current");
		let index = matches.indexOf(searchMatch);
		if (matches.length) {
			index = index < 0 ? (direction < 0 ? matches.length - 1 : 0) :
				(index + direction + matches.length) % matches.length;
		}
		searchMatch = matches[index];
		searchMatch?.setAttribute("data-search-current", "");
		searchPrevious.disabled = searchNext.disabled = matches.length < 2;
		const status = !query ? "" : matches.length ? `${index + 1} of ${matches.length} matching turns` : "No matches";
		if (searchStatus.textContent !== status) searchStatus.textContent = status;
		if (jump && searchMatch) {
			following = false;
			searchMatch.scrollIntoView({ block: "nearest" });
		}
	}

	function closeSearch(restoreFocus) {
		searchForm.hidden = true;
		searchToggle.setAttribute("aria-expanded", "false");
		searchInput.value = "";
		searchMatch?.removeAttribute("data-search-current");
		searchMatch = undefined;
		if (restoreFocus) searchToggle.focus();
	}
	searchToggle.addEventListener("click", () => {
		if (!searchForm.hidden) { closeSearch(true); return; }
		searchForm.hidden = false;
		searchToggle.setAttribute("aria-expanded", "true");
		updateSearch();
		searchInput.focus();
	});
	searchInput.addEventListener("input", () => { searchMatch?.removeAttribute("data-search-current"); searchMatch = undefined; updateSearch(0, true); });
	searchForm.addEventListener("submit", event => { event.preventDefault(); updateSearch(1, true); });
	searchForm.addEventListener("keydown", event => {
		if (event.key === "Escape") { event.preventDefault(); closeSearch(true); }
		if (event.target === searchInput && event.key === "Enter" && event.shiftKey) {
			event.preventDefault();
			updateSearch(-1, true);
		}
	});
	searchPrevious.addEventListener("click", () => updateSearch(-1, true));
	searchNext.addEventListener("click", () => updateSearch(1, true));
	document.getElementById("chat-search-close").addEventListener("click", () => closeSearch(true));

	function followLatest() {
		if (following) chatScroll.scrollTop = chatScroll.scrollHeight;
		chatLatest.hidden = following || !session.turns.length;
	}

	function jumpToLatest() {
		following = true;
		followLatest();
	}

	chatScroll.addEventListener("scroll", () => {
		following = chatScroll.scrollHeight - chatScroll.scrollTop - chatScroll.clientHeight < 40;
		chatLatest.hidden = following || !session.turns.length;
	}, { passive: true });
	chatLatest.addEventListener("click", () => {
		jumpToLatest();
		chatScroll.focus({ preventScroll: true });
	});
	new ResizeObserver(followLatest).observe(chatScroll);

	function sizeViewport() {
		const viewport = window.visualViewport;
		if (viewport?.scale === 1) {
			document.body.style.setProperty("--chat-viewport-height", `${viewport.height}px`);
		} else {
			document.body.style.removeProperty("--chat-viewport-height");
		}
	}
	window.visualViewport?.addEventListener("resize", sizeViewport);
	sizeViewport();
	const chatHeader = document.querySelector(".chat-header");
	const chatProjects = document.getElementById("chat-projects");
	new ResizeObserver(() => {
		chatProjects.style.setProperty("--chat-header-height", chatHeader.getBoundingClientRect().height + "px");
	}).observe(chatHeader);

	function setStatus(message, isError = false) {
		chatStatus.textContent = message;
		chatStatus.toggleAttribute("data-error", isError);
	}

	function updateControls() {
		const { turns, history } = session;
		const composerBusy = Boolean(loadingAttachments) || dictation.busy || history.loading;
		const replying = replyBusy();
		const queued = Boolean(promptQueues.get(historyKey())?.length);
		sensorSelect.disabled = !activeProject || history.loading || workspace.wasReset;
		if (receiver?.pending && !checkingSensor) queueMicrotask(checkSensor);
		chatExport.disabled = chatExportMarkdown.disabled = searchToggle.disabled = !turns.length;
		if (notebookButton) notebookButton.disabled = openingNotebook || !turns.length || !canSendPrompt() || replying || composerBusy || queued;
		if (!turns.length && !searchForm.hidden) closeSearch(false);
		updateSearch();
		agentChoice.disabled = Boolean(fixedProfile) || !workspace.ready || replying;
		chatModelPicker.disabled = !activeProject || modelProject !== activeProject || composerBusy || replying ||
			changingModel || workspace.wasReset || workspace.recovering() || chatModelPicker.options.length < 2;
		chatEmpty.hidden = turns.length > 0;
		chatInput.disabled = history.loading || creatingProject || changingModel || !hasModel() || !activeProject;
		useExample.disabled = chatInput.disabled || Boolean(chatInput.value) || composerBusy || replying;
		attachmentDestination.hidden = !attachments.length || !currentConfig;
		if (attachmentTranscriptionHelp) attachmentTranscriptionHelp.hidden = speechSettings?.provider !== "api";
		const needsImageModel = hasImageAttachments(attachments) && !supportsImages(currentConfig);
		imageModelNotice.hidden = !needsImageModel;
		chatSend.disabled = !canSendPrompt() || composerBusy || needsImageModel ||
			(!chatInput.value.trim() && !attachments.length);
		panelSend.hidden = !llmClient.hasExpertPanel(currentConfig);
		panelSend.disabled = panelSend.hidden || chatSend.disabled;
		chatAttach.disabled = !canSendPrompt() || composerBusy;
		if (chatAttach.disabled) clearFileDrag();
		dictation.render(speechSettings, chatAttach.disabled);
		const label = replying || queued ? "Queue" : "Send";
		if (sendLabel.textContent !== label) {
			sendLabel.textContent = label;
			promptShortcut.textContent = `Enter to ${label.toLowerCase()} · Shift + Enter for a new line`;
		}
		queueResume.hidden = !queued || replying;
		queueResume.disabled = !canSendPrompt();
		chatStop.hidden = !replying;
		chatStop.disabled = !session.canStop;
		chatNew.disabled = replying || composerBusy || !activeProject || (!turns.length && !history.readError && !queued);
		for (const button of attachmentList.querySelectorAll("button")) button.disabled = composerBusy;
		for (const button of chatLog.querySelectorAll(".chat-attachment-follow-up")) button.disabled = chatAttach.disabled;
		for (const button of chatLog.querySelectorAll(".chat-retry")) {
			button.disabled = replying || composerBusy || history.conflict || !hasModel() || !activeProject;
		}
		projectNew.disabled = history.loading || !workspace.ready || workspace.wasReset || replying || dictation.busy || creatingProject;
		if (chatImport) chatImport.disabled = projectNew.disabled || workspace.recovering();
		for (const [path, button] of projectRows) {
			button.disabled = history.loading || replying || dictation.busy || creatingProject;
			const trash = button.parentElement.querySelector("[data-delete-chat]");
			if (trash) trash.disabled = button.disabled || workspace.wasReset;
			if (path === activeProject) button.setAttribute("aria-current", "true");
			else button.removeAttribute("aria-current");
		}
		importPrevious.hidden = history.loading || history.readError || history.conflict ||
			!activeProject || Boolean(turns.length) || !previousConversation.length;
		document.getElementById("chat-empty-title").textContent = activeProject ? "Start a conversation" : chooseItem;
		document.getElementById("chat-empty-description").textContent = timeline ? "Ask a question or attach a file."
			: activeProject ? "Chat can edit files in this project." : "A project holds the files for one app. Select a project or create one to start.";
	}

	function resizeComposer() {
		chatInput.style.height = "auto";
		chatInput.style.height = `${chatInput.scrollHeight}px`;
		updateControls();
	}
	chatInput.addEventListener("input", resizeComposer);
	useExample.addEventListener("click", () => {
		chatInput.value = example;
		useExample.closest("[popover]").hidePopover();
		resizeComposer();
		chatInput.focus();
	});
	chatInput.addEventListener("keydown", (event) => {
		if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
			event.preventDefault();
			if (!chatSend.disabled) chatForm.requestSubmit();
		}
	});

	function historyKey() {
		return timeline ? activeProject : ConversationStore.key(currentConfig, activeProject);
	}

	function canSendPrompt() {
		const { history } = session;
		return pageActive && !creatingProject && !changingModel && !workspace.wasReset && !workspace.recovering() && hasModel() && Boolean(activeProject) &&
			!history.loading && !history.readError && !history.conflict;
	}

	let previewButton, previewTimer, previewPinned;
	let drag;

	function hideQueuePreview() {
		clearTimeout(previewTimer);
		previewButton?.setAttribute("aria-expanded", "false");
		previewButton = undefined;
		previewPinned = false;
		queuePreview.hidden = true;
		queuePreview.textContent = "";
	}

	function showQueuePreview(button, prompt, pinned) {
		hideQueuePreview();
		previewButton = button;
		previewPinned = pinned;
		button.setAttribute("aria-expanded", "true");
		queuePreview.textContent = prompt;
		queuePreview.hidden = false;
		queuePreview.scrollTop = 0;
	}

	queuePanel.addEventListener("keydown", event => {
		if (event.key !== "Escape" || queuePreview.hidden) return;
		const button = previewButton;
		hideQueuePreview();
		button?.focus();
	});
	queuePanel.addEventListener("focusout", event => {
		if (previewPinned && !queuePanel.contains(event.relatedTarget)) hideQueuePreview();
	});

	function renderPromptQueue(focusIndex, focusSelector) {
		const queue = promptQueues.get(historyKey()) || [];
		const active = document.activeElement;
		if (focusIndex === undefined && queueList.contains(active)) {
			focusIndex = Number(active.closest("li").dataset.position);
			focusSelector = "." + active.className;
		}
		hideQueuePreview();
		drag = undefined;
		queuePanel.hidden = !queue.length;
		queueCount.textContent = String(queue.length);
		queueList.replaceChildren(...queue.map((entry, index) => {
			const row = document.createElement("li");
			row.dataset.position = String(index);
			const handle = document.createElement("button");
			handle.type = "button";
			handle.className = "chat-queue-handle";
			handle.title = "Drag to reorder or use the arrow keys";
			handle.setAttribute("aria-label", `Reorder prompt ${index + 1}. Use Up, Down, Home or End.`);
			const text = document.createElement("button");
			text.type = "button";
			text.className = "chat-queue-text";
			text.textContent = entry.attachments?.length
				? `${entry.prompt} · ${entry.attachments.length} attachment${entry.attachments.length === 1 ? "" : "s"}`
				: entry.prompt;
			text.setAttribute("aria-controls", queuePreview.id);
			text.setAttribute("aria-expanded", "false");
			text.addEventListener("pointerenter", event => {
				if (event.pointerType === "touch" || previewPinned || drag) return;
				previewTimer = setTimeout(() => showQueuePreview(text, entry.prompt, false), 3000);
			});
			text.addEventListener("pointerleave", () => {
				if (!previewPinned) hideQueuePreview();
			});
			text.addEventListener("click", () => {
				if (previewPinned && previewButton === text) { hideQueuePreview(); return; }
				showQueuePreview(text, entry.prompt, true);
				queuePreview.focus({ preventScroll: true });
			});

			const remove = document.createElement("button");
			remove.type = "button";
			remove.className = "chat-queue-remove";
			remove.title = "Remove queued prompt";
			remove.setAttribute("aria-label", `Remove queued prompt ${index + 1}`);
			const icon = document.createElement("img");
			icon.src = "icons/action-edit-delete.svg";
			icon.alt = "";
			remove.append(icon);
			remove.addEventListener("click", () => {
				queue.splice(index, 1);
				if (!queue.length) promptQueues.delete(historyKey());
				renderPromptQueue(index, ".chat-queue-remove");
			});

			function move(destination) {
				if (destination === index || destination < 0 || destination >= queue.length) return;
				queue.splice(index, 1);
				queue.splice(destination, 0, entry);
				renderPromptQueue(destination, ".chat-queue-handle");
			}
			handle.addEventListener("keydown", event => {
				const destination = { ArrowUp: index - 1, ArrowDown: index + 1, Home: 0, End: queue.length - 1 }[event.key];
				if (typeof destination !== "number") return;
				event.preventDefault();
				move(destination);
			});
			handle.addEventListener("pointerdown", event => {
				if (event.button !== 0 || drag || queue.length < 2) return;
				hideQueuePreview();
				drag = { pointer: event.pointerId, destination: index, target: row };
				handle.setPointerCapture(event.pointerId);
				row.dataset.dragging = "";
			});
			handle.addEventListener("pointermove", event => {
				if (drag?.pointer !== event.pointerId) return;
				delete drag.target.dataset.drop;
				const target = document.elementFromPoint(event.clientX, event.clientY)?.closest("li[data-position]");
				if (!target || target.parentElement !== queueList) { drag.destination = index; return; }
				const bounds = target.getBoundingClientRect();
				const after = event.clientY > bounds.top + bounds.height / 2;
				const insertion = Number(target.dataset.position) + Number(after);
				drag.destination = insertion - Number(insertion > index);
				drag.target = target;
				if (drag.destination !== index) target.dataset.drop = after ? "after" : "before";
			});
			for (const type of ["pointerup", "lostpointercapture"]) handle.addEventListener(type, event => {
				if (drag?.pointer !== event.pointerId) return;
				const { destination, target } = drag;
				drag = undefined;
				delete row.dataset.dragging;
				delete target.dataset.drop;
				if (type === "pointerup") move(destination);
			});
			row.append(handle, text, remove);
			return row;
		}));
		updateFollowUpImages();
		updateControls();
		if (focusSelector) {
			const row = queueList.children[Math.min(focusIndex, queue.length - 1)];
			(row?.querySelector(focusSelector) || chatInput).focus();
		}
	}

	function setAttachmentStatus(message, isError = false) {
		attachmentStatus.textContent = message;
		attachmentStatus.hidden = !message;
		attachmentStatus.toggleAttribute("data-error", isError);
	}

	function transcribeAudio(speech, audio, signal, name) {
		return workspace.transcribe(speech, audio, signal, {
			container: attachmentProgress,
			report: label => setAttachmentStatus(name ? `${name} · ${label}` : label)
		});
	}

	chatRecord.addEventListener("click", async () => {
		if (chatRecord.disabled) return;
		replySpeech.stop();
		const key = historyKey();
		const speech = speechSettings;
		try {
			const transcript = await dictation.run((audio, signal) => transcribeAudio(speech, audio, signal), speech);
			if (key !== historyKey()) return;

			const prompt = chatInput.value;
			const gap = !prompt || /\n[ \t]*\n$/.test(prompt) ? "" : prompt.endsWith("\n") ? "\n" : "\n\n";
			chatInput.setRangeText(gap + transcript, prompt.length, prompt.length, "end");
			resizeComposer();
			chatInput.scrollTop = chatInput.scrollHeight;
			if (document.activeElement === document.body && matchMedia("(pointer: fine)").matches) {
				chatInput.focus({ preventScroll: true });
			}
			setAttachmentStatus("Transcript added to the prompt.");
		} catch (error) {
			if (key !== historyKey()) return;
			const canceled = error?.name === "AbortError";
			setAttachmentStatus(canceled ? "Dictation canceled." : error?.message || "Could not record or transcribe audio.", !canceled);
		}
	});

	function attachmentChip(attachment) {
		const item = document.createElement("li");
		item.title = attachment.name;
		const preview = document.createElement("span");
		preview.className = "chat-attachment-preview";
		const image = document.createElement("img");
		image.alt = "";
		if (attachment.imageUrl) {
			image.className = "chat-attachment-thumbnail";
			image.src = attachment.imageUrl;
		} else {
			const format = documentAttachments.findFormat(attachment.mimeType);
			const fallback = attachment.mimeType.startsWith("audio/") ? "mime-audio-x-generic" : "mime-text-x-generic";
			image.src = `icons/${format?.icon || fallback}.svg`;
		}
		preview.append(image);
		const name = document.createElement("span");
		name.className = "chat-attachment-name";
		name.textContent = attachment.name;
		item.append(preview, name);
		return item;
	}

	function followUpIds(files = []) {
		return files.filter(file => file.imageUrl && file.followUpId).map(file => file.followUpId);
	}

	function updateFollowUpImages(committed) {
		const queue = promptQueues.get(historyKey()) || [];
		const staged = new Set([...followUpIds(attachments), ...queue.flatMap(entry => followUpIds(entry.attachments))]);
		for (const list of chatLog.querySelectorAll(".chat-user .chat-attachments")) {
			for (const item of list.querySelectorAll("[data-follow-up-image]")) {
				const id = item.dataset.followUpImage;
				if (committed?.has(id)) item.remove();
				else item.hidden = staged.has(id);
			}
			list.hidden = !Array.from(list.children).some(item => !item.hidden);
		}
	}

	function sentAttachmentChip(attachment) {
		const item = attachmentChip(attachment);
		if (!attachment.imageUrl) return item;
		if (attachment.followUpId) item.dataset.followUpImage = attachment.followUpId;
		const button = document.createElement("button");
		button.type = "button";
		button.className = "chat-attachment-follow-up";
		button.title = "Use image in a follow-up";
		button.setAttribute("aria-label", `Use ${attachment.name} in a follow-up`);
		const icon = document.createElement("img");
		icon.src = "icons/action-insert-image.svg";
		icon.alt = "";
		button.append(icon);
		button.addEventListener("click", () => {
			if (chatAttach.disabled || item.hidden) return;
			if (attachments.length >= maxAttachmentFiles) {
				setAttachmentStatus(`You can attach up to ${maxAttachmentFiles} files per message.`, true);
				return;
			}
			if (!attachment.followUpId) {
				// Older messages need an identifier that survives project switches and concurrent history reads.
				attachment.followUpId = Array.from(crypto.getRandomValues(new Uint8Array(16)),
					byte => byte.toString(16).padStart(2, "0")).join("");
				session.persist();
			}
			item.dataset.followUpImage = attachment.followUpId;
			attachments = [...attachments, attachment];
			renderPendingAttachments();
			setAttachmentStatus("Image added to your follow-up draft.");
			updateControls();
			chatInput.focus();
		});
		item.append(button);
		return item;
	}

	function renderPendingAttachments() {
		const items = attachments.map((attachment, index) => {
			const item = attachmentChip(attachment);
			const remove = document.createElement("button");
			remove.type = "button";
			remove.title = "Remove attachment";
			remove.setAttribute("aria-label", `Remove ${attachment.name}`);
			const icon = document.createElement("img");
			icon.src = "icons/action-edit-delete.svg";
			icon.alt = "";
			remove.append(icon);
			remove.addEventListener("click", () => {
				attachments = attachments.filter((_, offset) => offset !== index);
				setAttachmentStatus("");
				renderPendingAttachments();
				updateControls();
				(attachmentList.querySelectorAll("button")[index] || chatAttach).focus();
			});
			item.append(remove);
			return item;
		});
		attachmentList.replaceChildren(...items);
		attachmentList.hidden = !items.length;
		updateFollowUpImages();
	}

	function rememberDraft() {
		const key = session.history.key;
		if (key) session.setDraft(key, { prompt: chatInput.value, attachments });
	}

	function restoreDraft() {
		const draft = session.getDraft(historyKey());
		chatInput.value = draft?.prompt || "";
		attachments = draft?.attachments || [];
		setAttachmentStatus("");
		renderPendingAttachments();
		renderPromptQueue();
		resizeComposer();
	}

	chatAttach.addEventListener("click", () => attachmentInput.click());
	cancelAttachment.addEventListener("click", () => {
		if (loadingAttachments) loadingAttachments.abort();
		else dictation.cancel();
	});
	attachmentInput.addEventListener("change", () => {
		const files = Array.from(attachmentInput.files);
		attachmentInput.value = "";
		void addAttachments(files);
	});
	chatInput.addEventListener("paste", event => {
		const clipboard = event.clipboardData;
		if (!clipboard) return;
		const images = Array.from(clipboard.files).filter(file => documentAttachments.isImage(file.type, file.name));
		if (!images.length) {
			for (const item of clipboard.items) {
				if (item.kind !== "file" || !documentAttachments.isImage(item.type)) continue;
				const file = item.getAsFile();
				if (file) images.push(file);
			}
		}
		if (!images.length) return;
		event.preventDefault();
		void addAttachments(images);
	});

	async function addAttachments(files) {
		const key = historyKey();
		if (!key || !files.length || chatAttach.disabled) return;
		const controller = loadingAttachments = new AbortController();
		const speech = speechSettings;
		updateControls();
		setAttachmentStatus("Reading attachments…");
		const next = [...attachments];
		const encoder = new TextEncoder();
		const textFiles = next.filter(attachment => !attachment.imageUrl);
		let bytes = textFiles.reduce((total, attachment) => total + encoder.encode(attachment.text).byteLength, 0);
		const skipped = [];
		try {
			for (const file of files) {
				if (key !== historyKey()) return;
				if (next.length >= maxAttachmentFiles) {
					skipped.push(`You can attach up to ${maxAttachmentFiles} files per message.`);
					break;
				}
				const declared = file.type.split(";", 1)[0];
				const image = documentAttachments.isImage(declared, file.name);
				const format = documentAttachments.findFormat(declared, file.name);
				const audio = !image && !format && stt.audioMimeType(file.name, declared);
				const extension = file.name.toLowerCase().split(".").at(-1);
				const mimeType = format?.mimeType || audio || declared ||
					(Object.hasOwn(fallbackAttachmentTypes, extension) ? fallbackAttachmentTypes[extension] : "");
				if (audio && !speech) {
					skipped.push(`${file.name}: configure speech to text in Voice Models to attach audio.`);
					continue;
				}
				if (!image && !format && !audio && !mimeType.startsWith("text/")) {
					skipped.push(`${file.name}: unsupported attachment type.`);
					continue;
				}
				if (!image && !format && !audio && bytes + file.size > maxAttachmentBytes) {
					skipped.push(`${file.name}: the message can hold up to 96 KiB of Markdown.`);
					continue;
				}
				try {
					if (image) {
						const attachment = await documentAttachments.readImage(file, controller.signal);
						controller.signal.throwIfAborted();
						next.push(attachment);
						continue;
					}
					let text;
					if (audio) {
						const transcript = await transcribeAudio(speech, file, controller.signal, file.name);
						text = documentAttachments.literalMarkdown(transcript);
					} else {
						text = format ? await documentAttachments.read(file, format) : await documentAttachments.readText(file, mimeType);
					}
					controller.signal.throwIfAborted();
					const attachment = { name: file.name, mimeType, text };
					const size = encoder.encode(text).byteLength;
					if (bytes + size > maxAttachmentBytes || JSON.stringify([...textFiles, attachment]).length > maxAttachmentPayload) {
						skipped.push(`${file.name}: too much Markdown for one message.`);
						continue;
					}
					next.push(attachment);
					textFiles.push(attachment);
					bytes += size;
				} catch (error) {
					if (controller.signal.aborted) {
						skipped.push("Attachment import canceled.");
						break;
					}
					skipped.push(`${file.name || "Pasted image"}: ${image || format || audio ? error.message : "could not read it as text."}`);
				}
			}
			if (key !== historyKey()) return;
			attachments = next;
			const summary = next.length ? `${next.length} ${next.length === 1 ? "file" : "files"} attached.` : "";
			const problems = skipped.slice(0, 3);
			if (skipped.length > problems.length) problems.push(`${skipped.length - problems.length} other files skipped.`);
			setAttachmentStatus([summary, ...problems].filter(Boolean).join(" "), skipped.length > 0);
		} finally {
			loadingAttachments = undefined;
			renderPendingAttachments();
			updateControls();
		}
	}

	function showStorageNote(message) {
		chatStorage.textContent = message;
		chatStorage.hidden = !message;
	}

	function updateHistory(change) {
		if (change === "loading") {
			replySpeech.stop();
			showStorageNote("");
			renderConversation();
		} else if (change === "loaded") {
			if (session.history.readError) {
				if (timeline) showStorageNote("This chat file could not be read. Open it in File Explorer to inspect its contents.");
				else showStorageNote("The saved conversation could not be read. Download a workspace backup or choose New chat to replace it.");
			}
			renderConversation();
			followLatest();
		} else if (change === "conflict") {
			showStorageNote("This conversation changed in another page. Export this tab's conversation before reloading. The saved version was preserved.");
		} else if (change === "save-error") {
			showStorageNote("This browser could not save the conversation.");
		} else if (change === "saved" || change === "cleared") {
			showStorageNote("");
			if (change === "saved") {
				if (historyQuery?.value.trim()) filterChatHistory();
				if (receiver?.pending) void checkSensor();
				return;
			}
		}
		updateControls();
	}

	function sensorExchange(turn) {
		const [message, result] = turn.messages;
		const call = message?.tool_calls?.[0];
		return WorkstationToolRegistry.sensorLabel(call?.function?.name) &&
			result?.role === "tool" && result.tool_call_id === call.id ? [message, result] : [];
	}

	function appendSensorSnapshots(container, sensor, attachments, phases) {
		for (const [index, snapshot] of attachments.entries()) {
			if (!snapshot.imageUrl) continue;
			const phase = phases?.[index];
			const image = document.createElement("img");
			image.className = "chat-sensor-image";
			image.alt = sensor + " snapshot" + (phase ? " · " + phase : "");
			image.src = snapshot.imageUrl;
			if (phase) container.append(document.createTextNode(index === 0 ? "Before" : "After"));
			container.append(image);
		}
	}

	function appendToolResult(replies, call, message, attachments = []) {
		const details = document.createElement("details");
		details.className = "chat-tool";
		const summary = document.createElement("summary");
		const name = WorkstationToolRegistry.normalizeName(call?.function?.name);
		summary.textContent = name === "webfetch" ? "Web fetch" :
			name === "read_attachments" ? "Read attachments" : name?.replaceAll("_", " ") || "Tool result";
		details.append(summary);
		const sensor = WorkstationToolRegistry.sensorLabel(name);
		if (sensor) {
			let reading;
			try { reading = JSON.parse(message.content); } catch { /* Display malformed historical results below. */ }
			if (typeof reading?.text === "string") {
				summary.textContent = sensor + " sensor";
				details.open = true;
				const stamp = document.createElement("time");
				stamp.dateTime = reading.capturedAt;
				stamp.textContent = new Date(reading.capturedAt).toLocaleString();
				const body = document.createElement("pre");
				body.textContent = reading.text;
				details.append(stamp, body);
				if (reading.url && !reading.text.includes(reading.url)) {
					const url = document.createElement("p");
					url.textContent = reading.url;
					details.append(url);
				}
				appendSensorSnapshots(details, sensor, attachments, reading.imageOrder);
				replies.append(details);
				return;
			}
		}
		if (call) {
			const argumentsLabel = document.createElement("div");
			argumentsLabel.textContent = "Arguments";
			const argumentsBlock = document.createElement("pre");
			const source = call.function.arguments || "{}";
			let formatted = source;
			try { formatted = JSON.stringify(JSON.parse(source), null, 2); } catch { /* Show malformed arguments as received. */ }
			argumentsBlock.textContent = formatted;
			details.append(argumentsLabel, argumentsBlock);
		}
		const resultLabel = document.createElement("div");
		resultLabel.textContent = "Result";
		details.append(resultLabel);
		if (WorkstationToolRegistry.isLibrarySearch(name)) {
			const shelf = name.slice("search_".length);
			summary.textContent = name === "search_skills" ? "Skill search" : shelf[0].toUpperCase() + shelf.slice(1) + " search";
			let search;
			try { search = JSON.parse(message.content); } catch { /* Show the tool error as text below. */ }
			if (typeof search?.query === "string" && Number.isSafeInteger(search.total) && Array.isArray(search.matches) &&
				search.matches.every(match => typeof match?.path === "string" && typeof match.title === "string")) {
				summary.textContent += ` · ${search.query} · ${search.total} ${search.total === 1 ? "match" : "matches"}`;
				const list = document.createElement("ul");
				for (const match of search.matches) {
					const item = document.createElement("li");
					const href = workspace.libraryPage?.(name, match.path);
					if (href) {
						const link = document.createElement("a");
						link.href = href;
						link.textContent = match.title;
						item.append(link);
					} else item.textContent = match.title;
					if (typeof match.excerpt === "string" && match.excerpt) {
						const excerpt = document.createElement("p");
						excerpt.textContent = match.excerpt;
						item.append(excerpt);
					}
					list.append(item);
				}
				const empty = document.createElement("p");
				empty.textContent = name === "search_skills" ? "No matching skills." : "No matching documents.";
				details.append(search.matches.length ? list : empty);
				replies.append(details);
				return;
			}
		}
		const result = document.createElement("pre");
		result.textContent = message.content;
		details.append(result);
		replies.appendChild(details);
	}

	function renderFileReview(host, review) {
		host.replaceChildren();
		host.hidden = !review;
		if (!review) return;
		const { files, partial } = review;
		const details = document.createElement("details");
		const summary = document.createElement("summary");
		summary.textContent = files.length ? "File changes · " + files.length : "File changes";
		details.append(summary);
		const list = document.createElement("ul");
		for (const file of files) {
			const item = document.createElement("li");
			const label = document.createElement(file.patch ? "summary" : "span");
			label.textContent = file.kind + " " + file.path;
			if (file.patch) {
				const change = document.createElement("details");
				const patch = document.createElement("pre");
				patch.tabIndex = 0;
				patch.setAttribute("aria-label", "Diff for " + file.path);
				patch.textContent = file.patch;
				change.append(label, patch);
				item.append(change);
			} else {
				label.title = "No text diff available";
				item.append(label);
			}
			const href = workspace.previewFile(activeProject, file);
			if (href) {
				const link = document.createElement("a");
				link.href = href;
				link.target = "_blank";
				link.rel = "noopener";
				link.textContent = "Open in Code Studio";
				link.setAttribute("aria-label", "Open " + file.path + " in Code Studio (opens in a new tab)");
				item.append(link);
			}
			list.append(item);
		}
		details.append(list);
		if (partial) {
			const note = document.createElement("p");
			note.textContent = "Some project files could not be compared.";
			details.append(note);
		}
		host.append(details);
	}

	function appendTurn(turn) {
		const article = document.createElement("article");
		article.className = "chat-turn";
		const user = document.createElement("div");
		user.className = "chat-user";
		user.setAttribute("role", "group");
		user.setAttribute("aria-label", "You");
		const prompt = document.createElement("span");
		prompt.className = "chat-prompt";
		prompt.textContent = turn.prompt;
		const retry = document.createElement("button");
		retry.type = "button";
		retry.className = "chat-retry";
		retry.setAttribute("aria-label", "Edit and retry prompt");
		retry.title = "Edit and retry prompt";
		const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
		icon.setAttribute("viewBox", "0 0 24 24");
		icon.setAttribute("fill", "none");
		icon.setAttribute("stroke", "currentColor");
		icon.setAttribute("stroke-width", "1.8");
		icon.setAttribute("stroke-linecap", "round");
		icon.setAttribute("stroke-linejoin", "round");
		icon.setAttribute("aria-hidden", "true");
		icon.setAttribute("focusable", "false");
		const arrows = document.createElementNS("http://www.w3.org/2000/svg", "path");
		arrows.setAttribute("d", "M3 12a9 9 0 0 1 15.36-6.36L21 8M21 3v5h-5" +
			"M21 12a9 9 0 0 1-15.36 6.36L3 16M3 21v-5h5");
		icon.append(arrows);
		retry.append(icon);
		user.append(prompt, retry);
		const [, sensorResult] = sensorExchange(turn);
		if (turn.sensorReading) {
			const caption = document.createElement("p");
			caption.textContent = visualReadingCaption(turn.sensorReading);
			user.append(caption);
			const snapshots = turn.attachments ?? [];
			const label = WorkstationToolRegistry.sensorSources().get(turn.sensorReading.sensor);
			appendSensorSnapshots(user, label, snapshots, snapshots.length === 2 ? ["before", "after"] : undefined);
		} else if (turn.attachments?.length && !sensorResult) {
			const files = document.createElement("ul");
			files.className = "chat-attachments";
			files.setAttribute("aria-label", "Attachments");
			files.append(...turn.attachments.map(sentAttachmentChip));
			user.append(files);
		}

		const assistant = document.createElement("div");
		assistant.className = "chat-assistant";
		assistant.setAttribute("role", "group");
		assistant.setAttribute("aria-label", "Assistant");
		const avatar = document.createElement("span");
		avatar.className = "chat-avatar";
		avatar.setAttribute("aria-hidden", "true");
		const reply = document.createElement("div");
		reply.className = "chat-reply";
		const replies = document.createElement("div");
		const reasoning = renderer.reasoning(reply, ConversationStore.reasoningText(turn));
		const note = document.createElement("p");
		note.className = "chat-note";
		note.setAttribute("role", "status");
		note.textContent = turn.note || "";
		note.toggleAttribute("data-error", turn.state === "error");

		const toolCalls = new Map();
		for (const message of turn.messages) {
			if (message.role === "assistant") {
				if (message.content) {
					renderer.append(replies, message.content, message.model);
				}
				for (const call of message.tool_calls || []) toolCalls.set(call.id, call);
			} else if (message.role === "tool") {
				appendToolResult(replies, toolCalls.get(message.tool_call_id), message, message === sensorResult ? turn.attachments : undefined);
			}
		}

		const speech = replySpeech.create(replies);
		replySpeech.update(speech, turn);
		const copyReply = document.createElement("button");
		copyReply.type = "button";
		copyReply.className = "chat-copy chat-copy-reply";
		copyReply.title = "Copy reply";
		copyReply.setAttribute("aria-label", "Copy reply");
		const copyIcon = document.createElement("span");
		copyIcon.setAttribute("aria-hidden", "true");
		copyReply.append(copyIcon);
		copyReply.hidden = turn.state === "streaming" || !ConversationStore.replyMarkdown(turn);
		copyReply.addEventListener("click", () => {
			const text = ConversationStore.replyMarkdown(turn);
			if (text) void renderer.copyText(text, "Reply copied.", () => {
				if (!copyReply.isConnected) return;
				copyInput.value = text;
				copyDialog.showModal();
				copyInput.focus();
				copyInput.select();
			});
		});
		const review = document.createElement("div");
		review.className = "chat-file-review";
		renderFileReview(review, turn.fileReview);
		const actions = document.createElement("div");
		actions.className = "chat-reply-actions";
		actions.append(copyReply, speech);
		reply.append(replies, review, note, actions);
		assistant.append(avatar, reply);
		article.append(user, assistant);
		chatLog.appendChild(article);
		const view = { article, replies, reasoning, note, retry, prompt, speech, copyReply, review };
		retry.addEventListener("click", () => {
			if (retry.disabled || !canSendPrompt()) return;
			retryTarget = { turn, view };
			retryError.hidden = true;
			retryInput.value = turn.prompt;
			retryDialog.showModal();
			retryInput.focus();
		});
		return view;
	}

	function renderConversation() {
		chatLog.replaceChildren();
		for (const turn of session.turns) appendTurn(turn);
		updateFollowUpImages();
		updateSearch();
	}

	function showReadyStatus() {
		const toolFree = timeline && llmClient.requiresToolFreeChat(currentConfig);
		setStatus(!activeProject ? chooseItem : modelReady ? (toolFree ? "Ready · GPT-6.2 Sol chat without function tools" : "Ready") : "");
	}

	function showProjects(open, remember = false) {
		chat.dataset.projectsOpen = String(open);
		projectToggle.setAttribute("aria-expanded", String(open));
		if (remember && narrow && open !== chatPreferences.projectsOpen) {
			chatPreferences.projectsOpen = open;
			workspace.savePreferences({ projectsOpen: open });
		}
	}

	function rememberProject(path) {
		if (chatPreferences.project === path) return;
		chatPreferences.project = path;
		return workspace.savePreferences({ project: path });
	}

	async function selectProject(path, remember = true) {
		if (session.running || dictation.busy) return;
		if (path === activeProject) { if (remember && path) rememberProject(path); return; }
		disconnectSensor();
		const request = ++selectionRequest;
		rememberDraft();
		await session.persist();
		if (request !== selectionRequest || session.history.unsaved || session.running || dictation.busy || workspace.wasReset) return;
		replySpeech.stop();
		loadingAttachments?.abort();
		activeProject = path;
		if (activeTask?.project !== path) {
			activeTask = undefined;
			document.getElementById("chat-task").hidden = true;
		}
		updateControls();
		if (timeline) {
			await session.open(path);
			if (request !== selectionRequest || path !== activeProject) return;
		}
		if (!timeline || defaultModelConfig) {
			await loadChatConfig();
			if (request !== selectionRequest || path !== activeProject) return;
		}
		projectPath.textContent = path ? (timeline ? workspace.entryTitle(path) : path) : chooseItem;
		projectPath.title = path ? (timeline ? workspace.entryCreationDate(path) : path) : "";
		restoreDraft();
		jumpToLatest();
		showReadyStatus();
		if (remember && path) rememberProject(path);
	}

	function updateChatTitle(key) {
		const title = workspace.entryTitle(key);
		const button = projectRows.get(key);
		const label = button?.querySelector("strong");
		if (label && label.textContent !== title) label.textContent = title;
		button?.parentElement.querySelector(".chat-title-rename")?.setAttribute("aria-label", `Rename chat “${title}”`);
		button?.parentElement.querySelector("[data-delete-chat]")?.setAttribute("aria-label", `Delete chat “${title}”`);
		if (key === activeProject) projectPath.textContent = title;
	}

	function filterChatHistory() {
		const query = historyQuery.value.trim().toLowerCase();
		const terms = query ? query.split(/\s+/u) : [];
		let hasMatches = false;
		for (const [key, button] of projectRows) {
			const row = button.parentElement;
			const match = terms.length ? workspace.matchHistory(key, terms) : "";
			const snippet = button.querySelector(".chat-history-snippet");
			if (snippet.textContent !== (match || "")) snippet.textContent = match || "";
			snippet.hidden = !match;
			row.hidden = match === undefined;
			hasMatches ||= !row.hidden;
		}
		historyClear.disabled = !historyQuery.value;
		historyNoMatches.hidden = !query || !projectRows.size || hasMatches;
	}

	if (timeline) {
		historySearch.addEventListener("submit", event => event.preventDefault());
		historyQuery.addEventListener("input", filterChatHistory);
		historyClear.addEventListener("click", () => {
			historyQuery.value = "";
			filterChatHistory();
			historyQuery.focus();
		});
	}

	function addChatActions(item, chatButton, key) {
		item.insertAdjacentHTML("beforeend", `
			<button class="chat-title-action chat-title-rename" type="button" title="Rename chat" aria-label="Rename chat">
				<img src="icons/action-edit-pencil.svg" alt="" />
			</button>
			<button class="chat-title-action" type="button" data-delete-chat aria-haspopup="dialog" title="Delete chat" aria-label="Delete chat">
				<img src="icons/action-edit-delete.svg" alt="" />
			</button>
			<form class="chat-title-form" aria-label="Rename chat" hidden>
				<input type="text" aria-label="Chat name" required />
				<button class="chat-title-action" type="submit" title="Save name" aria-label="Save name">
					<img src="icons/action-document-save.svg" alt="" />
				</button>
				<button class="chat-title-action" type="button" title="Cancel rename" aria-label="Cancel rename">
					<img src="icons/action-window-close.svg" alt="" />
				</button>
			</form>`);
		const pencil = item.querySelector(".chat-title-rename");
		const trash = item.querySelector("[data-delete-chat]");
		trash.dataset.deleteChat = key;
		const form = item.querySelector("form");
		const input = form.querySelector("input");
		const save = form.querySelector('[type="submit"]');
		const cancel = form.querySelector('[type="button"]');
		function close() {
			form.hidden = true;
			chatButton.hidden = pencil.hidden = trash.hidden = false;
			(item.hidden ? historyQuery : pencil).focus();
		}
		pencil.addEventListener("click", () => {
			input.value = workspace.entryTitle(key);
			input.setCustomValidity("");
			chatButton.hidden = pencil.hidden = trash.hidden = true;
			form.hidden = false;
			input.focus();
			input.select();
		});
		cancel.addEventListener("click", close);
		input.addEventListener("input", () => input.setCustomValidity(""));
		form.addEventListener("keydown", event => {
			if (event.key !== "Escape" || event.isComposing) return;
			event.stopPropagation();
			if (!save.disabled) close();
		});
		form.addEventListener("submit", async event => {
			event.preventDefault();
			if (save.disabled) return;
			if (!input.value.trim()) {
				input.setCustomValidity("Enter a chat name.");
				input.reportValidity();
				return;
			}
			input.readOnly = save.disabled = cancel.disabled = true;
			try {
				await workspace.rename(key, input.value);
				updateChatTitle(key);
				filterChatHistory();
				projectStatus.hidden = true;
				close();
			} catch (error) {
				projectStatus.textContent = error?.message || "Could not rename the chat.";
				projectStatus.setAttribute("data-error", "");
				projectStatus.hidden = false;
				input.focus();
			} finally {
				input.readOnly = save.disabled = cancel.disabled = false;
			}
		});
	}

	function enableChatDeletion() {
		const form = chatDeleteDialog.querySelector("form");
		const name = form.querySelector("strong");
		const errorMessage = form.querySelector("[role=alert]");
		const confirm = form.querySelector('[type="submit"]');
		const cancel = form.querySelector('[type="button"]');
		let target;

		projectList.addEventListener("click", event => {
			const button = event.target.closest("[data-delete-chat]");
			if (!button || button.disabled || chatDeleteDialog.open) return;
			target = button.dataset.deleteChat;
			name.textContent = workspace.entryTitle(target);
			errorMessage.hidden = true;
			chatDeleteDialog.showModal();
		});
		cancel.addEventListener("click", () => chatDeleteDialog.close());
		chatDeleteDialog.addEventListener("cancel", event => {
			if (confirm.disabled) event.preventDefault();
		});
		form.addEventListener("submit", async event => {
			event.preventDefault();
			if (!chatDeleteDialog.open || confirm.disabled || replyBusy() || session.history.loading || dictation.busy) return;
			const key = target;
			cancel.disabled = confirm.disabled = true;
			errorMessage.hidden = true;
			try {
				await workspace.remove(key);
				if (workspace.wasReset) return;
				session.deleteDraft(key);
				promptQueues.delete(key);
				if (key === chatPreferences.project || projectPaths.length === 1) await rememberProject(null);
				if (key === activeProject) {
					loadingAttachments?.abort();
					activeProject = undefined;
					projectPath.textContent = chooseItem;
					projectPath.title = "";
					await session.open();
					restoreDraft();
					showReadyStatus();
				}
				await refreshProjects();
				chatDeleteDialog.close();
				const activeButton = projectRows.get(activeProject);
				(activeButton?.parentElement.hidden ? historyQuery : activeButton || projectNew).focus();
			} catch (error) {
				errorMessage.textContent = error?.message || "Could not delete the chat.";
				errorMessage.hidden = false;
			} finally {
				cancel.disabled = confirm.disabled = false;
			}
		});
	}

	async function refreshProjects() {
		if (!workspace.ready || workspace.wasReset) return;
		const request = ++projectRequest;
		try {
			const { paths, scratchpad } = await workspace.listEntries();
			if (request !== projectRequest) return;
			if (JSON.stringify(paths) !== JSON.stringify(projectPaths)) {
				projectPaths = paths;
				projectRows.clear();
				const items = [];
				for (const path of paths) {
					const item = document.createElement("li");
					const button = document.createElement("button");
					button.type = "button";
					button.dataset.projectPath = path;
					button.title = timeline ? workspace.entryCreationDate(path) : path;
					const label = document.createElement("span");
					const name = document.createElement("strong");
					name.textContent = workspace.entryTitle(path);
					label.append(name);
					if (timeline) {
						const snippet = document.createElement("small");
						snippet.className = "chat-history-snippet";
						snippet.hidden = true;
						label.append(snippet);
					} else {
						const image = document.createElement("img");
						image.src = "icons/place-folder.svg";
						image.alt = "";
						const location = document.createElement("small");
						location.textContent = path;
						label.append(location);
						button.append(image);
					}
					button.append(label);
					item.append(button);
					if (timeline) addChatActions(item, button, path);
					const view = workspace.projectPreview?.(path);
					if (view) {
						view.textContent = "View";
						view.setAttribute("aria-label", `View ${name.textContent} (opens in a new tab)`);
						item.append(view);
					}
					items.push(item);
					projectRows.set(path, button);
				}
				projectList.replaceChildren(...items);
			}
			if (timeline) {
				paths.forEach(updateChatTitle);
				filterChatHistory();
			}
			projectEmpty.hidden = paths.length > (projectsRoot ? 1 : 0);
			projectEmpty.textContent = timeline ? "Start a new chat." : projectsRoot ? "Work in Projects or create a folder here."
				: "No projects yet. Create one or add an index.html to a folder in Explorer.";
			projectStatus.hidden = true;
			if (activeProject && !paths.includes(activeProject) && session.running) {
				session.stop(timeline ? "This chat is no longer available." : "The selected project is no longer available.");
			} else if (!activeProject || !paths.includes(activeProject)) {
				const fallback = paths.includes(scratchpad) ? scratchpad : paths[0];
				await selectProject(paths.includes(chatPreferences.project) ? chatPreferences.project : fallback, false);
			}
			updateControls();
		} catch (error) {
			if (request !== projectRequest) return;
			projectEmpty.textContent = listError;
			projectStatus.textContent = error?.message || listError;
			projectStatus.hidden = false;
			projectStatus.setAttribute("data-error", "");
		}
	}

	function showModelPreparation(state) {
		renderModelProgress(chatModelLoading, state);
		updateDownloadHelp(state);
		if (state?.label) {
			const label = `Model · ${state.label}`;
			if (chatModel.textContent !== label) chatModel.textContent = label;
			chatModel.title = state.fallbackReason || "";
		}
	}

	function showAttachmentDestination(config) {
		let message = "Your browser model reads the attachment content on this device when you send.";
		if (config.chatProvider === "api") {
			const host = URL.canParse(config.apihost) ? new URL(config.apihost).host : "";
			const endpoint = host ? `the model endpoint at ${host}` : "your selected model endpoint";
			message = `When you send, ${endpoint} receives the attachment content.`;
		}
		const models = config.workers?.[config.defaultWorker]?.models ?? [];
		if (models.length > 1 && models.some(model => model.chatProvider === "api")) {
			const endpoints = [...new Set(models.filter(model => model.chatProvider === "api").map(model => model.apihost))];
			message = "The first idle worker model receives the message and attachments. Configured API endpoints: " + endpoints.join(", ") + ".";
		}
		attachmentDestination.textContent = message;
		if (attachmentModelHelp) attachmentModelHelp.textContent = message;
	}

	const modelChoiceValue = choice => choice ? JSON.stringify(choice) : "";

	function renderChatModels() {
		const config = defaultModelConfig;
		if (!config) return;
		chatModelPicker.hidden = Boolean(config.workers);
		if (chatModelPicker.hidden) return;
		const selected = workspace.chatModelChoice(config, activeProject);
		const apiIds = new Set(modelCatalog?.ids);
		if (config.model) apiIds.add(config.model);
		if (selected?.provider === "api") apiIds.add(selected.id);
		const groups = [
			["WebGPU models", workspace.browserChatModels(selected?.provider === "browser" ? selected.id : undefined)],
			["API models", [...apiIds].sort().map(id => ({ label: id, choice: { provider: "api", host: config.apihost, id } }))]
		];
		const defaultLabel = config.chatProvider !== "browser" && config.model;
		const options = [new Option(defaultLabel ? `Workspace default · ${defaultLabel}` : "Workspace default", "")];
		for (const [label, models] of groups) {
			if (!models.length) continue;
			const group = document.createElement("optgroup");
			group.label = label;
			for (const model of models) group.append(new Option(model.label, modelChoiceValue(model.choice)));
			options.push(group);
		}
		chatModelPicker.replaceChildren(...options);
		chatModelPicker.value = modelChoiceValue(selected);
		chatModelPicker.title = modelCatalog?.error || modelPickerLabel;
	}

	function refreshChatModels(config) {
		if (config.workers) return;
		const key = JSON.stringify([config.apihost, config.chatProvider, config.model]);
		if (modelCatalog?.key === key) return;
		modelCatalog?.controller.abort();
		const catalog = modelCatalog = { key, controller: new AbortController(), ids: [] };
		const { signal } = catalog.controller;
		void workspace.listChatApiModels(config, signal).then(ids => { catalog.ids = ids; }, error => {
			catalog.error = `Could not load API models. ${error.message || error}`;
		}).then(() => {
			if (modelCatalog !== catalog || signal.aborted) return;
			renderChatModels();
			updateControls();
		});
	}

	chatModelPicker.addEventListener("change", async () => {
		if (chatModelPicker.disabled) return;
		const key = activeProject;
		const choice = chatModelPicker.value ? JSON.parse(chatModelPicker.value) : null;
		changingModel = true;
		updateControls();
		try {
			await workspace.saveChatModel(key, choice, defaultModelConfig);
			await loadChatConfig();
		} catch (error) {
			renderChatModels();
			setStatus(error?.message || "Could not switch models.", true);
		} finally {
			changingModel = false;
			updateControls();
		}
	});

	async function loadChatConfig({ onlyIfChanged = false } = {}) {
		const request = ++configRequest;
		const key = activeProject;
		const stale = () => request !== configRequest || key !== activeProject;
		const unavailable = error => {
			if (stale()) return;
			modelReady = false;
			selectedModel = undefined;
			showModelPreparation();
			chatModelWarning.hidden = true;
			chatModel.textContent = "Model unavailable";
			chatModel.title = "";
			if (!session.running) setStatus(error?.message || "Could not load the chat configuration.", true);
			updateControls();
		};
		try {
			const saved = await workspace.readModelConfig();
			if (stale() || session.running || dictation.busy) return;
			if (onlyIfChanged && hasModel() && JSON.stringify(saved) === JSON.stringify(defaultModelConfig)) return true;
			const config = workspace.resolveChatModel(saved, key);
			const nextKey = timeline ? key : ConversationStore.key(config, key);
			const scopeChanged = !timeline && ConversationStore.scope(currentConfig) !== ConversationStore.scope(config);
			if (!timeline && (scopeChanged || session.history.key !== nextKey)) {
				await session.persist();
				if (stale() || session.running || dictation.busy) return;
				if (session.history.unsaved) throw new Error("Export this tab's unsaved conversation before changing the model endpoint.");
				replySpeech.stop();
				const previousKey = session.history.key;
				const sameProject = modelProject === key;
				const waitingForVision = sameProject && hasImageAttachments(attachments) && !followUpIds(attachments).length &&
					!supportsImages(currentConfig) && supportsImages(config);
				if (sameProject) rememberDraft();
				modelProject = undefined;
				selectedModel = undefined;
				modelReady = false;
				currentConfig = config;
				const nextDraft = session.getDraft(nextKey);
				if (waitingForVision && previousKey && nextKey && !nextDraft?.prompt && !nextDraft?.attachments.length) {
					session.moveDraft(previousKey, nextKey);
				}
				restoreDraft();
				if (scopeChanged) previousConversation = [];
				const legacy = scopeChanged ? conversations.readLegacy(config).catch(() => []) : null;
				await session.open(nextKey);
				if (legacy) {
					const previous = await legacy;
					if (previous.length) await renderer.prepare();
					if (ConversationStore.scope(currentConfig) === ConversationStore.scope(config)) previousConversation = previous;
				}
				if (stale()) return;
				jumpToLatest();
			} else {
				currentConfig = config;
			}
			selectedModel = workspace.selectModel(config);
			chat.toggleAttribute("data-browser-model", config.chatProvider === "browser");
			modelProject = key;
			defaultModelConfig = saved;
			refreshChatModels(saved);
			renderChatModels();
			showAttachmentDestination(config);
			modelReady = false;
			if (selectedModel.canPrepareOnDemand) {
				chatModelWarning.hidden = true;
				updateControls();
			} else showModelPreparation();
			const check = selectedModel.status({ prepare: false }).then(model => {
				if (stale() || session.running) return;
				modelReady = model.ready;
				showModelPreparation();
				const label = model.pending ? model.label : model.label ? `Model · ${model.label}` : "No model selected";
				if (chatModel.textContent !== label) chatModel.textContent = label;
				chatModel.title = model.modelOrder || model.fallbackReason || "";
				chatModelWarning.hidden = modelReady || Boolean(model.pending) || Boolean(session.running);
				chatModelWarning.querySelector("strong").textContent = model.message || "No model active.";
				if (!session.running) showReadyStatus();
				updateControls();
			}).catch(unavailable);
			if (!selectedModel.canPrepareOnDemand) await check;
			return !stale() && hasModel();
		} catch (error) {
			unavailable(error);
		}
	}

	// Settings can be saved in another tab without a focus or broadcast event here.
	async function refreshBeforeSend() {
		if (replyBusy() || !canSendPrompt()) return false;
		const key = historyKey();
		changingModel = true;
		try {
			if (!await loadChatConfig({ onlyIfChanged: true })) return false;
		} finally {
			changingModel = false;
			updateControls();
		}
		return key === historyKey() && canSendPrompt() && !replyBusy() && !loadingAttachments && !dictation.busy;
	}

	async function startReply(turn, view, expertPanel = false) {
		const questAttempt = globalThis.questJournal?.captureAttempt();
		const key = historyKey();
		const config = currentConfig;
		const project = activeProject;
		const panelProgress = renderer.panelProgress(view.replies);
		const reply = renderer.stream(view.replies, () => {
			updateSearch();
			followLatest();
		});
		view.reasoning.replace(ConversationStore.reasoningText(turn));

		let completed = false;
		try {
			completed = await session.reply(turn, {
				config, project, expertPanel, onPanelProgress: panelProgress, defaultProfile: agentChoice.value,
				prepare: () => renderer.prepare(),
				afterToolResults: refreshProjects,
				onStorageError: showStorageNote,
				onProgress(state) {
					modelReady = Boolean(state.ready);
					showModelPreparation(state);
				},
				onStatus(message) {
					setStatus(message);
					view.note.textContent = message;
				},
				onToolStart(call) {
					reply.flush();
					let activity = "Running tools…";
					if (call.function.name === "ask_experts") activity = "Consulting the expert panel…";
					if (WorkstationToolRegistry.isLibrarySearch(call.function.name)) activity = "Searching " + call.function.name.slice(7) + "…";
					if (call.function.name === "webfetch") activity = "Fetching a webpage…";
					if (call.function.name === "read_attachments") activity = "Reading attachments…";
					if (call.function.name === "run_bash") activity = "Running Bash command…";
					if (call.function.name === "run_python") activity = "Running Python…";
					if (call.function.name === "run_javascript") activity = "Running JavaScript…";
					setStatus(call.function.name.startsWith("browser_") ? "Using Browser · approvals appear there" : activity);
					view.note.textContent = activity;
				}
			}, {
				onStart() {
					if (selectedModel.canPrepareOnDemand) {
						view.note.textContent = "Loading reply…";
						chatModelWarning.hidden = true;
					}
					replySpeech.update(view.speech, turn);
					view.retry.setAttribute("aria-busy", "true");
					updateControls();
					jumpToLatest();
				},
				onRound({ thinking }) {
					view.reasoning.begin(thinking);
					view.note.textContent = selectedModel.canPrepareOnDemand ? "Loading reply…" : thinking ? "" : "Waiting for reply…";
					setStatus("Generating…"); followLatest();
					if (timeline) return session.persist();
				},
				onToken(draft) {
					view.reasoning.finish();
					view.note.textContent = "";
					reply.update(draft);
				},
				onReasoning(token) {
					view.reasoning.append(token);
					followLatest();
				},
				onRestart() {
					view.reasoning.restart();
					reply.restart();
				},
				async onMessage(message, results) {
					panelProgress(null);
					reply.finish(message.content || "", message.model);
					const reasoning = ConversationStore.reasoningText(turn);
					view.reasoning.replace(reasoning);
					for (const [index, result] of results.entries()) {
						const call = message.tool_calls[index];
						if (["search_manual", "search_notebook"].includes(call.function.name)) {
							await globalThis.questJournal?.reportAttempt(questAttempt, "library-result", { tool: call.function.name, result: result.content, project });
						}
						appendToolResult(view.replies, call, result);
					}
				},
				onInterrupted: reply.finish,
				onSettled() {
					view.reasoning.finish();
					view.note.textContent = turn.note;
					view.note.toggleAttribute("data-error", turn.state === "error");
					renderFileReview(view.review, turn.fileReview);
					followLatest();
				}
			});
			if (timeline && completed && !session.history.unsaved) {
				await globalThis.questJournal?.reportAttempt(questAttempt, "decision", { chat: project });
			}
			if (timeline && completed && !session.history.unsaved && turn === session.turns[0]) {
				void workspace.generateTitle(key, turn, config).then(title => {
					if (title && pageActive) {
						updateChatTitle(key);
						filterChatHistory();
					}
				}).catch(error => console.warn("Could not name the chat.", error));
			}
		} finally {
			panelProgress(null);
			reply.dispose();
			settlingReply = true;
			try {
				const recheckModel = (refreshModelAfterReply && !document.hidden) ||
					(turn.state === "stopped" && !chatModelLoading.hidden);
				refreshModelAfterReply = false;
				view.retry.removeAttribute("aria-busy");
				view.copyReply.hidden = !ConversationStore.replyMarkdown(turn);
				if (!workspace.wasReset) {
					if (turn.state === "error") showModelPreparation();
					if (pageActive && recheckModel) await loadChatConfig();
					replySpeech.update(view.speech, turn);
					if (turn.state === "error") setStatus(turn.note || "Request failed", true);
					else if (turn.state === "stopped") setStatus("Stopped");
					else showReadyStatus();
					if (pageActive) await refreshProjects();
				}
			} finally {
				settlingReply = false;
				updateControls();
			}
			if (completed && !session.history.unsaved && key === historyKey()) void sendNextPrompt();
		}
	}

	retryDialog.querySelector('button[value="cancel"]').addEventListener("click", () => retryDialog.close());
	retryDialog.addEventListener("close", () => { if (!retryDialog.open) retryTarget = undefined; updateControls(); });
	copyDialog.addEventListener("close", () => { if (!copyDialog.open) copyInput.value = ""; });
	retryDialog.querySelector("form").addEventListener("submit", async event => {
		event.preventDefault();
		const text = retryInput.value.trim();
		if (!retryTarget || !text) {
			retryError.textContent = "Enter a prompt.";
			retryError.hidden = false;
			return;
		}
		const { turn, view } = retryTarget;
		if (!await refreshBeforeSend() || !retryDialog.open || !session.turns.includes(turn)) {
			retryError.textContent = "This conversation cannot be retried right now.";
			retryError.hidden = false;
			return;
		}
		if (hasImageAttachments(turn.attachments) && !turn.sensorReading && !sensorExchange(turn).length && !supportsImages(currentConfig)) {
			retryError.textContent = "Select a vision-capable model in Chat Models to send images.";
			retryError.hidden = false;
			return;
		}
		retryDialog.close();
		void repeatPrompt(turn, view, text);
	});

	function repeatPrompt(turn, view, text) {
		const seed = sensorExchange(turn);
		if (!session.retryTurn(turn, { prompt: text, profile: agentChoice.value })) return;
		turn.messages.push(...seed);
		replySpeech.stop();
		while (view.article.nextElementSibling) view.article.nextElementSibling.remove();
		view.prompt.textContent = text;
		delete turn.fileReview;
		view.copyReply.hidden = true;
		view.replies.replaceChildren();
	if (seed.length) appendToolResult(view.replies, seed[0].tool_calls[0], seed[1], turn.attachments);
		renderFileReview(view.review);
		updateFollowUpImages();
		view.note.textContent = "";
		view.note.removeAttribute("data-error");
		return startReply(turn, view);
	}

	function sendPrompt({ expertPanel, ...entry }) {
		// Commit the move alongside the new turn, after it leaves the in-memory queue.
		const moved = new Set(followUpIds(entry.attachments));
		if (moved.size) {
			for (const turn of session.turns) {
				if (turn.attachments?.some(file => moved.has(file.followUpId))) {
					turn.attachments = turn.attachments.filter(file => !moved.has(file.followUpId));
				}
			}
			updateFollowUpImages(moved);
		}
		const turn = session.addTurn(entry);
		return startReply(turn, appendTurn(turn), expertPanel);
	}

	async function sendNextPrompt() {
		const key = historyKey();
		if (!promptQueues.has(key) || !projectPaths.includes(activeProject) || !await refreshBeforeSend()) return;
		const queue = promptQueues.get(key);
		if (!queue?.length) return;
		if (hasImageAttachments(queue[0].attachments) && !supportsImages(currentConfig)) {
			setStatus("Select a vision-capable model in Chat Models to send images.", true);
			return;
		}
		const entry = queue.shift();
		if (!queue.length) promptQueues.delete(key);
		renderPromptQueue();
		return sendPrompt(entry);
	}
	queueResume.addEventListener("click", sendNextPrompt);

	chatForm.addEventListener("submit", async (event) => {
		event.preventDefault();
		const expertPanel = event.submitter === panelSend;
		if (chatSend.disabled) return;
		if (!replyBusy() && !promptQueues.get(historyKey())?.length && !await refreshBeforeSend()) return;
		const text = chatInput.value.trim();
		if (chatSend.disabled || !canSendPrompt() || (!text && !attachments.length) || loadingAttachments || dictation.busy) return;
		if (expertPanel && panelSend.disabled) return;
		const entry = { prompt: text || "Read the attached files.", profile: agentChoice.value, expertPanel,
			taskId: activeTask?.project === activeProject ? activeTask.id : null };
		if (attachments.length) entry.attachments = attachments;
		activeTask = undefined;
		document.getElementById("chat-task").hidden = true;
		chatInput.value = "";
		attachments = [];
		setAttachmentStatus("");
		renderPendingAttachments();
		resizeComposer();
		if (matchMedia("(pointer: fine)").matches) chatInput.focus({ preventScroll: true });
		const key = historyKey();
		const queue = promptQueues.get(key);
		if (replyBusy() || queue?.length) {
			if (queue) queue.push(entry);
			else promptQueues.set(key, [entry]);
			renderPromptQueue();
			queueList.scrollTop = queueList.scrollHeight;
		} else void sendPrompt(entry);
	});

	chatStop.addEventListener("click", () => {
		session.stop();
		updateControls();
	});

	let clearKey;
	chatNew.addEventListener("click", () => {
		clearKey = historyKey();
		chatNewDialog.returnValue = "";
		chatNewDialog.showModal();
	});
	chatNewDialog.addEventListener("close", async () => {
		if (chatNewDialog.returnValue !== "clear" || chatNew.disabled) return;
		replySpeech.stop();
		const key = historyKey();
		if (!key || key !== clearKey) return;
		if (!await session.clear() || key !== historyKey()) return;
		chatLog.replaceChildren();
		chatInput.value = "";
		attachments = [];
		promptQueues.delete(historyKey());
		renderPromptQueue();
		setAttachmentStatus("");
		renderPendingAttachments();
		resizeComposer();
		jumpToLatest();
		showReadyStatus();
	});

	projectToggle.addEventListener("click", () => {
		showProjects(projectToggle.getAttribute("aria-expanded") !== "true", true);
	});
	function restoreProjectSidebar() {
		showProjects(!narrow || chatPreferences.projectsOpen === true);
	}
	new ResizeObserver(() => {
		const next = panelIsNarrow();
		if (next === narrow) return;
		narrow = next;
		restoreProjectSidebar();
	}).observe(chat);
	showProjects(!narrow);

	projectList.addEventListener("click", async (event) => {
		const path = event.target.closest("button[data-project-path]")?.dataset.projectPath;
		if (!path || replyBusy() || dictation.busy || creatingProject) return;
		await selectProject(path);
		if (narrow) {
			showProjects(false, true);
			if (chatInput.disabled) projectToggle.focus();
			else chatInput.focus({ preventScroll: true });
		}
	});
	if (timeline) enableChatDeletion();

	async function addTimelineChat(create, failureMessage, { clearFilter = false } = {}) {
		creatingProject = true;
		updateControls();
		let key;
		try {
			key = await create();
			if (clearFilter) historyQuery.value = "";
			await refreshProjects();
			await selectProject(key);
			if (narrow && activeProject === key) showProjects(false, true);
		} catch (error) {
			projectStatus.textContent = error?.message || failureMessage;
			projectStatus.setAttribute("data-error", "");
			projectStatus.hidden = false;
		} finally {
			creatingProject = false;
			updateControls();
			if (key && activeProject === key && !chatInput.disabled) chatInput.focus();
		}
	}

	chatImport?.addEventListener("click", () => importFileInput.click());
	importFileInput?.addEventListener("change", () => {
		const file = importFileInput.files[0];
		importFileInput.value = "";
		if (!file || chatImport.disabled) return;
		void addTimelineChat(async () => workspace.importJSON(await file.text(), file.name),
			"Could not import the chat.", { clearFilter: true });
	});

	projectNew.addEventListener("click", () => {
		if (projectNew.disabled) return;
		if (timeline) {
			void addTimelineChat(() => workspace.create(), "Could not create a new chat.");
			return;
		}
		projectForm.reset();
		projectError.hidden = true;
		projectDialog.showModal();
	});
	projectCancel.addEventListener("click", () => projectDialog.close());
	projectDialog.addEventListener("cancel", (event) => {
		if (creatingProject) event.preventDefault();
	});
	projectForm.addEventListener("submit", async (event) => {
		event.preventDefault();
		if (creatingProject || replyBusy() || dictation.busy || !workspace.ready) return;
		const name = projectName.value.trim();
		if (!name || name === "." || name === ".." || /[\\/\u0000-\u001f\u007f]/.test(name)) {
			projectError.textContent = "Enter a folder name without slashes or control characters.";
			projectError.hidden = false;
			projectName.focus();
			return;
		}
		creatingProject = true;
		projectCreate.disabled = true;
		projectCancel.disabled = true;
		projectError.hidden = true;
		updateControls();
		try {
			const path = await workspace.createProject(name);
			await refreshProjects();
			await selectProject(path);
			projectDialog.close();
			if (narrow) showProjects(false, true);
		} catch (error) {
			projectError.textContent = error?.message || "Unable to create the project.";
			projectError.hidden = false;
		} finally {
			creatingProject = false;
			projectCreate.disabled = false;
			projectCancel.disabled = false;
			updateControls();
			if (!projectDialog.open) {
				if (!chatInput.disabled) chatInput.focus({ preventScroll: true });
				else if (narrow) projectToggle.focus();
				else projectRows.get(activeProject)?.focus();
			}
		}
	});

	importPrevious.addEventListener("click", () => {
		const { turns, history } = session;
		if (!activeProject || turns.length || replyBusy() || history.loading || history.readError ||
			history.conflict || !previousConversation.length) return;
		session.importTurns(previousConversation);
		renderConversation();
		session.persist();
		updateControls();
		jumpToLatest();
	});

	document.addEventListener("keydown", (event) => {
		if (event.key === "Escape" && fileDragTarget) clearFileDrag();
		if (timeline && !event.defaultPrevented && !event.altKey && !event.shiftKey &&
			(event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k" && !document.querySelector("dialog[open]")) {
			event.preventDefault();
			showProjects(true);
			historyQuery.focus();
			historyQuery.select();
			return;
		}
		if (event.key === "Escape" && narrow && chat.dataset.projectsOpen === "true" && !projectDialog.open && !chatDeleteDialog?.open &&
			!("showPopover" in HTMLElement.prototype && document.querySelector(":popover-open"))) {
			showProjects(false, true);
			projectToggle.focus();
		}
	});

	async function loadSpeechConfig() {
		const request = ++speechRequest;
		const settings = await workspace.readSpeechSettings().catch(() => undefined);
		if (request !== speechRequest) return;
		if (!settings && speechSettings) dictation.close();
		if (!dictation.busy && !loadingAttachments && speechSettings && (settings?.model !== speechSettings.model || settings?.device !== speechSettings.device)) {
			stt.close();
		}
		speechSettings = settings;
		attachmentInput.accept = settings ? `${documentAccept},${stt.audioAccept}` : documentAccept;
		chatAttach.title = settings ? "Attach images, text, PDF, Office or audio files" : "Attach images, text, PDF or Office files";
		updateControls();
	}

	async function refreshChat() {
		if (session.running) refreshModelAfterReply = true;
		if (!workspace.ready || workspace.wasReset || replyBusy() || creatingProject || changingModel || loadingAttachments ||
			dictation.busy || chatDeleteDialog?.open) return;
		await refreshProjects();
		if (changingModel) return;
		const request = ++speechOutputRequest;
		await Promise.all([loadChatConfig(), loadSpeechConfig(), (async () => {
			const settings = await workspace.readVoiceSettings().catch(() => undefined);
			if (request === speechOutputRequest && !workspace.wasReset) replySpeech.setSettings(settings);
		})()]);
	}
	window.addEventListener("focus", refreshChat);
	const stopWatchingModel = workspace.onModelStatusChange(() => {
		if (session.running) refreshModelAfterReply = true;
		else if (!document.hidden) void refreshChat();
	});
	document.addEventListener("visibilitychange", () => {
		if (!document.hidden) refreshChat();
	});
	window.addEventListener("pagehide", event => {
		pageActive = false;
		disconnectSensor();
		modelCatalog?.controller.abort();
		modelCatalog = undefined;
		hideQueuePreview();
		replySpeech.stop();
		tts.close();
		loadingAttachments?.abort();
		dictation.close();
		stt.close();
		session.persist();
		session.stop("Generation interrupted.");
		if (!event.persisted) {
			session.dispose();
			renderer.dispose();
			stopWatchingModel();
			stopWatchingWorkspace();
		}
		stopWatchingRuns?.();
		stopWatchingRuns = undefined;
	});
	window.addEventListener("beforeunload", event => {
		session.persist();
		if ((session.history.unsaved || session.pendingSave) && !workspace.wasReset && !workspace.recovering()) {
			event.preventDefault(); event.returnValue = "";
		}
	});
	window.addEventListener("pageshow", (event) => {
		pageActive = true;
		if (event.persisted) { connectRunControl(); refreshChat(); }
	});
	const stopWatchingWorkspace = workspace.watchWorkspace({ onReset: resetWorkspace, onRecovery: stopForRecovery, onSpeechChange: loadSpeechConfig });
	function resetWorkspace(cleared) {
		disconnectSensor();
		speechOutputRequest += 1;
		configRequest += 1;
		showModelPreparation();
		replySpeech.setSettings(undefined);
		loadingAttachments?.abort();
		dictation.close();
		stt.close();
		speechSettings = undefined;
		attachmentInput.accept = documentAccept;
		session.stop("Workspace reset.");
		promptQueues.clear();
		if (cleared) {
			projectRequest += 1;
			speechRequest += 1;
			activeProject = undefined;
			projectPath.textContent = chooseItem;
			projectPath.title = "";
			projectRows.clear();
			projectPaths = [];
			projectList.replaceChildren();
			if (timeline) filterChatHistory();
			projectEmpty.hidden = true;
			projectDialog.close();
			chatDeleteDialog?.close();
			session.reset();
			chatLog.replaceChildren();
			restoreDraft();
			showStorageNote("");
			setStatus("Workspace cleared. Reload to start a fresh workspace.");
		} else renderPromptQueue();
	}
	function stopForRecovery() {
		disconnectSensor();
		replySpeech.stop();
		dictation.close();
		session.stop("Workspace recovery started in another page.");
	}

	(async () => {
		try {
			chatPreferences = { ...await workspace.readPreferences(!conversationStore), ...chatPreferences };
			const { profile: requestedProfile, project: requestedProject, task: requestedTask } = workspace.launch || {};
			restoreProjectSidebar();
			await workspace.initialize({ createInitialChat: chatPreferences.project !== null });
			if (!fixedProfile && workspace.listCustomProfiles) {
				for (const name of await workspace.listCustomProfiles()) agentChoice.add(new Option(name, "user:" + name));
			}
			const profile = normalizeAgentProfileId(requestedProfile);
			if ([...agentChoice.options].some(option => option.value === profile)) agentChoice.value = profile;
			await refreshChat();
			if (projectPaths.includes(requestedProject)) await selectProject(requestedProject);
			if (requestedTask != null) {
				const task = await workspace.findTask(requestedTask);
				if (!task || !projectPaths.includes(task.project)) throw new Error("This task or its project is unavailable.");
				await selectProject(task.project);
				if (!fixedProfile) {
					const id = normalizeAgentProfileId(task.profile);
					if (![...agentChoice.options].some(option => option.value === id)) throw new Error("This task’s agent profile is unavailable.");
					agentChoice.value = id;
				}
				activeTask = task;
				chatInput.value = task.prompt; resizeComposer();
				document.getElementById("chat-task").textContent = `Task: ${task.title} · Review the instructions and send to start.`;
				document.getElementById("chat-task").hidden = false;
			}
			if (!activeProject && narrow) showProjects(true);
		} catch (error) {
			if (!currentConfig) chatModel.textContent = "Model unavailable";
			setStatus(error?.message || "The virtual file system is unavailable.", true);
			projectEmpty.textContent = listError;
		}
		updateControls();
	})();

	function chatMarkup(embedded) {
		const tag = embedded ? "div" : "main";
		const heading = embedded ? "h3" : "h2";
		return `
<${tag} id="chat" data-projects-open="true">
	<div id="chat-file-drop" aria-hidden="true" hidden><span>Drop files to attach to the current draft</span></div>
	<aside id="chat-projects" aria-labelledby="chat-projects-title">
		<header>
			<div class="with-info">
				<${heading} id="chat-projects-title">${sidebarTitle}</${heading}>
				${timeline ? '<button class="info-button" type="button" interestfor="timeline-guide" aria-label="About chat history"><span aria-hidden="true">ⓘ</span></button>' : ""}
			</div>
			${timeline ? `<div class="chat-timeline-actions">
				<button id="chat-import-json" type="button" title="Import chat JSON" disabled>Import JSON</button>
				<input id="chat-import-file" type="file" accept=".json,application/json" hidden />
			</div>` : '<button id="chat-project-new" type="button" disabled>New project</button>'}
		</header>
		${timeline ? `<form id="chat-history-search" role="search" aria-label="Search chat history">
			<input id="chat-history-query" type="search" aria-label="Search chat titles and messages" aria-controls="chat-project-list" aria-keyshortcuts="Control+K Meta+K" placeholder="Search chats" />
			<img src="icons/action-edit-find.svg" alt="" />
			<button id="chat-history-clear" type="button" aria-label="Clear chat search" title="Clear chat search" disabled>
				<img src="icons/action-edit-clear.svg" alt="" />
			</button>
		</form>` : ""}
		<div id="chat-projects-scroll">
			<p id="chat-projects-empty">${timeline ? "Loading chats…" : "Loading projects…"}</p>
			<ul id="chat-project-list" aria-label="${sidebarTitle}"></ul>
			${timeline ? '<p id="chat-history-no-matches" role="status" hidden>No matching chats.</p>' : ""}
		</div>
		<p id="chat-project-status" role="status" hidden></p>
	</aside>
	<div id="chat-workbench">
		<header class="chat-header">
			${timeline ? '<button id="chat-project-new" type="button" disabled><span aria-hidden="true">+</span> New Chat</button>' : ""}
			<button id="chat-project-toggle" type="button" aria-expanded="true" aria-controls="chat-projects">${sidebarTitle}</button>
			<span id="chat-project-path">${chooseItem}</span>
			${fixedProfile ? '<span class="chat-label">Agent profile</span>' : '<label class="chat-label" for="chat-agent">Agent profile</label>'}
			<div class="with-info">
				${fixedProfile ? `<span>${fixedName}</span>` : ""}
				<select id="chat-agent" aria-label="Agent profile" data-fit-options${fixedProfile ? " hidden disabled" : ""}>
					${agentProfileDefaults.filter(profile => !fixedProfile || profile.id === fixedProfile)
						.map(profile => `<option value="${profile.id}"${profile.id === initialProfile ? " selected" : ""}>${profile.name}</option>`).join("")}
				</select>
				<button class="info-button" type="button" interestfor="agent-guide" aria-label="About agent profiles"><span aria-hidden="true">ⓘ</span></button>
			</div>
			<div class="info-panel" id="agent-guide" popover="hint" role="region" aria-label="Agent profiles">
				${fixedProfile ? `<p>This chat uses the fixed <b>${fixedName}</b> profile.</p>` :
					'<p>Each reply starts with the selected profile’s instructions and tools. The Workspace profiles are <b>builder</b> for editing, <b>planner</b> for review, and <b>chat</b> for general questions.</p>'}
				<p>Choose tools in <a id="chat-tool-settings" href="robot_profiles.html">Robot Profiles</a>.</p>
			</div>
			<p id="chat-status" data-vfs-open-status role="status">Loading configuration…</p>
			<button id="chat-new" type="button"${timeline ? " hidden" : ""} disabled>New chat</button>
			<p id="chat-model">
				<span id="chat-model-name" aria-live="polite">Loading model…</span>
				<span class="chat-model-controls">
					<select id="chat-model-picker" aria-label="${modelPickerLabel}" disabled><option>Workspace default</option></select>
					<a href="configuration_chat_models.html">Chat Models</a>
				</span>
			</p>
			<p id="chat-model-warning" class="model-required" role="alert" hidden>
				<strong>No model active.</strong> <a href="configuration_chat_models.html">Choose a model in Chat Models</a> to start chatting.
			</p>
			<div id="chat-model-loading" class="model-loading" hidden>
				<progress aria-label="Browser chat model loading"></progress>
				<div class="with-info"><span role="status"></span></div>
			</div>
		</header>
		<p id="chat-task" hidden></p>
		<div class="chat-transcript">
			<form id="chat-search" role="search" aria-label="Search conversation" hidden>
				<label class="chat-label" for="chat-search-input">Find in conversation</label>
				<input id="chat-search-input" type="search" placeholder="Find in conversation" />
				<button id="chat-search-previous" type="button" aria-label="Previous matching turn" title="Previous match">↑</button>
				<button id="chat-search-next" type="button" aria-label="Next matching turn" title="Next match">↓</button>
				<button id="chat-search-close" type="button" aria-label="Close search" title="Close search">×</button>
				<p id="chat-search-status" role="status"></p>
			</form>
			<div id="chat-scroll" role="region" aria-label="Conversation" tabindex="0">
				<div id="chat-empty">
					<div>
						<h2 id="chat-empty-title">${chooseItem}</h2>
						<p id="chat-empty-description">${timeline ? "Ask a question or attach a file." : "A project holds the files for one app. Select a project or create one to start."}</p>
						<button class="info-button" type="button" interestfor="first-change-guide"><span aria-hidden="true">ⓘ</span> Try an example</button>
						<div class="info-panel" id="first-change-guide" popover="hint" role="region" aria-label="Try a first request">
							<strong>Try a first request</strong>
							<p>${timeline ? example : "Choose a project and the builder profile. Ask for one change, such as a camping checklist with a reset button."}</p>
							<button type="button" id="chat-use-example" disabled>Use example prompt</button>
							${showProjectPreview ? "<p>After Chat makes the edit, choose <b>View</b> beside your project to try it.</p>" : ""}
						</div>
						<button id="chat-import" type="button" hidden>Import previous conversation</button>
					</div>
				</div>
				<div id="chat-log"></div>
			</div>
			<button id="chat-latest" type="button" hidden><span aria-hidden="true">↓</span> Latest</button>
			<p id="chat-copy-status" class="chat-copy-status" role="status"></p>
		</div>

		<footer class="chat-footer">
			<section id="chat-queue" aria-labelledby="chat-queue-title" hidden>
				<header>
					<h2 id="chat-queue-title">Queued prompts <span id="chat-queue-count" aria-live="polite"></span></h2>
					<button id="chat-queue-resume" type="button" hidden>Resume queue</button>
				</header>
				<ol></ol>
				<pre id="chat-queue-preview" aria-label="Queued prompt preview" tabindex="0" hidden></pre>
			</section>
			<p id="chat-attachment-destination" hidden></p>
			<ul id="chat-attachments" class="chat-attachments" aria-label="Files attached to the draft" hidden></ul>
			<p id="chat-image-model-notice" role="status" hidden>To send images, choose a vision-capable model in
				<a href="configuration_chat_models.html" target="_blank" rel="noopener">Chat Models</a>.</p>
			<form id="chat-form">
				<div class="with-info">
					<button id="chat-attach" type="button" aria-label="Attach files" title="Attach images, text, PDF or Office files" disabled>
						<img src="icons/status-mail-attachment.svg" alt="" />
					</button>
				</div>
				<input id="chat-attachment-input" type="file"
					accept="image/*,text/*,.txt,.md,.csv,.tsv,.log,.jsonl,.pdf,application/pdf,.xlsx,.docx,.pptx,
						application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,
						application/vnd.openxmlformats-officedocument.wordprocessingml.document,
						application/vnd.openxmlformats-officedocument.presentationml.presentation"
					multiple hidden />
				<label class="chat-label" for="chat-input">Message</label>
				<textarea id="chat-input" name="message" rows="1" placeholder="${timeline ? "Message" : "chat or make app"}" disabled></textarea>
				<div class="chat-composer-actions">
					<button id="chat-record" type="button" aria-label="Record audio" title="Record audio for the prompt" hidden disabled>
						<img src="icons/device-audio-input-microphone.svg" alt="" />
					</button>
					<button id="chat-stop-recording" type="button" aria-label="Stop recording"
						title="Stop recording and transcribe" hidden><span aria-hidden="true"></span></button>
					<button id="chat-send" type="submit" disabled><span>Send</span> <span aria-hidden="true">↑</span></button>
					<button id="chat-expert-panel" type="submit" title="Ask the available experts before the selected agent responds" hidden disabled>Expert Panel</button>
					<button id="chat-stop" type="button" aria-label="Stop" hidden><span>Stop</span> <span aria-hidden="true">■</span></button>
				</div>
			</form>
			<div id="chat-microphone" class="dictation-microphone" hidden>
				<label hidden>Microphone level <meter min="-60" max="0" value="-60"></meter></label>
				<button type="button" hidden>Release microphone</button>
			</div>
			<p id="chat-attachment-status" role="status" hidden></p>
			<div id="chat-attachment-progress" hidden>
				<progress aria-label="Audio transcription progress"></progress>
				<button id="chat-attachment-cancel" type="button">Cancel</button>
			</div>
			<div class="chat-shortcut"><span id="chat-prompt-shortcut">Enter to send · Shift + Enter for a new line</span>
				<div class="chat-conversation-tools">
					<div class="chat-sensor-source" hidden>
						<label for="chat-sensor">Sensor input</label>
						<select id="chat-sensor"><option value="">Off</option></select>
					</div>
					<button id="chat-search-toggle" type="button" aria-expanded="false" aria-controls="chat-search" disabled>Find in chat</button>
					${notebook ? '<button id="chat-create-notebook" type="button" disabled>Create Notebook Entry</button>' : ""}
					<button id="chat-export-markdown" type="button" aria-label="Export conversation as Markdown" disabled>Export Markdown</button>
					<button id="chat-export" type="button" aria-label="Export conversation as JSON" disabled>Export JSON</button>
				</div>
			</div>
			<p id="chat-storage" role="status" hidden></p>
		</footer>
	</div>
</${tag}>
<dialog id="chat-project-dialog" aria-labelledby="chat-project-dialog-title">
	<form id="chat-project-form">
		<h2 id="chat-project-dialog-title">New project</h2>
		<label for="chat-project-name">Project name</label>
		<input id="chat-project-name" name="name" type="text" required autocomplete="off" />
		<p id="chat-project-error" role="alert" hidden></p>
		<div>
			<button id="chat-project-cancel" type="button">Cancel</button>
			<button id="chat-project-create" type="submit">Create project</button>
		</div>
	</form>
</dialog>
${timeline ? `<dialog id="chat-delete-dialog" aria-labelledby="chat-delete-title" aria-describedby="chat-delete-description">
	<form>
		<h2 id="chat-delete-title">Delete chat?</h2>
		<p id="chat-delete-description">Permanently delete <strong></strong> and its messages?</p>
		<p role="alert" hidden></p>
		<div>
			<button id="chat-delete-cancel" type="button" autofocus>Cancel</button>
			<button type="submit">Delete chat</button>
		</div>
	</form>
</dialog>` : ""}
<dialog id="chat-new-dialog" aria-labelledby="chat-new-title">
	<form method="dialog">
		<h2 id="chat-new-title">Start a new chat?</h2>
		<p>This clears the conversation and queued prompts for the current project.</p>
		<div>
			<button type="submit" value="cancel">Cancel</button>
			<button type="submit" value="clear">Start new chat</button>
		</div>
	</form>
</dialog>
<dialog id="chat-retry-dialog" aria-labelledby="chat-retry-title">
	<form>
		<h2 id="chat-retry-title">Edit and retry prompt</h2>
		<p>This replaces the selected reply and removes later messages from the conversation.</p>
		<label for="chat-retry-input">Prompt</label>
		<textarea id="chat-retry-input" rows="5" required></textarea>
		<p id="chat-retry-error" role="alert" hidden></p>
		<div>
			<button type="button" value="cancel">Cancel</button>
			<button type="submit">Retry</button>
		</div>
	</form>
</dialog>
<dialog id="chat-copy-dialog" aria-labelledby="chat-copy-title">
	<form method="dialog">
		<h2 id="chat-copy-title">Copy reply</h2>
		<label for="chat-copy-reply-input">Reply source</label>
		<textarea id="chat-copy-reply-input" rows="8" readonly></textarea>
		<div><button type="submit">Close</button></div>
	</form>
</dialog>
`;
	}

	function createReplySpeech() {
		let settings;
		let playback;

		function render(row, playing) {
			const button = row.querySelector("button");
			const label = playing ? "Stop reading" : "Read answer aloud";
			button.setAttribute("aria-label", label);
			button.title = label;
			button.firstElementChild.src = playing ? "icons/action-media-playback-stop.svg" : "icons/status-audio-volume-medium.svg";
		}

		function message(row, text = "", error = false) {
			const status = row.querySelector("[role=status]");
			status.textContent = text;
			status.toggleAttribute("data-error", error);
		}

		function stop() {
			if (!playback) return;
			const { row, controller } = playback;
			playback = undefined;
			controller.abort();
			render(row, false);
			message(row);
		}

		async function say(row, replies) {
			if (playback?.row === row) { stop(); return; }
			if (!settings || row.hidden) return;
			stop();
			const selected = settings;
			const text = Array.from(replies.querySelectorAll(".chat-round"), round => round.innerText).join("\n\n").trim();
			if (!text) return;
			const session = playback = { row, controller: new AbortController() };
			const { signal } = session.controller;
			render(row, true);
			try {
				await workspace.playSpeech(selected, text, signal, label => message(row, label));
				if (!signal.aborted) message(row);
			} catch (error) {
				if (!signal.aborted) message(row, error?.message || "Could not read this reply aloud.", true);
			} finally {
				if (playback === session) {
					playback = undefined;
					render(row, false);
				}
			}
		}

		function create(replies) {
			const row = document.createElement("div");
			row.className = "chat-speech";
			row.hidden = true;
			const button = document.createElement("button");
			button.type = "button";
			const image = document.createElement("img");
			image.alt = "";
			button.append(image);
			const status = document.createElement("span");
			status.setAttribute("role", "status");
			row.append(button, status);
			render(row, false);
			button.addEventListener("click", () => say(row, replies));
			return row;
		}

		function update(row, turn) {
			const readable = turn.state !== "streaming" && turn.messages.some(item => item.role === "assistant" && item.content?.trim());
			row.toggleAttribute("data-readable", readable);
			row.hidden = !settings || !readable;
		}

		function setSettings(next) {
			const engineChanged = settings?.provider !== next?.provider || settings?.device !== next?.device;
			if (!next || engineChanged || settings?.language !== next.language || settings?.voice !== next.voice ||
				settings?.endpoint !== next.endpoint || settings?.model !== next.model || settings?.keyRequired !== next.keyRequired) {
				stop();
			}
			if (!next || engineChanged) tts.close();
			settings = next;
			for (const row of chatLog.querySelectorAll(".chat-speech")) row.hidden = !settings || !row.hasAttribute("data-readable");
		}

		return { create, update, setSettings, stop };
	}
}
