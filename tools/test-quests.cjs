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
	const creation = { attempt: run.attempt, phonePreview: true, project: run.project };
	await journal.signal("created", { ...creation, purpose: "game" });
	assert.equal(run.step, 3);
	await journal.signal("created", { ...creation, purpose: "landing" });
	assert.equal(run.step, 4);
});

test("Ask the Manual advances for the View chapter returned by Chat", async () => {
	const { journal, run } = fixture("manual", 0, "chat");
	const search = path => journal.signal("library-result", { tool: "search_manual", project: run.project,
		result: JSON.stringify({ matches: [{ path }] }) });
	await search("/Library/Manual/07-configuration/07-configuration_workspace.md");
	assert.equal(run.step, 0);
	const view = "/Library/Manual/10-reference/02-view.md";
	await search(view);
	assert.equal(run.step, 1);
	assert.equal(run.file, view);
});

test("Teach the Crew credits a skill review by Planner in the current attempt", async () => {
	const { journal, run } = fixture("crew", 2, "build_codingagent");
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
