"use strict";

const susiPython = (() => {
	const runtimeURL = "https://cdn.jsdelivr.net/pyodide/v314.0.8/full/";
	const decoder = new TextDecoder();

	// Serialized into a worker created in a frame with an opaque origin.
	function pythonWorker(runtimeURL, limits) {
		self.onmessage = async ({ data, ports: [port] }) => {
			self.onmessage = null;
			const reply = port.postMessage.bind(port);
			const { entries, script } = data;
			const root = "/workspace";
			function output() {
				const data = new Uint8Array(limits.maxOutput);
				let length = 0;
				let truncated = false;
				return {
					write(chunk) {
						const n = Math.min(chunk.length, data.length - length);
						data.set(chunk.subarray(0, n), length);
						length += n;
						truncated ||= n < chunk.length;
						return chunk.length;
					},
					result: () => data.slice(0, length),
					get truncated() { return truncated; }
				};
			}
			const stdout = output();
			const stderr = output();
			try {
				const { loadPyodide } = await import(runtimeURL + "pyodide.mjs");
				const pyodide = await loadPyodide({ indexURL: runtimeURL });
				const { FS } = pyodide;
				pyodide.setStdout(stdout);
				pyodide.setStderr(stderr);
				pyodide.setStdin({ read: () => 0 });

				FS.mkdir(root);
				for (const entry of entries) {
					const path = root + "/" + entry.path.replace(/\/$/, "");
					if (entry.data === null) FS.mkdirTree(path);
					else {
						FS.mkdirTree(path.slice(0, path.lastIndexOf("/")));
						FS.writeFile(path, entry.data);
					}
				}
				// Preserve directory times after populating children.
				for (const entry of entries) {
					const path = root + "/" + entry.path.replace(/\/$/, "");
					FS.chmod(path, entry.mode);
					FS.utime(path, entry.mtime, entry.mtime);
				}

				const globals = pyodide.globals.get("dict")();
				let exitCode;
				try {
					globals.set("script_path", script);
					// Tool output should contain only the script's own output.
					globals.set("load_dependencies", source => pyodide.loadPackagesFromImports(source, { messageCallback() {} }));
					exitCode = await pyodide.runPythonAsync(String.raw`
import importlib.machinery
import io
import os
import sys
import tokenize
import traceback
import types

async def run_script():
    os.chdir("/workspace")
    sys.argv = [script_path]
    main = types.ModuleType("__main__")
    sys.modules["__main__"] = main
    try:
        filename = os.path.abspath(script_path)
        sys.path.insert(0, os.path.dirname(filename))
        main.__file__ = filename
        main.__loader__ = importlib.machinery.SourceFileLoader("__main__", filename)
        with open(filename, "rb") as script:
            source = script.read()
        program = compile(source, filename, "exec")
        encoding, _ = tokenize.detect_encoding(io.BytesIO(source).readline)
        source = source.decode(encoding)
        await load_dependencies(source)
        exec(program, vars(main))
        return 0
    except SystemExit as exc:
        if exc.code is None:
            return 0
        if isinstance(exc.code, int):
            return exc.code & 255
        print(exc.code, file=sys.stderr)
        return 1
    except BaseException as exc:
        traceback.print_exception(type(exc), exc, exc.__traceback__.tb_next)
        return 1
    finally:
        sys.stdout.flush()
        sys.stderr.flush()

await run_script()
`, { globals });
				} finally { globals.destroy(); }

				const files = [];
				let total = 0;
				function collect(directory, relative = "") {
					for (const name of FS.readdir(directory)) {
						if (name === "." || name === "..") continue;
						if (files.length >= limits.maxEntries) throw new Error("Python created too many files.");
						const target = directory + "/" + name;
						const stat = FS.lstat(target);
						const path = relative + name;
						const entry = { path, mtime: stat.mtime.getTime(), mode: stat.mode & 0o777, data: null };
						if (FS.isDir(stat.mode)) {
							entry.path += "/";
							files.push(entry);
							collect(target, entry.path);
						} else {
							if (!FS.isFile(stat.mode)) throw new Error("The workspace cannot save special files: " + path);
							total += stat.size;
							if (total > limits.maxBytes) throw new Error("Python output files exceed 64 MiB.");
							entry.data = FS.readFile(target);
							files.push(entry);
						}
					}
				}
				collect(root);
				const output = stdout.result();
				const errors = stderr.result();
				reply({ files, exitCode, stdout: output, stderr: errors, truncated: stdout.truncated || stderr.truncated },
					[output.buffer, errors.buffer, ...files.flatMap(entry => entry.data ? [entry.data.buffer] : [])]);
			} catch (error) {
				reply({ error: error?.message || String(error) });
			}
		};
	}

	return {
		async runFile(fs, root, path, { guard, signal } = {}) {
			if (!susiWorkspaceRunner.validPath(path) || path.endsWith("/")) throw new Error("Provide the path to a Python file in the project.");
			const result = await susiWorkspaceRunner.run(fs, {
				root, guard, signal, label: "Python", networkSource: runtimeURL, invocation: { script: path },
				workerSource: () => "(" + pythonWorker.toString() + ")(" + JSON.stringify(runtimeURL) + "," +
					JSON.stringify(susiWorkspaceRunner.limits) + ");"
			});
			return { exit_code: result.exitCode, stdout: decoder.decode(result.stdout), stderr: decoder.decode(result.stderr),
				...(result.truncated ? { truncated: true } : {}) };
		}
	};
})();
