"use strict";

globalThis.searchLibraryDocuments = (() => {
	const decoder = new TextDecoder("utf-8", { fatal: true });
	const normalize = text => text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
	const shelfNames = new Set(["Manual", "Notebook", "Archive"]);

	// Overlap passages so a match near a boundary still has context on both sides.
	function bestPassage(text, terms) {
		let score = -1;
		let excerpt = "";
		for (let start = 0; start < text.length; start += 1000) {
			const passage = text.slice(start, start + 1400);
			const folded = normalize(passage);
			const hits = terms.filter(term => folded.includes(term)).length;
			if (hits > score) {
				score = hits;
				excerpt = passage.trim();
				if (hits === terms.length) break;
			}
			if (start + 1400 >= text.length) break;
		}
		return { score: Math.max(0, score), excerpt };
	}

	async function passages(vfs, root, paths, terms, markdownOnly, signal) {
		const matches = [];
		for (const path of paths) {
			signal?.throwIfAborted();
			const markdown = /\.md$/iu.test(path);
			if (!markdown && markdownOnly) continue;
			let text;
			try {
				const { bytes } = await vfs.fileSystem.readFile(path);
				text = decoder.decode(bytes);
			} catch (error) {
				if (error.code === "ENOENT" || error instanceof TypeError) continue;
				throw error;
			}
			if (/[\x00-\x08\x0e-\x1f]/u.test(text)) continue;
			const heading = markdown && /^ {0,3}#{1,6}[ \t]+([^\r\n]+)/m.exec(text);
			const title = (heading ? heading[1].trim() : path.split("/").at(-1)).slice(0, 160);
			const label = normalize(title + " " + path.slice(root.length));
			const { score, excerpt } = bestPassage(text, terms);
			const rank = score + 2 * terms.filter(term => label.includes(term)).length;
			if (rank) matches.push({ rank, path, title, excerpt });
		}

		return matches;
	}

	function searchTerms(query) {
		if (typeof query !== "string" || query.length > 200) throw new Error("Enter a search query of up to 200 characters.");
		const terms = [...new Set(normalize(query).match(/[\p{L}\p{N}]+/gu) || [])];
		if (!terms.length) throw new Error("Enter at least one search term.");
		return terms;
	}

	function ranked(query, matches) {
		matches.sort((a, b) => b.rank - a.rank || a.path.localeCompare(b.path));
		return { query, total: matches.length, matches: matches.slice(0, 3).map(({ path, title, excerpt }) => ({ path, title, excerpt })) };
	}

	async function searchLibraryDocuments(vfs, shelf, args, signal) {
		const { query, topic } = args;
		if (shelf === "Skills") {
			if (typeof SkillLibrary === "undefined") await loadBuilderScript("skills.js");
			return new SkillLibrary(vfs).search(query, signal, bestPassage);
		}
		if (!shelfNames.has(shelf)) throw new Error("Unknown Library shelf.");
		if (Object.keys(args).some(key => key !== "query" && !(shelf === "Archive" && key === "topic"))) {
			throw new Error("Unknown Library search argument.");
		}
		const terms = searchTerms(query);
		if (topic !== undefined && (typeof topic !== "string" || !topic.trim() || topic === "." || topic === ".." ||
			/[/\\\x00-\x1f\x7f]/u.test(topic))) throw new Error("Choose one Archive topic folder.");

		signal?.throwIfAborted();
		const root = "/Library/" + shelf + "/";
		const activation = new LibraryFileActivation(vfs, root);
		const enabled = await activation.readEnabled();
		const paths = [...enabled].filter(path => !topic || path.startsWith(root + topic + "/"));
		const matches = await passages(vfs, root, paths, terms, shelf !== "Archive", signal);

		// Respect changes made in Library Editor while other files were being read.
		const current = matches.length ? await activation.readEnabled() : enabled;
		signal?.throwIfAborted();
		return ranked(query, matches.filter(match => current.has(match.path)));
	}

	searchLibraryDocuments.agentKnowledge = async (vfs, root, query, signal) => {
		const terms = searchTerms(query);
		const paths = (await vfs.ls(root)).filter(path => path && !path.endsWith("/")).map(path => root + path);
		const matches = await passages(vfs, root, paths, terms, false, signal);
		for (const match of matches) match.path = "Knowledge/" + match.path.slice(root.length);
		return ranked(query, matches);
	};
	return searchLibraryDocuments;
})();
