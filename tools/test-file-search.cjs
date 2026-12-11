"use strict";

// Exercise the read-only Chat tool through its normal registry and project path resolver.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");

function fixture() {
    const scripts = [];
    const context = vm.createContext({ URL, TextDecoder, structuredClone, setTimeout,
        document: {}, loadBuilderScript: load });
    function load(name) {
        scripts.push(name);
        vm.runInContext(fs.readFileSync(path.join(__dirname, "../docs/js", name), "utf8"), context, { filename: name });
    }
    for (const name of ["tool-registry.js", "sensor-definitions.js", "workstation-tools.js", "vfs-projects.js"]) load(name);
    const root = "/Apps/sample/";
    const files = {
        "a.txt": "before\nNeedle\nneedle\nafter\n", "b.js": "needle\n", "out.txt": "needle",
        "src/ok.txt": "Needle", "src/tmp.txt": "needle", "src/.ignore": "tmp.txt",
        "node_modules/lib.js": "needle", ".gitignore": "out.txt", ".hidden": "needle",
        "binary": "needle\0", "sample/name.txt": "needle", "sample.txt": "a.b\naxb"
    };
    const directories = new Set(["", "src", "node_modules", "sample"]);
    const reads = [];
    function key(p) {
        assert.ok(p === root.slice(0, -1) || p.startsWith(root), "Access outside project: " + p);
        return p.slice(root.length).replace(/\/$/, "");
    }
    context.workspace = { fileSystem: { resolvePath: path.posix.resolve,
        async stat(p) {
            const name = key(p);
            if (!directories.has(name) && !Object.hasOwn(files, name)) throw Error("Missing file");
            return { isDirectory: directories.has(name), size: Buffer.byteLength(files[name] || "") };
        },
        async readdir(p) {
            const dir = key(p) || ".";
            return [...Object.keys(files), ...directories].filter(n => n && path.posix.dirname(n) === dir)
                .map(n => path.posix.basename(n));
        },
        async readBytes(p) { const name = key(p); reads.push(name); return new TextEncoder().encode(files[name]); }
    } };
    const registry = vm.runInContext('new WorkstationToolRegistry({ vfs: createProjectVfs(workspace, "/Apps/sample/"), profile: {capabilities: []} })', context);
    const search = (options, signal) => registry.runTool({ function: { name: "search_files",
        arguments: JSON.stringify({pattern: "needle", ...options}) } }, { signal });
    return { search, scripts, reads };
}

test("sorted project matches, smart case, literal and scoped paths", async () => {
    const { search, scripts } = fixture();
    assert.ok(!scripts.includes("file-search.js"));
    assert.equal((await search({})).output, "./a.txt:2:Needle\n./a.txt:3:needle\n./b.js:1:needle\n./sample/name.txt:1:needle\n./src/ok.txt:1:Needle");
    assert.equal((await search({pattern:"^N[a-z]+$", path:"sample/a.txt"})).output, "./a.txt:2:Needle");
    assert.equal((await search({pattern:"NEEDLE", path:"a.txt", ignore_case:true})).output, "./a.txt:2:Needle\n./a.txt:3:needle");
    assert.equal((await search({path:"./sample/"})).output, "./sample/name.txt:1:needle");
    assert.equal((await search({pattern:"a.b", fixed_strings:true})).output, "./sample.txt:1:a.b");
    assert.equal(scripts.filter(n => n.startsWith("vendor/")).join(), "vendor/re2js-1.3.3.min.js");
});

test("glob overrides, context overlap and global truncation", async () => {
    const { search } = fixture();
    assert.equal((await search({glob:"!src/**", max_results:2, context_lines:1})).output,
        "./a.txt:1:before\n./a.txt:2:Needle\n./a.txt:3:needle\n./a.txt:4:after\n[Truncated: more than 2 matching lines. Narrow the search or increase max_results.]");
    assert.equal((await search({glob:"**/[ot]*.txt"})).output, "./src/ok.txt:1:Needle\n./src/tmp.txt:1:needle");
    assert.equal((await search({pattern:"missing"})).output, "No matches found.");
});

test("invalid requests, missing files and cancellation", async () => {
    const { search, reads } = fixture();
    assert.equal((await search({path:"../outside"})).exit_code, 2);
    assert.equal((await search({pattern:"["})).exit_code, 2);
    assert.equal((await search({glob:"["})).exit_code, 2);
    assert.deepEqual(reads, []);
    assert.equal((await search({path:"absent"})).exit_code, 2);
    await assert.rejects(search({}, AbortSignal.abort()), {name:"AbortError"});
});
