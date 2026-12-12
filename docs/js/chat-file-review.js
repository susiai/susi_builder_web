"use strict";

// Compare project files around the agent's local write operations.
function createChatFileReview(vfs, project) {
	const maxFiles = 80;
	const maxText = 64 * 1024;
	const maxPatch = 96 * 1024;
	const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
	const changes = new Map();
	const unavailable = Symbol("file unavailable");
	let partial = false;

	async function read(path) {
		try {
			const { size, mode, mtime, isDirectory } = await vfs.fileSystem.stat(path);
			if (isDirectory) return null;
			const stamp = +mtime;
			if (size > maxText) return { size, mode, stamp };
			const file = await vfs.fileSystem.readFile(path);
			return { size: file.bytes.length, mode, stamp: file.mtime, bytes: file.bytes };
		} catch (error) {
			if (error?.code === "ENOENT" || error === "Key not found") return null;
			partial = true;
			return unavailable;
		}
	}

	function equal(before, after) {
		if (before === after) return true;
		if (!before || !after || before.size !== after.size || before.mode !== after.mode) return false;
		return before.bytes && after.bytes ? before.bytes.every((byte, index) => byte === after.bytes[index]) :
			before.stamp === after.stamp;
	}

	function record(path, before, after) {
		if (before === unavailable || after === unavailable || equal(before, after)) return;
		const first = changes.get(path);
		if (first === null) return;
		if (first && !equal(first.after, before)) {
			// A different writer edited this file between two operations. Combining
			// the patches would include their work in the agent's diff.
			changes.set(path, null);
			partial = true;
			return;
		}
		const original = first ? first.before : before;
		if (equal(original, after)) changes.delete(path);
		else if (first || changes.size < maxFiles) changes.set(path, { before: original, after });
		else partial = true;
	}

	function acceptCommitted(batch) {
		if (batch.partial) partial = true;
		for (const { path, before, after } of batch.files) {
			if (path.startsWith(project)) record(path, before, after);
		}
	}

	async function track(paths, operation) {
		const before = await Promise.all(paths.map(read));
		try { return await operation(); }
		finally {
			const after = await Promise.all(paths.map(read));
			paths.forEach((path, index) => record(path, before[index], after[index]));
		}
	}

	async function projectSnapshot() {
		try {
			const entries = (await vfs.ls(project)).filter(path => !path.endsWith("/"));
			if (entries.length > 500) throw new Error("Too many files to compare this script run.");
			const files = new Map();
			for (let offset = 0; offset < entries.length; offset += 12) {
				const batch = entries.slice(offset, offset + 12).map(path => project + path);
				const values = await Promise.all(batch.map(read));
				batch.forEach((path, index) => files.set(path, values[index]));
			}
			return files;
		} catch {
			partial = true;
			return null;
		}
	}

	async function trackProject(operation) {
		const before = await projectSnapshot();
		try { return await operation(); }
		finally {
			const after = before && await projectSnapshot();
			if (after) {
				const paths = new Set([...before.keys(), ...after.keys()]);
				for (const path of paths) record(path, before.get(path) ?? null, after.get(path) ?? null);
			}
		}
	}

	function text(file) {
		if (!file) return "";
		if (!file.bytes || file.bytes.includes(0)) return;
		try { return decoder.decode(file.bytes); } catch { /* Keep binary files in the summary without a text patch. */ }
	}

	async function summarize() {
		if (!changes.size && !partial) return;
		if (changes.size && typeof Diff === "undefined") {
			try { await loadBuilderScript("vendor/diff-8.0.4.min.js"); }
			catch { /* File names and actions remain available when the diff library cannot load. */ }
		}
		let available = maxPatch;
		const files = [...changes].filter(([, change]) => change).sort(([left], [right]) => left.localeCompare(right)).map(([path, { before, after }]) => {
			const relative = path.slice(project.length);
			const entry = { path: relative, kind: !before ? "Added" : !after ? "Deleted" : "Modified" };
			const oldText = text(before), newText = text(after);
			if (typeof Diff !== "undefined" && available > 0 && oldText !== undefined && newText !== undefined && oldText !== newText) {
				try {
					const patch = Diff.createTwoFilesPatch(before ? "a/" + relative : "/dev/null", after ? "b/" + relative : "/dev/null",
						oldText, newText, undefined, undefined, { context: 3, timeout: 100, maxEditLength: 2048 });
					if (patch && patch.length <= available) {
						entry.patch = patch;
						available -= patch.length;
					}
				} catch { /* Keep the change listed even when its patch is unavailable. */ }
			}
			return entry;
		});
		return { files, partial };
	}

	return { track, trackProject, acceptCommitted, summarize };
}

function projectReviewLink(project, file) {
	if (!project || file.kind === "Deleted") return;
	try {
		const path = createVfsProjectPathResolver(project).filePath(file.path);
		return "app_build_codestudio.html?" + new URLSearchParams({ file: path });
	} catch { /* A stored path can still be displayed when it cannot be opened. */ }
}

function renderProjectFileReview(host, review, project) {
	host.replaceChildren();
	host.hidden = !ConversationStore.validFileReview(review);
	if (host.hidden) return;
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
		const href = projectReviewLink(project, file);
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
	if (partial || files.some(file => !file.patch)) {
		const note = document.createElement("p");
		note.textContent = [partial && "Some project files could not be compared.",
			files.some(file => !file.patch) && "Text diffs may be unavailable for binary files or large changes."].filter(Boolean).join(" ");
		details.append(note);
	}
	host.append(details);
}
