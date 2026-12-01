"use strict";

const openLibrary = (() => {
	const orderedName = /^\d{2,}-(.+)$/;
	const order = new Intl.Collator("en", { numeric: true });

	function nameLabel(name) {
		return name.replace(orderedName, "$1").replace(/[-_]+/g, " ");
	}

	function readChapters(entries, ordered) {
		const root = { children: new Map() };
		const chapters = new Map();
		for (const { path, value } of entries) {
			const folders = path.split("/");
			const filename = folders.pop();
			const sectionIndex = folders.length > 0 && filename === "index.md";
			if (!/\.md$/i.test(filename)) continue;
			if (ordered && ((!sectionIndex && !orderedName.test(filename)) || !folders.every(name => orderedName.test(name)))) continue;

			const chapter = ManualViewer.readChapter(path, value);
			if (!chapter || (ordered && !chapter.title)) continue;
			chapter.title ||= nameLabel(filename.slice(0, -3));

			let section = root;
			for (const folder of folders) {
				if (!section.children.has(folder)) {
					section.children.set(folder, { title: nameLabel(folder), children: new Map() });
				}
				section = section.children.get(folder);
			}
			chapters.set(path, chapter);
			if (sectionIndex) section.chapter = chapter;
			else section.children.set(filename, { chapter });
		}
		return { root, chapters };
	}

	function chapterList(section, links) {
		const list = document.createElement("ul");
		const names = [...section.children.keys()].sort(order.compare);
		for (const name of names) {
			const child = section.children.get(name);
			const row = document.createElement("li");
			const label = document.createElement(child.chapter ? "a" : "span");
			label.textContent = child.chapter?.title ?? child.title;
			if (child.chapter) {
				ManualViewer.setChapterLink(label, child.chapter.path);
				links.set(child.chapter.path, label);
			}
			row.append(label);
			if (child.children?.size) row.append(chapterList(child, links));
			list.append(row);
		}
		return list;
	}

	return async function ({ createEntry, editorLink } = {}) {
		const layout = document.getElementById("layout");
		const { libraryRoot, itemName } = layout.dataset;
		const status = document.getElementById("manual-status");
		const reader = document.getElementById("manual-chapter");
		const sidebar = document.getElementById("manual-chapter-list");
		const request = createEntry && new URL(location.href).searchParams.get("create");
		try {
			const vfs = await window.vfsReady;
			const ordered = layout.hasAttribute("data-ordered-chapters");
			const entries = await vfs.readFolderTree(libraryRoot);
			// A workspace may already have both copies. Keep the older file in the VFS
			// and show the chapter with the current name in the navigation.
			const paths = new Set(entries.map(({ path }) => path));
			const visible = ordered ? entries.filter(({ path }) => {
				const renamed = manualChapterPath(path);
				return !isRetiredManualChapter(path) && (renamed === path || !paths.has(renamed));
			}) : entries;
			let { root, chapters } = readChapters(visible, ordered);
			let created;
			if (request) {
				sidebar.replaceChildren(chapterList(root, new Map()));
				status.hidden = true;
				created = await createEntry(vfs, request);
				({ root, chapters } = readChapters(await vfs.readFolderTree(libraryRoot), ordered));
			}
			if (!chapters.size) {
				status.textContent = status.dataset.emptyMessage;
				return;
			}

			const links = new Map();
			sidebar.replaceChildren(chapterList(root, links));
			const first = links.keys().next().value;
			const resolveChapter = path => {
				const renamed = ordered ? manualChapterPath(path) : path;
				return chapters.has(renamed) ? renamed : path;
			};
			const viewerOptions = { embedded: true, resolveChapter, chapterExists: path => chapters.has(path) };
			let active;
			function showChapter() {
				const requested = resolveChapter(new URL(location.href).searchParams.get("chapter"));
				const chapter = chapters.get(requested) ?? chapters.get(first);
				status.textContent = requested && !chapters.has(requested) ? `That ${itemName} is unavailable. Showing the first ${itemName}.` : "";
				if (created?.notice && requested === created.path) status.textContent = created.notice;
				status.hidden = !status.textContent;
				if (chapter.path === active) return;
				ManualViewer.renderChapter(reader, chapter, viewerOptions);
				links.get(active)?.removeAttribute("aria-current");
				active = chapter.path;
				if (editorLink) {
					editorLink.href = "library_editor.html?" + new URLSearchParams({ file: libraryRoot + active });
					editorLink.hidden = false;
				}
				links.get(active).setAttribute("aria-current", "page");
			}

			layout.addEventListener("click", event => {
				const link = event.target.closest("a[data-chapter]");
				if (!link || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
				event.preventDefault();
				if (link.href !== location.href) {
					try { history.pushState(null, "", link.href); }
					catch { location.assign(link.href); return; }
					showChapter();
				}
				reader.focus({ preventScroll: true });
				reader.scrollIntoView({ block: "start" });
			});
			window.addEventListener("popstate", showChapter);
			showChapter();
		} catch (error) {
			status.hidden = false;
			status.textContent = (request ? "Could not create the notebook entry. " : "Could not open this part of the Library. ") + (error.message || error);
		}
	};
})();
