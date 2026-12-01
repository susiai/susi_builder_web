"use strict";

const ManualViewer = (() => {
	const root = "/Library/Manual/";
	let markdown;

	function readChapter(path, source) {
		if (typeof source !== "string") return null;
		markdown ??= window.markdownit({ html: false }).disable("image");
		const tokens = markdown.parse(source, {});
		const firstHeading = tokens.findIndex(token => token.type === "heading_open");
		const heading = firstHeading === -1 ? [] : tokens[firstHeading + 1].children;
		const title = heading.map(token => token.type === "softbreak" ? " " : token.content).join("").trim();
		return { path, title, tokens };
	}

	function setChapterLink(link, path, page = "") {
		link.href = page + "?" + new URLSearchParams({ chapter: path });
		link.dataset.chapter = path;
	}

	function prepareLinks(content, path, { resolveChapter, chapterExists, chapterPage }) {
		// Resolve chapter links independently of the Builder installation's URL.
		const base = "https://manual.invalid/" + path.split("/").map(encodeURIComponent).join("/");
		for (const link of content.querySelectorAll("a[href]")) {
			const href = link.getAttribute("href");
			if (href.startsWith("#")) continue;
			try {
				const url = new URL(href, base);
				if (url.origin === "https://manual.invalid") {
					const relative = decodeURIComponent(url.pathname.slice(1));
					const target = resolveChapter?.(relative) ?? relative;
					if (/\.md$/i.test(target) && (!chapterExists || chapterExists(target))) setChapterLink(link, target, chapterPage);
					else link.removeAttribute("href");
				} else if (url.origin === "https://susi.ai" && /^\/(?:[\w-]+\.html)?$/.test(url.pathname)) {
					// Use the reader's Builder installation, including when opened from disk.
					link.href = manualPageFilename(url.pathname.slice(1) || "index.html") + url.search + url.hash;
				}
			} catch { link.removeAttribute("href"); }
		}
	}

	function renderChapter(reader, chapter, { embedded = false, resolveChapter, chapterExists, chapterPage } = {}) {
		const tokens = embedded ? chapter.tokens.map(token => {
			if (token.type !== "heading_open" && token.type !== "heading_close") return token;
			return { ...token, tag: "h" + Math.min(Number(token.tag[1]) + 1, 6) };
		}) : chapter.tokens;
		const page = document.createElement("template");
		page.innerHTML = markdown.renderer.render(tokens, markdown.options, {});
		prepareLinks(page.content, chapter.path, { resolveChapter, chapterExists, chapterPage });
		for (const table of page.content.querySelectorAll("table")) {
			const scroller = document.createElement("div");
			scroller.className = "manual-table-scroll";
			table.replaceWith(scroller);
			scroller.append(table);
		}
		reader.replaceChildren(page.content);
		reader.hidden = false;
	}

	async function openStandalone(reader) {
		const status = document.getElementById("manual-status");
		try {
			const vfs = await window.vfsReady;
			const path = reader.dataset.manualSource;
			const chapter = readChapter(path, await vfs.get(root + path));
			if (!chapter?.title) throw new Error("This file needs a Markdown heading.");
			renderChapter(reader, chapter, { resolveChapter: manualChapterPath, chapterPage: "library_manual.html" });
			const title = document.getElementById("manual-title");
			const heading = reader.firstElementChild;
			if (title && heading?.matches("h1, h2, h3, h4, h5, h6")) {
				title.replaceChildren(...heading.childNodes);
				heading.remove();
			}
			status.hidden = true;
		} catch (error) {
			status.textContent = "Could not open this manual chapter. " + (error.message || error);
		}
	}

	const standalone = document.querySelector("[data-manual-source]");
	if (standalone) openStandalone(standalone);

	return { readChapter, setChapterLink, renderChapter };
})();
