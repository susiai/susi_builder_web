"use strict";

function isVfsPreviewFolder(path) {
	return typeof path === "string" && path.startsWith("/") && path.endsWith("/") &&
		(path === "/" || path.slice(1, -1).split("/").every(part =>
			part && part !== "." && part !== ".." && !/[\\\x00-\x1f\x7f]/.test(part)));
}

async function projectScriptRuntime(method) {
	if (method === "runPython") {
		if (typeof susiPython === "undefined") await loadBuilderScripts("workspace-runner.js", "python-runner.js");
		return susiPython;
	}
	if (typeof susiJavaScript === "undefined") await loadBuilderScripts("workspace-runner.js", "javascript-runner.js");
	return susiJavaScript;
}

// Both /index.html and index.html refer to a file at the root of the selected project.
function createVfsProjectPathResolver(root) {
	if (!root.startsWith("/") || !root.endsWith("/") || root.startsWith("/.webstation/") || root.includes("\0") ||
		root.split("/").some((part) => part === "." || part === "..")) {
		throw new Error("Invalid project directory.");
	}

	function resolve(path) {
		if (typeof path !== "string" || path.includes("\0")) throw new Error("Invalid project path.");
		const parts = [];
		for (const part of path.split("/")) {
			if (part === "..") {
				if (!parts.length) throw new Error("Path leaves the project directory.");
				parts.pop();
			} else if (part && part !== ".") {
				parts.push(part);
			}
		}
		return root + parts.join("/") + (parts.length && path.endsWith("/") ? "/" : "");
	}

	function filePath(path) {
		const resolved = resolve(path);
		if (resolved.endsWith("/")) throw new Error("Expected a file inside the project.");
		return resolved;
	}
	return { resolve, filePath };
}

function createProjectVfs(vfs, root, { guard, review } = {}) {
	const resolver = createVfsProjectPathResolver(root);
	const workspacePath = root.slice(1, -1);
	const projectName = workspacePath.split("/").at(-1);
	const linuxRoot = /^(?:\/home\/user\/susi|~\/susi)(?:\/|$)/;
	const prefixes = [workspacePath, projectName].filter(Boolean);
	function withinProject(path) {
		if (typeof path !== "string") return path;
		// Match before stripping slashes. Keep home/user/susi literal even in an app named home.
		const alias = linuxRoot.exec(path);
		if (alias) return path.slice(alias[0].length);
		if (linuxRoot.test("/" + path)) return path;
		const relative = path.replace(/^\/+/, "");
		// An explicit ./ is always literal, including for a child with the same name as the project.
		const prefix = prefixes.find(name => relative.startsWith(`${name}/`));
		return prefix ? relative.slice(prefix.length + 1) : relative;
	}
	const resolve = path => resolver.resolve(withinProject(path));
	const filePath = path => resolver.filePath(withinProject(path));
	const track = (paths, operation) => review ? review.track(paths, operation) : operation();
	function writeFile(path, operation) {
		const target = filePath(path);
		return track([target], () => operation(target));
	}
	async function runScript(path, signal, method, label) {
		if (root === "/") throw new Error(`Choose a project folder to run ${label}.`);
		const script = filePath(path).slice(root.length);
		const run = async () => {
			signal?.throwIfAborted();
			if (vfs[method]) return vfs[method](root, script, { guard, signal });
			const runtime = await projectScriptRuntime(method);
			signal?.throwIfAborted();
			return runtime.runFile(vfs.fileSystem, root, script, { guard, signal });
		};
		return review ? review.trackProject(run) : run();
	}
	return {
		projectPath: path => `./${resolve(path).slice(root.length)}`,
		isProjectPath: path => path.startsWith(root) || linuxRoot.test(path),
		// The search engine walks paths in its own project-rooted filesystem after resolving the tool argument.
		fileSystem: {
			resolvePath: (base, path) => vfs.fileSystem.resolvePath(base, path),
			stat: path => vfs.fileSystem.stat(resolver.resolve(path)),
			readdir: path => vfs.fileSystem.readdir(resolver.resolve(path)),
			readBytes: path => vfs.fileSystem.readBytes(resolver.filePath(path))
		},
		getasync: (path) => vfs.getasync(resolve(path)),
		runPython: (path, signal) => runScript(path, signal, "runPython", "Python"),
		runJavaScript: (path, signal) => runScript(path, signal, "runJavaScript", "JavaScript"),
		ls: (path) => vfs.ls(resolve(path.endsWith("/") ? path : `${path}/`)),
		put: (path, value, options) => path.endsWith("/") ? vfs.put(resolve(path), value, { ...options, guard }) :
			writeFile(path, target => vfs.put(target, value, { ...options, guard })),
		applyDiff: (path, diff) => writeFile(path, target => vfs.applyDiff(target, diff, { guard })),
		editFile: (path, edits) => writeFile(path, target => vfs.editFile(target, edits, { guard })),
		rm: (path) => writeFile(path, target => vfs.rm(target, { guard })),
		cp: (from, to) => {
			const source = filePath(from);
			return writeFile(to, target => vfs.cp(source, target, { guard }));
		},
		mv: (from, to) => {
			const source = filePath(from), target = filePath(to);
			return track([source, target], () => vfs.mv(source, target, { guard }));
		}
	};
}

// The preview host owns the root. Its sandbox receives only these two file operations.
function createPreviewProjectFiles(vfs, root) {
	if (!isVfsPreviewFolder(root) || root === "/") throw new Error("Open a project folder to use project files.");
	const { filePath } = createVfsProjectPathResolver(root);
	return {
		async readFile(path) {
			const key = filePath(path);
			const { bytes, mtime } = await vfs.fileSystem.readFile(key);
			return new File([bytes], vfs.baseName(key), { lastModified: mtime });
		},
		async writeFile(path, value, previous, signal) {
			const key = filePath(path);
			if (typeof value !== "string" && !(value instanceof Blob) &&
				!(value instanceof ArrayBuffer) && !ArrayBuffer.isView(value)) {
				throw new TypeError("Write text, a Blob or binary bytes to the project file.");
			}
			const options = { returnMtime: true, exclusive: previous === null };
			if (previous != null) {
				if (!(previous instanceof File)) throw new TypeError("Use the file returned by readFile for ifUnchanged.");
				options.expectedFile = { mtime: previous.lastModified, bytes: new Uint8Array(await previous.arrayBuffer()) };
			}
			const data = value instanceof Blob ? new Uint8Array(await value.arrayBuffer()) : value;
			signal?.throwIfAborted();
			const mtime = await vfs.fileSystem.write(key, data, options);
			return new File([data], vfs.baseName(key), { lastModified: mtime });
		}
	};
}
