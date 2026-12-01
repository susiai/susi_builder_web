"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");

function editorRuntime() {
	const context = vm.createContext({});
	for (const script of ["studio-workspace", "vfs-browser", "workspace-config-store", "studio-state"]) {
		vm.runInContext(fs.readFileSync(path.join(__dirname, "../docs/js", script + ".js"), "utf8"), context);
	}
	return vm.runInContext("({ StudioWorkspace, buildVfsTree, readStudioState, writeStudioState, writeStudioConfig })", context);
}

test("a rooted tree exposes children directly and keeps absolute paths for file actions", () => {
	const { StudioWorkspace, buildVfsTree } = editorRuntime();
	const studio = new StudioWorkspace({ studioRoot: "/Library/", studioDisabledFeatures: "file-chat project-preview" });
	const tree = buildVfsTree(["Notebook/note.md", "Manual/"], studio.root);
	const note = tree.children.get("Notebook").children.get("note.md");
	assert.equal(note.path, "/Library/Notebook/note.md");
	assert.equal(studio.label(note.path), "/Notebook/note.md");
	assert.equal(studio.label(studio.root), "/");
	assert.equal(studio.contains(note.path), true);
	for (const outside of ["/config.json", "/LibraryOther/file", "/Library/../config.json", "/Library//file", "/Library/a\\b"]) {
		assert.equal(studio.contains(outside), false, outside);
	}
	assert.equal(studio.features.fileChat, false);
	assert.equal(studio.features.projectPreview, false);
	assert.equal(studio.features.dictation, true);
	assert.equal(studio.features.tableEditor, true);
	assert.throws(() => new StudioWorkspace({ studioRoot: "/Library/../" }));
	assert.equal(buildVfsTree(["Apps/a.txt"]).children.get("Apps").path, "/Apps/");
});

test("editors preserve independent drafts, filter restored paths and keep sessions through config edits", async () => {
	const { StudioWorkspace, readStudioState, writeStudioState, writeStudioConfig } = editorRuntime();
	const code = new StudioWorkspace({ studioRoot: "/" });
	const library = new StudioWorkspace({ studioRoot: "/Library/" });
	const file = "/Library/Notebook/shared.md";
	let source = JSON.stringify({ theme: "old", codeStudio: { version: 1, tabs: [{ path: file, base: "base", draft: "code draft" }] } });
	const store = { getasync: async () => source, update: async (_, edit) => (source = edit(source)) };
	const original = source;
	const state = { version: 1, tabs: [{ path: file, base: "base", draft: "library draft" }, { path: "/config.json" }],
		expandedFolders: ["/Library/Notebook/", "/Apps/"], activePath: "/config.json" };
	await writeStudioState(store, state, library);
	await writeStudioConfig(store, JSON.stringify({ ...JSON.parse(original), theme: "new" }), original);
	const loaded = await readStudioState(store, library);
	assert.equal(loaded.tabs.length, 1);
	assert.equal(loaded.tabs[0].draft, "library draft");
	assert.equal(loaded.activePath, file);
	assert.deepEqual(Array.from(loaded.expandedFolders), ["/Library/Notebook/"]);
	assert.equal((await readStudioState(store, code)).tabs[0].draft, "code draft");
	assert.equal(JSON.parse(source).theme, "new");
});
