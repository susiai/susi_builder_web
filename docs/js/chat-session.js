"use strict";

class ChatSession {
	#store;
	#runReply;
	#finishReply;
	#prepareHistory;
	#onHistoryChange;
	#canPersist;
	#canReload;
	#turns = [];
	#drafts = new Map();
	#reply;
	#accepting = false;
	#history = {};
	#saveTimer;
	#unwatch;
	#disposed = false;

	// The runner streams through callbacks and commits a final assistant message with onMessage.
	// An optional store implements read, save, clear, and optionally watch and pending.
	constructor({ store, runReply, finishReply, prepareHistory, onHistoryChange,
		canPersist = () => true, canReload = () => true }) {
		this.#store = store;
		this.#runReply = runReply;
		this.#finishReply = finishReply;
		this.#prepareHistory = prepareHistory;
		this.#onHistoryChange = onHistoryChange;
		this.#canPersist = canPersist;
		this.#canReload = canReload;
	}

	get turns() { return this.#turns; }
	get history() { return { ...this.#history }; }
	get pendingSave() { return Boolean(this.#store?.pending); }
	get running() { return this.#accepting || Boolean(this.#reply); }
	get canStop() { return Boolean(this.#reply && !this.#reply.signal.aborted); }

	getDraft(key) { return this.#drafts.get(key); }
	setDraft(key, draft) { if (key) this.#drafts.set(key, draft); }
	deleteDraft(key) { this.#drafts.delete(key); }
	moveDraft(from, to) {
		if (!this.#drafts.has(from)) return;
		this.#drafts.set(to, this.#drafts.get(from));
		this.#drafts.delete(from);
	}

	addTurn(entry) {
		if (this.running || this.#disposed) throw new Error("The session cannot add a turn right now.");
		const turn = { ...entry, messages: [], draft: "", state: "streaming", note: "" };
		this.#turns.push(turn);
		return turn;
	}

	// Accept a queued input only if its source and this exact conversation revision can both commit.
	async acceptTurn(entry, commit) {
		const history = this.#history;
		if (this.running || this.#disposed || !history.key || history.loading || history.conflict ||
			history.unsaved || history.readError || !this.#canPersist()) return;
		const turn = { ...entry, draft: "", state: "streaming", note: "" };
		this.#accepting = true;
		try {
			await this.#store.save(history.key, [...this.#turns, turn], { commit });
			if (this.#disposed || history !== this.#history) return;
			this.#turns.push(turn);
			return turn;
		} finally { this.#accepting = false; }
	}

	retryTurn(turn, updates) {
		const index = this.#turns.indexOf(turn);
		if (index < 0 || this.running || this.#disposed) return false;
		this.#turns.splice(index + 1);
		delete turn.requestPrompt;
		Object.assign(turn, updates, { messages: [], draft: "", state: "streaming", note: "" });
		return true;
	}

	importTurns(turns) {
		if (this.running || this.#disposed) throw new Error("The session cannot import turns right now.");
		this.#turns = structuredClone(turns);
	}

	stop(message = "Generation stopped.") {
		this.#reply?.abort(new DOMException(message, "AbortError"));
	}

	async reply(turn, context, events = {}) {
		if (this.#disposed || this.running || !this.#turns.includes(turn) || turn.state !== "streaming") return false;
		const controller = this.#reply = new AbortController();
		const { signal } = controller;
		const acceptsUpdates = () => this.#reply === controller && !signal.aborted && turn.state === "streaming";
		try {
			try {
				events.onStart?.();
				void this.persist();
				await this.#runReply({
					turn, turns: this.#turns, signal,
					stop: message => controller.abort(new DOMException(message, "AbortError")),
					onRound: state => { if (acceptsUpdates()) return events.onRound?.(state); },
					onReasoning: token => { if (acceptsUpdates()) events.onReasoning?.(token); },
					onToken: (token, model) => {
						if (!acceptsUpdates()) return;
						turn.draft += token;
						if (model) turn.draftModel = model;
						this.#scheduleSave();
						events.onToken?.(turn.draft);
					},
					onRestart: () => {
						if (!acceptsUpdates()) return;
						turn.draft = "";
						delete turn.draftModel;
						this.#scheduleSave();
						events.onRestart?.();
					},
					onMessage: async (message, results = [], finishReason) => {
						if (!acceptsUpdates()) return;
						turn.messages.push(message, ...results);
						turn.draft = "";
						delete turn.draftModel;
						if (results.length) void this.persist();
						else {
							turn.state = "complete";
							turn.note = finishReason === "length" ? "Response reached the model’s output limit." : "";
						}
						await events.onMessage?.(message, results);
					}
				}, context);
				if (turn.state === "streaming") {
					signal.throwIfAborted();
					throw new Error("The reply runner ended without a final message.");
				}
			} catch (error) {
				const draft = turn.draft;
				const model = turn.draftModel;
				ConversationStore.settleDraft(turn);
				turn.state = signal.aborted ? "stopped" : "error";
				turn.note = signal.aborted ? signal.reason.message : error?.message || "The request failed.";
				if (!this.#disposed) events.onInterrupted?.(draft, model);
			}
			try {
				await this.#finishReply?.({ turn, signal }, context);
			} catch (error) {
				turn.state = "error";
				turn.note = error?.message || "The reply could not be finalized.";
			}
			if (!this.#disposed) events.onSettled?.();
			await this.persist();
			return turn.state === "complete" && !signal.aborted;
		} finally {
			this.#reply = undefined;
		}
	}

	async open(key) {
		if (this.#disposed || this.running) return;
		this.#cancelSave();
		this.#unwatch?.();
		const history = this.#history = { key, loading: true };
		this.#unwatch = key ? this.#store?.watch?.(key, () => {
			if (history !== this.#history || !this.#canPersist()) return;
			if (this.running || history.unsaved || this.pendingSave || !this.#canReload()) {
				this.#saveFailed(history, { code: "EEXIST" });
			} else void this.open(key);
		}) : undefined;
		this.#turns = [];
		this.#onHistoryChange?.("loading");
		try {
			const turns = key && this.#store ? await this.#store.read(key) : [];
			if (history !== this.#history) return;
			await this.#prepareHistory?.(turns);
			if (history === this.#history) this.#turns = turns;
		} catch {
			history.readError = true;
		} finally {
			history.loading = false;
			if (history === this.#history) this.#onHistoryChange?.("loaded");
		}
	}

	async persist() {
		this.#cancelSave();
		const history = this.#history;
		if (!history.key || this.#accepting || this.#disposed || !this.#store || !this.#canPersist() ||
			history.loading || history.readError || history.conflict) return;
		try {
			await this.#store.save(history.key, this.#turns, { ifChanged: true });
			if (history === this.#history && !history.conflict && !history.readError) {
				history.unsaved = false;
				this.#onHistoryChange?.("saved");
			}
		} catch (error) {
			if (history === this.#history) this.#saveFailed(history, error);
		}
	}

	async clear() {
		const history = this.#history;
		if (!history.key || history.loading || this.running || this.#disposed || !this.#canPersist()) return false;
		this.#cancelSave();
		history.loading = true;
		this.#onHistoryChange?.("clearing");
		try {
			await this.#store?.clear(history.key);
		} catch (error) {
			history.loading = false;
			if (history === this.#history) this.#saveFailed(history, error);
			return false;
		}
		if (history !== this.#history) return false;
		history.loading = history.readError = history.conflict = history.unsaved = false;
		this.#turns = [];
		this.#drafts.delete(history.key);
		this.#onHistoryChange?.("cleared");
		return true;
	}

	reset() {
		this.#cancelSave();
		this.#unwatch?.();
		this.#unwatch = undefined;
		this.#history = {};
		this.#turns = [];
		this.#drafts.clear();
	}

	dispose() {
		this.#disposed = true;
		this.stop("Generation interrupted.");
		this.reset();
	}

	#saveFailed(history, error) {
		history.unsaved = true;
		if (error?.code === "EEXIST") {
			history.conflict = true;
			this.stop("Conversation changed in another page.");
		}
		this.#onHistoryChange?.(history.conflict ? "conflict" : "save-error");
	}

	#scheduleSave() {
		if (this.#saveTimer === undefined && this.#store && this.#history.key) {
			this.#saveTimer = setTimeout(() => this.persist(), 800);
		}
	}

	#cancelSave() {
		clearTimeout(this.#saveTimer);
		this.#saveTimer = undefined;
	}
}
