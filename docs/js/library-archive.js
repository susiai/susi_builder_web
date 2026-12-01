"use strict";

(() => {
	const root = "/Library/Archive/";
	const topic = document.getElementById("archive-topic");
	const form = document.getElementById("archive-create");
	const nameInput = document.getElementById("topic-name");
	const drop = document.getElementById("archive-drop");
	const picker = document.getElementById("archive-files");
	const activate = document.getElementById("archive-activate");
	const status = document.getElementById("archive-status");
	const errors = document.getElementById("archive-errors");
	const heading = document.getElementById("archive-folder");
	const empty = document.getElementById("archive-empty");
	const list = document.getElementById("archive-documents");
	const order = new Intl.Collator(undefined, { numeric: true });
	const topics = new Map();
	let workspace;
	let activation;
	let busy = true;

	function setBusy(value) {
		busy = value;
		topic.disabled = busy || !topics.size;
		drop.disabled = busy || !topic.value;
		activate.disabled = busy;
		nameInput.disabled = busy;
		form.querySelector("button").disabled = busy;
	}

	function clearFeedback() {
		status.textContent = "";
		errors.replaceChildren();
		errors.hidden = true;
	}

	function showFiles() {
		const files = topics.get(topic.value) || [];
		heading.textContent = topic.value ? root + topic.value + "/" : "Topic files";
		empty.textContent = topic.value ? "This topic has no documents yet." : "Create a topic to start your archive.";
		empty.hidden = files.length > 0;
		list.replaceChildren();
		for (const file of files) {
			const link = document.createElement("a");
			link.textContent = file;
			link.href = "library_editor.html?" + new URLSearchParams({ file: root + topic.value + "/" + file });
			const row = document.createElement("li");
			row.append(link);
			list.append(row);
		}
	}

	async function refresh(selected = topic.value) {
		// List keys only. Document contents can be large and are needed only when opened.
		const paths = await workspace.ls(root);
		topics.clear();
		for (const path of paths.sort(order.compare)) {
			const slash = path.indexOf("/");
			if (slash < 1) continue;
			const folder = path.slice(0, slash);
			if (!topics.has(folder)) topics.set(folder, []);
			if (!path.endsWith("/")) topics.get(folder).push(path.slice(slash + 1));
		}
		topic.replaceChildren();
		for (const folder of topics.keys()) topic.add(new Option(folder, folder));
		if (!topics.size) topic.add(new Option("No topics yet", ""));
		if (topics.has(selected)) topic.value = selected;
		showFiles();
	}

	const validName = name => !!name && name !== "." && name !== ".." && !/[/\\\x00-\x1f\x7f]/.test(name);

	form.addEventListener("submit", async event => {
		event.preventDefault();
		if (busy) return;
		clearFeedback();
		const name = nameInput.value.trim();
		if (!validName(name)) {
			status.textContent = "Enter a single folder name, such as Product manuals.";
			nameInput.focus();
			return;
		}
		setBusy(true);
		try {
			await workspace.addFolderTree(name, [], { parent: root, exclusive: true });
			await refresh(name);
			nameInput.value = "";
			status.textContent = "Created topic “" + name + "”.";
		} catch (error) {
			status.textContent = error.code === "EEXIST" ? "That name is already in use." : "Could not create the topic. " + error.message;
		} finally { setBusy(false); }
	});

	async function extract(file) {
		if (!validName(file.name)) throw new Error("Invalid filename.");
		const mime = file.type.split(";", 1)[0].toLowerCase();
		const format = documentAttachments.findFormat(mime, file.name);
		if (format) {
			const stem = file.name.replace(/\.[^.]+$/, "") || file.name;
			return { name: stem + ".md", text: await documentAttachments.read(file, format) };
		}
		const textType = mime.startsWith("text/") || /\.(?:txt|md|markdown|csv|tsv|log|jsonl?|ya?ml|xml)$/i.test(file.name)
			|| /^application\/(?:[\w.+-]+\+)?(?:json|xml)$/.test(mime);
		if (!textType && (mime && mime !== "application/octet-stream" || /\.(?:doc|ppt|xls)$/i.test(file.name))) {
			throw new Error("Unsupported format. Export the document as text, PDF, DOCX, PPTX, or XLSX.");
		}
		let text;
		try { text = await documentAttachments.decodeText(file); }
		catch { throw new Error("Could not decode the file as text. Check the encoding or export it as UTF-8."); }
		if (!textType && /[\x00-\x08\x0e-\x1f\x7f]/.test(text)) throw new Error("Unsupported binary file.");
		return { name: file.name, text };
	}

	async function save(folder, { name, text }, enabled) {
		const dot = name.lastIndexOf(".");
		const stem = dot > 0 ? name.slice(0, dot) : name;
		const extension = name.slice(stem.length);
		for (let copy = 1; ; copy++) {
			const filename = copy === 1 ? name : stem + " (" + copy + ")" + extension;
			try {
				await activation.createFile(folder + filename, text, { enabled });
				return;
			} catch (error) {
				if (error.code !== "EEXIST" && error.code !== "EISDIR") throw error;
			}
		}
	}

	async function upload(files) {
		if (busy || !topic.value || !files.length) return;
		const destination = topic.value;
		const enabled = activate.checked;
		setBusy(true);
		clearFeedback();
		let saved = 0;
		try {
			for (const file of files) {
				status.textContent = "Reading " + file.name + "…";
				try {
					await save(root + destination + "/", await extract(file), enabled);
					saved++;
				} catch (error) {
					const row = document.createElement("li");
					row.textContent = file.name + " — " + error.message;
					errors.hidden = false;
					errors.append(row);
				}
			}
			status.textContent = "Saved " + saved + " of " + files.length + " to “" + destination + "”.";
			await refresh(destination);
		} catch (error) {
			status.textContent += " Could not refresh the file list. " + error.message;
		} finally { setBusy(false); }
	}

	topic.addEventListener("change", () => { clearFeedback(); showFiles(); });
	drop.addEventListener("click", () => picker.click());
	picker.addEventListener("change", () => {
		const files = Array.from(picker.files);
		picker.value = "";
		void upload(files);
	});
	// Keep dropped files in Builder even when they miss the target or it is busy.
	for (const type of ["dragover", "drop"]) {
		document.addEventListener(type, event => {
			if (!event.dataTransfer.types.includes("Files")) return;
			event.preventDefault();
			const overDrop = drop.contains(event.target) && !drop.disabled;
			drop.classList.toggle("is-dragging", type === "dragover" && overDrop);
			if (type === "dragover") event.dataTransfer.dropEffect = overDrop ? "copy" : "none";
			if (type === "drop" && overDrop) void upload(Array.from(event.dataTransfer.files));
		});
	}
	drop.addEventListener("dragleave", () => drop.classList.remove("is-dragging"));

	async function openArchive() {
		try {
			workspace = await window.vfsReady;
			activation = new LibraryFileActivation(workspace, root);
			await refresh();
			clearFeedback();
			setBusy(false);
		} catch (error) {
			status.textContent = "Could not open the archive. " + error.message;
		}
	}
	openArchive();
})();
