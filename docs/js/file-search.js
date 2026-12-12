"use strict";

const searchAgentFiles = (() => {
	const decoder = new TextDecoder("utf-8", { ignoreBOM: true });
	const skipNames = new Set(["node_modules", ".git", ".svn", ".hg", "__pycache__", ".pytest_cache",
		".mypy_cache", "venv", ".venv", ".next", ".nuxt", ".cargo"]);
	const ignoreFiles = [".gitignore", ".rgignore", ".ignore"];
	// Keep the previous search engine's limits when reading large workspace files.
	const maxInputBytes = 32 * 1024 * 1024;
	const maxTextLength = 10 * 1024 * 1024;

	async function readText(fs, path, size) {
		if (size > maxInputBytes) throw new Error("File exceeds the search size limit");
		const bytes = await fs.readBytes(path);
		if (bytes.byteLength > maxInputBytes) throw new Error("File exceeds the search size limit");
		return decoder.decode(bytes);
	}

	// A command-line glob is matched against the basename or the project-relative path.
	// Ignore-file patterns containing a slash are relative to the directory of that file.
	function fileGlob(pattern, ignoreFile = false) {
		const rooted = pattern.startsWith("/");
		if (rooted) pattern = pattern.slice(1);
		let source = "";
		for (let i = 0; i < pattern.length; i++) {
			const ch = pattern[i];
			if (ch === "*" && pattern[i + 1] === "*") {
				i++;
				if (ignoreFile && pattern[i + 1] === "/") {
					source += "(?:.*/)?";
					i++;
				} else source += ".*";
			} else if (ch === "*") source += "[^/]*";
			else if (ch === "?") source += "[^/]";
			else if (ch === "[") {
				const end = pattern.indexOf("]", i + (pattern[i + 1] === "!" ? 2 : 1));
				if (end < 0) throw new Error("glob '" + pattern + "' has an unclosed character class");
				const chars = pattern.slice(i + 1, end);
				source += "[" + (chars.startsWith("!") ? "^" + chars.slice(1) : chars) + "]";
				i = end;
			} else source += SusiSearchRE2.quote(ch);
		}
		const basename = !rooted && !pattern.includes("/");
		const re = SusiSearchRE2.compile("^(?:" + source + ")$");
		return path => re.matcher(basename ? path.slice(path.lastIndexOf("/") + 1) : path).matches();
	}

	async function readRules(fs, dir, names, inherited, errors, signal) {
		const rules = inherited.slice();
		for (const name of ignoreFiles) {
			if (!names.includes(name)) continue;
			signal?.throwIfAborted();
			const path = dir + "/" + name;
			let source;
			try {
				const stat = await fs.stat(path);
				if (stat.isDirectory) continue;
				source = await readText(fs, path, stat.size);
			} catch (error) {
				signal?.throwIfAborted();
				errors.push(path + ": " + (error.message || "Unable to read ignore file"));
				continue;
			}
			for (let line of source.split("\n")) {
				line = line.trimEnd();
				if (!line || line.startsWith("#")) continue;
				const include = line.startsWith("!");
				if (include) line = line.slice(1);
				const directory = line.endsWith("/");
				if (directory) line = line.slice(0, -1);
				try { rules.push({ base: dir + "/", include, directory, matches: fileGlob(line, true) }); }
				catch { /* A malformed ignore rule must not hide the whole directory. */ }
			}
		}
		return rules;
	}

	async function listFiles(fs, start, glob, files, errors, signal) {
		const exclude = glob?.startsWith("!");
		const matches = glob && fileGlob(exclude ? glob.slice(1) : glob);
		async function visit(path, rules, explicit = false) {
			signal?.throwIfAborted();
			const name = path.slice(path.lastIndexOf("/") + 1);
			if (!explicit && skipNames.has(name)) return;
			let stat;
			try { stat = await fs.stat(path); }
			catch { errors.push(path + ": Unable to access path"); return; }
			if (!explicit) {
				const selected = matches && matches(path.slice(2));
				if (selected && exclude) return;
				if (!selected) {
					if (matches && !exclude && !stat.isDirectory) return;
					let include = !name.startsWith(".");
					for (const rule of rules) {
						if ((!rule.directory || stat.isDirectory) && rule.matches(path.slice(rule.base.length))) {
							include = rule.include;
						}
					}
					if (!include) return;
				}
			}
			if (!stat.isDirectory) { files.push({ path, size: stat.size }); return; }
			let names;
			try {
				names = await fs.readdir(path);
				rules = await readRules(fs, path, names, rules, errors, signal);
			} catch (error) {
				signal?.throwIfAborted();
				errors.push(path + ": " + (error.message || "Unable to read directory"));
				return;
			}
			for (const child of names) await visit(path + "/" + child, rules);
		}

		let rules = [];
		let parent = ".";
		for (const part of start.split("/").slice(1)) {
			signal?.throwIfAborted();
			rules = await readRules(fs, parent, await fs.readdir(parent), rules, errors, signal);
			parent += "/" + part;
		}
		await visit(start, rules, true);
		files.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
	}

	return async function searchAgentFiles(resolveVfs, options, signal) {
		const { pattern, path, glob, fixed_strings: literal, ignore_case: ignoreCase,
			context_lines: contextLines, max_results: maxResults } = options;
		const start = path ?? ".", context = contextLines ?? 0, limit = maxResults ?? 100;
		const validString = value => typeof value === "string" && !value.includes("\0");
		if (!validString(pattern) || !validString(start) || !start ||
			(glob != null && !validString(glob)) || (literal != null && typeof literal !== "boolean") ||
			(ignoreCase != null && typeof ignoreCase !== "boolean") ||
			!Number.isSafeInteger(context) || context < 0 || !Number.isSafeInteger(limit) || limit < 1) {
			return { exit_code: 2, output: "Rejected: invalid search arguments." };
		}
		if (pattern.includes("\n")) return { exit_code: 2, output: "A search pattern cannot contain a line break." };

		try {
			signal?.throwIfAborted();
			const vfs = await resolveVfs();
			if ((start.startsWith("/") && !vfs.isProjectPath?.(start)) || start.split("/").includes("..")) {
				return { exit_code: 2, output: "Rejected: use a project path without .. components." };
			}
			if (!globalThis.SusiSearchRE2) await loadBuilderScript("vendor/re2js-1.3.3.min.js");
			const flags = ignoreCase || !/[A-Z]/.test(pattern) ? SusiSearchRE2.CASE_INSENSITIVE : 0;
			let regex;
			try {
				regex = SusiSearchRE2.compile(literal ? SusiSearchRE2.quote(pattern) : SusiSearchRE2.translateRegExp(pattern), flags);
			} catch { return { exit_code: 2, output: "Invalid regular expression: " + pattern }; }

			const fs = vfs.fileSystem;
			const relative = (vfs.projectPath?.(start) ?? start).split("/").filter(part => part && part !== ".");
			const files = [], errors = [], output = [];
			await listFiles(fs, [".", ...relative].join("/"), glob, files, errors, signal);
			let hits = 0, truncated = false;
			let outputLength = 0;
			function emit(file, index, text) {
				const line = file + ":" + (index + 1) + ":" + text;
				outputLength += line.length + 1;
				if (outputLength > maxTextLength) throw new Error("Search output is too large. Narrow the search.");
				output.push(line);
			}
			for (const { path: file, size } of files) {
				signal?.throwIfAborted();
				let text;
				try { text = await readText(fs, file, size); }
				catch (error) { errors.push(file + ": " + (error.message || "Unable to read file")); continue; }
				if (truncated || !text || text.slice(0, 8192).includes("\0")) continue;
				if (text.length > maxTextLength) { errors.push(file + ": Text exceeds the search size limit"); continue; }
				const lines = text.split("\n");
				if (lines.at(-1) === "") lines.pop();
				let next = 0, through = -1;
				for (let i = 0; i < lines.length; i++) {
					if (i && i % 4096 === 0) {
						await new Promise(resolve => setTimeout(resolve, 0));
						signal?.throwIfAborted();
					}
					if (regex.matcher(lines[i]).find()) {
						// Emit leading context once, even when adjacent matches share it.
						next = Math.max(next, i - context);
						while (next < i) { emit(file, next, lines[next]); next++; }
						if (hits === limit) {
							output.push(`[Truncated: more than ${limit} matching lines. Narrow the search or increase max_results.]`);
							truncated = true;
							break;
						}
						hits++;
						through = i + context;
					}
					if (i <= through) {
						emit(file, i, lines[i]);
						next = i + 1;
					}
				}
			}
			signal?.throwIfAborted();
			return { exit_code: errors.length ? 2 : 0, output: errors.concat(output).join("\n") || "No matches found." };
		} catch (error) {
			signal?.throwIfAborted();
			return { exit_code: 2, output: error?.message || String(error) };
		}
	};
})();
