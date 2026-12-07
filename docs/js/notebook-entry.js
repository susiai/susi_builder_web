"use strict";

const notebookEntry = (() => {
	const root = "/Library/Notebook/";
	const pendingKey = "webstation.notebook.pending";
	const requestPath = id => "/.webstation/notebook-requests/" + id + ".json";

	// Keep large conversations out of URL and session storage. Only this tab gets
	// the ticket and model selection. The destination consumes the snapshot once.
	async function open(vfs, messages, config, sourceChat) {
		const attempt = sourceChat && await globalThis.questJournal?.captureAttempt();
		const previous = JSON.parse(sessionStorage.getItem(pendingKey));
		if (previous && /^[a-f0-9]{32}$/.test(previous.id)) await vfs.rm(requestPath(previous.id));
		const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, "0")).join("");
		const path = requestPath(id);
		await vfs.put(path, JSON.stringify(messages), { exclusive: true });
		try {
			sessionStorage.setItem(pendingKey, JSON.stringify({ id, sourceChat, attempt, timestamp: chatTimestamp(), useWorker: Boolean(config.workers), options: llmClient.requestOptions(config) }));
			location.assign("library_notebook.html?create=" + id);
		} catch (error) {
			await vfs.rm(path);
			throw error;
		}
	}

	async function takeRequest(vfs, id) {
		const ticket = JSON.parse(sessionStorage.getItem(pendingKey));
		const expired = "This request has already been opened or has expired. Choose Create Notebook Entry in the conversation to start again.";
		if (!/^[a-f0-9]{32}$/.test(id) || ticket?.id !== id) throw new Error(expired);
		const path = requestPath(id);
		let messages;
		await vfs.update(path, source => {
			if (!source) throw new Error(expired);
			messages = JSON.parse(source);
			return "";
		});
		sessionStorage.removeItem(pendingKey);
		await vfs.rm(path);
		return { ...ticket, messages };
	}

	function filenameStem(title) {
		return Array.from((title || "").normalize("NFC").replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/gu, " ")
			.replace(/\s+/gu, " ").trim().replace(/\.md$/iu, "").replace(/^[.#\s]+|[.\s]+$/gu, "")).slice(0, 100).join("");
	}

	async function withAvailableName(stem, write) {
		for (let copy = 1; ; copy++) {
			const name = stem + (copy === 1 ? "" : ` (${copy})`) + ".md";
			try {
				await write(root + name);
				return name;
			} catch (error) {
				if (error.code !== "EEXIST" && error.code !== "EISDIR") throw error;
			}
		}
	}

	function selectSavedFile(name, finished = false) {
		const url = "?" + new URLSearchParams({ chapter: name });
		try { history.replaceState(null, "", url); }
		catch (error) {
			// Some browsers require a real navigation to change the query on file URLs.
			if (error.name !== "SecurityError") throw error;
			if (finished) location.replace(url);
		}
	}

	async function create(vfs, id) {
		const { timestamp, options, messages, sourceChat, attempt, useWorker } = await takeRequest(vfs, id);
		const draft = document.getElementById("notebook-draft");
		const field = document.getElementById("notebook-text");
		const status = document.getElementById("notebook-progress");
		document.getElementById("notebook-filename").textContent = timestamp + ".md";
		draft.hidden = false;
		const lifetime = new AbortController();
		const { signal } = lifetime;
		const stop = () => lifetime.abort();
		window.addEventListener("pagehide", stop, { once: true });
		vfs.addEventListener("reset", stop);
		try {
			await loadBuilderScripts("llm-client.js", "llm.js", "chat-services.js", "workspace-config-store.js");
			const saved = await readBuilderModelConfig();
			const selection = options.provider === "browser"
				? { chatProvider: "browser", chatLocalPrimary: options.model, chatLocalWebGL2: options.webgl2Model, chatLocalFallback: options.fallbackModel }
				: { chatProvider: "api", apihost: options.baseUrl, model: options.model };
			Object.assign(options, llmClient.requestOptions(useWorker ? saved : { ...saved, ...selection }));
			const client = llmClient.create({ readApiKey: readLLMApiKey });
			const { message, finishReason } = await client.streamChat({ ...options, messages, signal,
				onStatus: text => { status.textContent = text; },
				onRestart: () => { field.value = ""; },
				onToken(text) {
					const atEnd = field.scrollHeight - field.scrollTop - field.clientHeight <= 2;
					const end = field.textLength;
					field.setRangeText(text, end, end, "preserve");
					if (atEnd) field.scrollTop = field.scrollHeight;
				}
			});
			const value = message.content;
			if (!value?.trim() || message.tool_calls?.length) throw new Error("The model did not return a notebook document.");
			field.value = value;
			signal.throwIfAborted();
			const activation = new LibraryFileActivation(vfs, root);
			let name = await withAvailableName(timestamp, path => activation.createFile(path, value, { enabled: true }));
			selectSavedFile(name);
			status.textContent = "Entry saved. Generating its filename…";
			let notice = "";
			try {
				const definition = await readBuilderAgentDefinition("chat-title");
				const title = await requestChatTitle(client, options, definition, messages.at(-1).content, value, signal);
				const stem = filenameStem(title);
				if (!stem) throw new Error("The model returned an empty filename.");
				if (name !== stem + ".md") name = await withAvailableName(stem, path => vfs.mv(root + name, path, { overwrite: false }));
			} catch (error) {
				signal.throwIfAborted();
				notice = "The entry kept its timestamp filename. " + (error.message || error);
			}
			await globalThis.questJournal?.reportAttempt(attempt, "notebook-saved", { chat: sourceChat, file: root + name });
			selectSavedFile(name, true);
			if (finishReason === "length") notice += " The model reached its output limit.";
			draft.hidden = true;
			return { path: name, notice: notice.trim() };
		} finally {
			window.removeEventListener("pagehide", stop);
			vfs.removeEventListener("reset", stop);
			status.textContent = "";
		}
	}

	return { open, create };
})();
