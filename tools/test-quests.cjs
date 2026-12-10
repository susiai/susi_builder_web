"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "../docs/js/quests.js"), "utf8");

function fixture(id, step, page) {
	const state = { active: null, runs: {}, cleared: {} };
	const journal = { state, async change(edit) { edit(state); return state; } };
	const document = { querySelector() { return null; }, getElementById() { return null; }, addEventListener() {} };
	const window = { questJournal: journal, addEventListener() {} };
	vm.runInNewContext(source, {
		document, window, location: { pathname: "/" + page + ".html", search: "" },
		URLSearchParams, MutationObserver: class { disconnect() {} }
	});
	state.active = id;
	const run = state.runs[id] = { attempt: "current", step, project: "/Apps/Practice/" };
	return { journal, run };
}

test("Maker Night requires a landing page even after the design and phone checkpoints", async () => {
	const { journal, run } = fixture("maker", 3, "template");
	const creation = { attempt: run.attempt, phonePreview: false, project: "/Apps/New landing page/" };
	await journal.signal("created", { ...creation, attempt: "previous", purpose: "landing" });
	assert.equal(run.step, 3);
	await journal.signal("created", { ...creation, purpose: "game" });
	assert.equal(run.step, 3);
	await journal.signal("created", { ...creation, purpose: "landing" });
	assert.equal(run.step, 4);
	assert.equal(run.project, creation.project);
	await journal.signal("created", { ...creation, purpose: "landing", project: "/Apps/Another app/" });
	assert.equal(run.step, 4);
	assert.equal(run.project, creation.project);
});

test("Maker Night exposes the draft and completed phone checkpoint for a resumed Create App visit", () => {
	const { journal, run } = fixture("maker", 0, "template");
	run.appName = "Maker Night";
	run.design = "harbor";
	assert.equal(journal.makerTemplate().restore, false);
	run.step = 2;
	assert.deepEqual({ ...journal.makerTemplate() }, {
		appName: "Maker Night", design: "harbor", restore: true, phoneSeen: false
	});
	run.step = 3;
	assert.equal(journal.makerTemplate().phoneSeen, true);
	run.step = 4;
	assert.equal(journal.makerTemplate(), undefined);
	journal.state.active = "card";
	assert.equal(journal.makerTemplate(), undefined);
});

test("Ask the Manual advances for the View chapter returned by Chat", async () => {
	const { journal, run } = fixture("manual", 0, "chat");
	const search = (path, attempt = run.attempt) => journal.signal("library-result", { tool: "search_manual", project: run.project, attempt,
		result: JSON.stringify({ matches: [{ path }] }) });
	await search("/Library/Manual/07-configuration/09-configuration_workspace.md");
	assert.equal(run.step, 0);
	const view = "/Library/Manual/10-reference/02-view.md";
	await search(view, "previous");
	assert.equal(run.step, 0);
	await search(view);
	assert.equal(run.step, 1);
	assert.equal(run.file, view);
});

test("Teach the Crew credits a skill review by Planner in the current attempt", async () => {
	const { journal, run } = fixture("crew", 2, "app_build_codingagent");
	for (const result of [
		{ attempt: "earlier", profile: "planner", usedSkill: true },
		{ attempt: run.attempt, profile: "builder", usedSkill: true },
		{ attempt: run.attempt, profile: "planner", usedSkill: false }
	]) {
		await journal.signal("reviewed", result);
		assert.equal(run.step, 2);
	}
	await journal.signal("reviewed", { attempt: run.attempt, profile: "planner", usedSkill: true });
	assert.equal(journal.state.cleared.crew, true);
});

test("Move One Card follows the same saved card from Backlog through reopening Done", async () => {
	const { journal, run } = fixture("card", 1, "view");
	const observe = () => journal.previewOptions(run.project).onProjectFile;
	const write = observe();
	const card = { id: "practice", title: "Test the RSVP link", checklist: [{ done: false }, { done: false }] };
	function board(column, cards) {
		return new Blob([JSON.stringify({ columns: [{ id: column, cards }] })]);
	}
	await write("write", "kanban.json", board("in-progress", [card]));
	assert.equal(run.step, 1);
	const previous = { ...card, id: "previous-attempt" };
	run.existingCardIds = [previous.id];
	await write("write", "kanban.json", board("backlog", [previous]));
	assert.equal(run.step, 1);
	await write("write", "kanban.json", board("backlog", [previous, { ...card, id: "draft", checklist: [] }, card]));
	assert.equal(run.cardId, card.id);
	await write("write", "kanban.json", board("done", [card]));
	assert.equal(run.step, 2);
	card.checklist.forEach(item => { item.done = true; });
	await write("write", "kanban.json", board("done", [{ ...card, id: "different" }]));
	assert.equal(run.step, 2);
	const finished = board("done", [card]);
	await write("write", "kanban.json", finished);
	await write("read", "kanban.json", finished);
	assert.equal(run.step, 3);
	await observe()("read", "kanban.json", finished);
	assert.equal(journal.state.cleared.card, true);
});

test("Total Control requires the tested relay and ordered live results before awarding the medal", async () => {
	const endpoint = "ws://127.0.0.1:6680/";
	const settings = fixture("control", 0, "configuration_unkernel");
	await settings.journal.signal("relay-tested", { attempt: "previous", endpoint });
	assert.equal(settings.run.step, 0);
	await settings.journal.signal("relay-tested", { attempt: settings.run.attempt, endpoint });
	assert.equal(settings.run.step, 1);
	assert.equal(settings.run.relay, endpoint);

	const { journal, run } = fixture("control", settings.run.step, "app_build_unkernel-linux-bash");
	run.relay = settings.run.relay;
	for (const relay of [null, "ws://localhost:7000/"]) {
		await journal.terminalLine("git version 2.47.3", relay);
		assert.equal(run.step, 1);
	}
	await journal.terminalLine("git version 2.47.3", endpoint);
	assert.equal(run.step, 2);
	await journal.terminalLine("fatal: unable to access GitHub", endpoint);
	await journal.terminalLine("Hello from zlib!", endpoint);
	assert.equal(run.step, 2);
	await journal.terminalLine("v1.3.1", endpoint);
	assert.equal(run.step, 3);
	await journal.terminalLine("make: *** [minigzip] Error 1", endpoint);
	assert.equal(run.step, 3);
	await journal.terminalLine("112K    minigzip", endpoint);
	assert.equal(run.step, 4);
	await journal.terminalLine("bash: ./minigzip: No such file or directory", endpoint);
	assert.equal(journal.state.cleared.control, undefined);
	await journal.terminalLine("Hello from zlib!", endpoint);
	assert.equal(journal.state.cleared.control, true);
});
