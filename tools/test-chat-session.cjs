"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");

const context = vm.createContext({ AbortController, DOMException, structuredClone, setTimeout, clearTimeout });
for (const name of ["chat-session.js", "conversation-store.js"]) {
	const file = path.join(__dirname, "../docs/js", name);
	vm.runInContext(fs.readFileSync(file, "utf8"), context, { filename: file });
}
const { ChatSession, ConversationStore } = vm.runInContext("({ ChatSession, ConversationStore })", context);
const assistant = content => ({ role: "assistant", content });

function memoryStore() {
	const records = new Map();
	const watchers = new Map();
	const store = new ConversationStore({
		read: key => records.get(key) ?? null,
		replace(key, expected, source) {
			if ((records.get(key) ?? null) !== expected) {
				throw Object.assign(new Error("Storage revision changed"), { code: "EEXIST" });
			}
			records.set(key, source);
		},
		watch(key, listener) {
			watchers.set(key, listener);
			return () => watchers.delete(key);
		}
	});
	return { store, watchers, saved: key => JSON.parse(records.get(key)), externalWrite(key, turns) {
		const source = JSON.stringify(turns);
		records.set(key, source);
		watchers.get(key)?.(source);
	} };
}

test("the injected runner commits rounds and retry replaces the selected turn", async () => {
	const memory = memoryStore();
	const seen = [];
	const session = new ChatSession({
		store: memory.store,
		async runReply({ turn, turns, onToken, onRestart, onMessage }, prefix) {
			assert.equal(turns.at(-1), turn);
			onToken("Discarded");
			onRestart();
			assert.equal(turn.draft, "");
			const result = { role: "tool", tool_call_id: "call-1", content: "Tool result" };
			const request = { ...assistant(""), tool_calls: [
				{ id: result.tool_call_id, function: { name: "lookup", arguments: "{}" } }
			] };
			await onMessage(request, [result]);
			assert.equal(turn.state, "streaming");
			onToken(prefix);
			await onMessage(assistant(prefix + turn.prompt), [], "length");
		}
	});
	await session.open("conversation");
	const events = { onToken: draft => seen.push(draft) };
	const first = session.addTurn({ prompt: "first" });
	assert.equal(await session.reply(first, "Answer: ", events), true);
	assert.deepEqual(seen, ["Discarded", "Answer: "]);
	const second = session.addTurn({ prompt: "second" });
	assert.equal(await session.reply(second, "Answer: "), true);
	assert.equal(session.retryTurn(first, { prompt: "edited" }), true);
	assert.equal(await session.reply(first, "Answer: "), true);
	const saved = memory.saved("conversation");
	assert.equal(saved.length, 1);
	assert.equal(saved[0].messages[1].content, "Tool result");
	assert.equal(saved[0].messages[2].content, "Answer: edited");
	assert.match(saved[0].note, /output limit/);
	session.dispose();
});

test("Stop and a conflicting write preserve partial text and discard late callbacks", async () => {
	const memory = memoryStore();
	const session = new ChatSession({
		store: memory.store,
		async runReply({ onToken, onMessage, onRestart, signal }) {
			onToken("Discarded", "primary");
			onRestart();
			onToken("Partial", "fallback");
			await new Promise(resolve => signal.addEventListener("abort", resolve, { once: true }));
			onToken(" late");
			await onMessage(assistant("Late answer"));
		}
	});
	await session.open("conversation");
	const first = session.addTurn({ prompt: "stop" });
	const reply = session.reply(first);
	assert.equal(session.canStop, true);
	session.stop();
	assert.equal(await reply, false);
	assert.equal(first.state, "stopped");
	assert.deepEqual(memory.saved("conversation")[0].messages, [{ ...assistant("Partial"), model: "fallback" }]);

	const second = session.addTurn({ prompt: "conflict" });
	const conflictingReply = session.reply(second);
	memory.externalWrite("conversation", [{ prompt: "External", messages: [] }]);
	assert.equal(await conflictingReply, false);
	assert.equal(second.note, "Conversation changed in another page.");
	assert.equal(session.history.conflict, true);
	assert.equal(memory.saved("conversation")[0].prompt, "External");
	session.dispose();
	assert.equal(memory.watchers.size, 0);
});

test("the last history open wins and clearing keeps its watcher active", async () => {
	const memory = memoryStore();
	let finishPreparation;
	const session = new ChatSession({
		store: memory.store,
		prepareHistory(turns) {
			if (turns[0]?.prompt === "Slow") {
				return new Promise(resolve => { finishPreparation = resolve; });
			}
		}
	});
	memory.externalWrite("old", [{ prompt: "Slow", messages: [] }]);
	const old = session.open("old");
	await new Promise(setImmediate);
	await session.open("current");
	finishPreparation();
	await old;
	assert.equal(session.history.key, "current");
	assert.equal(session.turns.length, 0);
	session.setDraft("current", { prompt: "Unsent" });
	assert.equal(await session.clear(), true);
	assert.equal(session.getDraft("current"), undefined);
	memory.externalWrite("current", [{ prompt: "Newer", messages: [] }]);
	await new Promise(setImmediate);
	assert.equal(session.turns[0].prompt, "Newer");
	session.dispose();
});
