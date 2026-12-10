"use strict";

// The VFS shares its app directory and index-file convention with folder ZIP import and export.
globalThis.ProjectCatalog = (() => {
	const decoder = new TextDecoder("utf-8", { fatal: true });
	const artworkTypes = [
		["app.svg", "image/svg+xml"],
		["app.png", "image/png"],
		["favicon.svg", "image/svg+xml"]
	];

	function projectPaths(entries) {
		return entries.filter(isVfsProjectIndex)
			.map(path => "/" + path.slice(0, -"index.html".length))
			.sort((a, b) => a.localeCompare(b));
	}

	return class ProjectCatalog {
		#vfs;

		constructor(vfs) { this.#vfs = vfs; }

		async listPaths() { return projectPaths(await this.#vfs.ls("/")); }

		async listForChat({ createScratchpad }) {
			const name = "builder-scratchpad";
			const canonical = VFS_APPS_DIRECTORY + name + "/";
			let paths = await this.listPaths();
			// A modified scratchpad and its conversations still belong to the same folder.
			let scratchpad = [canonical, "/apps/" + name + "/"].find(path => paths.includes(path))
				?? paths.find(path => /^\/(?:Apps|apps)\/builder-scratchpad \([1-9]\d*\)\/$/.test(path));
			if (!scratchpad && createScratchpad) {
				try {
					await this.create(name, {
						indexHtml: "<html>\n<head>\n<title>Scratchpad</title>\n</head>\n<body>\n</body>\n</html>\n",
						exclusive: true
					});
				} catch (error) {
					// Another tab may have just created it, or the name may belong to a non-project.
					if (error.code !== "EEXIST") throw error;
				}
				paths = await this.listPaths();
				if (paths.includes(canonical)) scratchpad = canonical;
			}
			return { paths, scratchpad };
		}

		async list() {
			const entries = await this.#vfs.ls("/");
			const files = new Set(entries);
			return Promise.all(projectPaths(entries).map(async path => {
				const folder = path.slice(1);
				// Apps without a readable manifest still open from the catalog.
				const manifest = files.has(folder + "app.json") ? await this.readManifest(path).catch(() => null) : null;
				const image = artworkTypes.find(([name]) => files.has(folder + name));
				return {
					path, name: this.#vfs.baseName(path), indexPath: path + "index.html",
					manifest, pinned: manifest?.pinned === true,
					artwork: image ? { path: path + image[0], type: image[1] } : null
				};
			}));
		}

		async create(name, { entries, indexHtml = "", reuseMatching = false, exclusive = false } = {}) {
			const files = entries ?? [
				{ path: "index.html", value: indexHtml },
				{ path: "app.json", value: JSON.stringify({ version: 1, name, pinned: false }, null, 2) + "\n" }
			];
			if (!files.some(entry => entry.path === "index.html")) throw new Error("An app needs an index.html file.");
			return this.#vfs.addFolderTree(name, files, { parent: VFS_APPS_DIRECTORY, reuseMatching, exclusive });
		}

		async importZip(file) {
			const { name, entries } = await this.#vfs.archive.readFolder(file);
			if (!entries.some(entry => entry.path === "index.html")) {
				// Preserve relative paths when a site's entry point sits beside other archived folders.
				const candidates = entries.filter(entry => entry.path.endsWith("/index.html"))
					.sort((a, b) => a.path.split("/").length - b.path.split("/").length || a.path.localeCompare(b.path));
				if (!candidates.length) throw new Error("This ZIP needs an index.html file to import as an app.");
				if (entries.some(entry => entry.path === "index.html/")) {
					for (const entry of entries) entry.path = "site/" + entry.path;
				}
				const target = candidates[0].path.split("/").map(encodeURIComponent).join("/");
				entries.push({ path: "index.html", value: '<!doctype html><meta charset="utf-8"><title>Open app</title>' +
					'<a id="open" href="./' + target + '">Open app</a><script>document.getElementById("open").click()</script>' });
			}
			return this.create(name, { entries });
		}

		#manifestPath(project) {
			const folder = this.#vfs.fileSystem.resolvePath("/", project);
			if (folder === "/" || folder + "/" !== project ||
				!isVfsProjectIndex(project.slice(1) + "index.html")) throw new Error("Choose a project folder.");
			return project + "app.json";
		}

		async #readManifestFile(path) {
			let file;
			try { file = await this.#vfs.fileSystem.readFile(path); }
			catch (error) {
				if (error?.code === "ENOENT") return null;
				throw error;
			}
			try {
				const manifest = JSON.parse(decoder.decode(file.bytes));
				if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) throw new TypeError();
				return { file, manifest };
			} catch {
				throw new Error("Fix the JSON object in " + path + " before changing its pin.");
			}
		}

		async readManifest(project) {
			const current = await this.#readManifestFile(this.#manifestPath(project));
			return current?.manifest ?? null;
		}

		async setPinned(project, pinned) {
			if (typeof pinned !== "boolean") throw new TypeError("Choose whether the project is pinned.");
			const path = this.#manifestPath(project);
			if ((await this.#vfs.fileSystem.stat(project + "index.html")).isDirectory) throw new Error("An app needs an index.html file.");
			const current = await this.#readManifestFile(path);
			const manifest = { ...(current?.manifest ?? { version: 1, name: this.#vfs.baseName(project) }), pinned };
			const value = JSON.stringify(manifest, null, 2) + "\n";
			await this.#vfs.fileSystem.write(path, value, current ? { expectedFile: current.file } : { exclusive: true });
			return manifest;
		}
	};
})();
