"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");

function fixture(config) {
	const runtime = vm.createContext({ structuredClone, TextEncoder, TextDecoder, URL, URLSearchParams, EventTarget, location: new URL("https://susi.ai/") });
	for (const name of ["vfs", "workspace-config-store", "skills", "library-search", "tool-registry", "sensor-definitions", "workstation-tools", "chat-services", "llm-client"]) {
		vm.runInContext(fs.readFileSync(path.join(__dirname, "../docs/js", name + ".js"), "utf8"), runtime);
	}
	const files = new Map([["/config.json", JSON.stringify(config)]]);
	const vfs = {
		getasync: async path => files.get(path),
		async update(path, edit) {
			const value = edit(files.get(path));
			files.set(path, value);
			return value;
		},
		ls: async root => [...files.keys()].filter(path => path.startsWith(root)).map(path => path.slice(root.length)),
		fileSystem: {
			readFile: async path => ({ bytes: new TextEncoder().encode(files.get(path)) }),
			stat: async path => ({ size: files.get(path).length }),
			async updateWithFile(configPath, edit, file) {
				if (file.action === "require" && !files.has(file.path)) throw new Error("Missing file");
				if (file.action === "create" && files.has(file.path)) throw new Error("File exists");
				const config = edit(files.get(configPath));
				if (file.action === "remove") files.delete(file.path);
				if (file.action === "create") files.set(file.path, file.value);
				files.set(configPath, config);
				return config;
			}
		}
	};
	const { libraryPage } = runtime.createChatServices(() => vfs, { readApiKey: () => "" });
	const registry = new runtime.WorkstationToolRegistry({ libraryVfs: vfs, libraryPage });
	const lookup = (name, args, context) => registry.runTool({ function: { name, arguments: JSON.stringify(args) } }, context);
	return { files, lookup, vfs, activation: new runtime.LibraryFileActivation(vfs), skills: new runtime.SkillLibrary(vfs) };
}

test("Library edits preserve stored relative skill selections", async () => {
	const { files, activation, skills } = fixture({ pages: { skills: {
		enabled: ["nested/review.md", "../Notebook/memo.md"], file: "nested/review.md" }, library: { sort: "name" } } });
	const skill = "/Library/Skills/nested/review.md";
	const notebook = "/Library/Notebook/nested/review.md";
	const archive = "/Library/Archive/specs/review.txt";
	for (const path of [skill, notebook, archive]) files.set(path, "# Review\nCheck the layout.");
	assert.deepEqual([...await activation.readEnabled()], [skill, notebook, archive]);
	await Promise.all([activation.setEnabled(notebook, false), activation.setEnabled(archive, false)]);
	const saved = JSON.parse(files.get("/config.json")).pages;
	assert.deepEqual(saved.skills, { enabled: ["nested/review.md", "../Notebook/memo.md"], file: "nested/review.md" });
	assert.deepEqual(saved.library, { sort: "name", enabled: [], disabled: [notebook, archive] });
	assert.deepEqual([...await skills.readEnabled()], ["nested/review.md"]);
	assert.equal((await skills.search("layout")).total, 1);
	await skills.setEnabled("nested/review.md", false);
	assert.equal((await skills.search("layout")).total, 0);
	assert.deepEqual([...await activation.readEnabled()], []);
	await activation.setEnabled(notebook, true);
	assert.deepEqual([...await activation.readEnabled()], [notebook]);
});

test("manual and notebook files default on, and an archive upload can opt out", async () => {
	const { files, activation } = fixture({});
	const manual = "/Library/Manual/Guide.md";
	const note = "/Library/Notebook/topic/Note.txt";
	const archive = "/Library/Archive/topic/Reference.txt";
	const privateUpload = "/Library/Archive/topic/Private.txt";
	files.set(manual, "# Guide");
	files.set("/Library/Manual/topic/", "");
	files.set("/Library/Other.md", "Other file");
	await activation.createFile(note, "Notes");
	await activation.createFile(archive, "Reference");
	await activation.createFile(privateUpload, "Private", { enabled: false });
	assert.deepEqual([...await activation.readEnabled()], [manual, note, archive]);
	await activation.setEnabled(manual, false);
	await assert.rejects(activation.setEnabled(archive + ".missing", false));
	assert.deepEqual([...await activation.readEnabled()], [note, archive]);
	await activation.removeFile(privateUpload);
	await activation.createFile(privateUpload, "New reference");
	assert.ok((await activation.readEnabled()).has(privateUpload));
});

test("rejects folders, noncanonical paths and missing files, and recreated skills start off", async () => {
	const skill = "/Library/Skills/Example.md";
	const { files, activation, skills } = fixture({ pages: { library: { enabled: [skill] } } });
	for (const path of ["/Library/Manual/", "/outside.md", "/Library/../config.json", "/Library//a.md", "/Library/a\\b", "/Library/absent"]) {
		await assert.rejects(activation.setEnabled(path, true));
	}
	await skills.create("Example", "Test the layout.");
	assert.deepEqual([...await activation.readEnabled()], []);
	await skills.setEnabled("Example.md", true);
	await skills.delete("Example.md");
	assert.equal(files.has(skill), false);
	assert.deepEqual([...await activation.readEnabled()], []);
});

test("Library search tools return passages from the requested shelf and optional Archive topic", async () => {
	const { files, activation, lookup } = fixture({});
	const manual = "/Library/Manual/06-library/guide.md";
	const notebook = "/Library/Notebook/session.md";
	const archive = "/Library/Archive/Hardware/devices.csv";
	files.set(manual, "# Set up telemetry\nInstallation instructions");
	files.set(notebook, "# Decisions\nWe chose telemetry for diagnostics.");
	files.set(archive, "name,setting\n".repeat(900) + "receiver,telemetry");
	files.set("/Library/Archive/Hardware design/other.txt", "telemetry");
	files.set("/Library/Archive/Hardware/binary.dat", "telemetry\0");
	const hidden = "/Library/Archive/Hardware/draft.txt";
	files.set(hidden, "telemetry");
	await activation.setEnabled(hidden, false);
	for (const [tool, path] of [["search_manual", manual], ["search_notebook", notebook], ["search_archive", archive]]) {
		const args = { query: "TELEMETRY" };
		if (tool === "search_archive") args.topic = "Hardware";
		const result = await lookup(tool, args);
		assert.equal(result.total, 1);
		assert.equal(result.matches[0].path, path);
		assert.match(result.matches[0].excerpt, /telemetry/i);
		assert.ok(result.matches[0].excerpt.length <= 1400);
	}
	assert.equal((await lookup("search_archive", { query: "telemetry" })).total, 2);
	await assert.rejects(lookup("search_archive", { query: "test", topic: "../Manual" }), /topic/);
	await assert.rejects(lookup("search_manual", { query: "test", topic: "Hardware" }), /argument/);
	await assert.rejects(lookup("search_notebook", { query: "  " }), /search term/);
});

test("Library search excludes files unpublished during lookup and sees later edits", async () => {
	const { files, activation, lookup, vfs } = fixture({});
	const path = "/Library/Notebook/decisions.md";
	files.set(path, "# Decisions\nStart with blue paint.");
	const readFile = vfs.fileSystem.readFile;
	vfs.fileSystem.readFile = async path => {
		const file = await readFile(path);
		await activation.setEnabled(path, false);
		return file;
	};
	assert.equal((await lookup("search_notebook", { query: "blue" })).total, 0);
	vfs.fileSystem.readFile = readFile;
	await activation.setEnabled(path, true);
	files.set(path, "# Decisions\nUse green paint.");
	assert.equal((await lookup("search_notebook", { query: "blue" })).total, 0);
	assert.match((await lookup("search_notebook", { query: "green" })).matches[0].excerpt, /green paint/);
	await assert.rejects(lookup("search_notebook", { query: "green" }, { signal: AbortSignal.abort() }), /abort/i);
});

test("every Library tool returns a linked passage only while its file is published", async () => {
	const { files, activation, lookup } = fixture({});
	for (const shelf of ["Manual", "Skills", "Notebook", "Archive"]) {
		const tool = "search_" + shelf.toLowerCase();
		const path = "/Library/" + shelf + "/notes/A & B#.md";
		files.set(path, "# Measurements\n" + "Introduction. ".repeat(1500) + "\nCalibrate at 23 grams.");
		await activation.setEnabled(path, true);
		const result = await lookup(tool, { query: "calibrate" });
		assert.equal(result.total, 1);
		const [match] = result.matches;
		assert.match(match.excerpt, /23 grams/);
		assert.equal(new URL(match.source, "https://susi.ai/").searchParams.get("file"), path);
		await activation.setEnabled(path, false);
		assert.deepEqual(structuredClone((await lookup(tool, { query: "calibrate" })).matches), []);
	}
});
