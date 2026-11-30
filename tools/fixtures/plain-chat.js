"use strict";

(() => {
	const check = new URLSearchParams(location.search).has("check");
	const key = check ? "susi.fixture.plain-chat.check" : "susi.fixture.plain-chat";
	const transcript = document.getElementById("transcript");
	const form = document.querySelector("form");
	const prompt = document.getElementById("prompt");
	const send = document.getElementById("send");
	const stop = document.getElementById("stop");
	const retry = document.getElementById("retry");
	const status = document.getElementById("chat-state");
	const renderer = new ChatRenderer({
		container: transcript,
		status: document.querySelector(".chat-copy-status"),
		mermaidURL: "../../docs/js/vendor/mermaid-12.4.0.min.js"
	});
	const session = new ChatSession({
		store: ConversationStore.forBrowser(sessionStorage),
		prepareHistory: () => renderer.prepare(),
		onHistoryChange(change) {
			if (change === "loaded") {
				transcript.replaceChildren();
				for (const turn of session.turns) appendTurn(turn);
				status.textContent = session.history.readError ? "Could not open history." : "Ready";
			} else if (change === "save-error" || change === "conflict") {
				status.textContent = "Could not save history.";
			}
			updateControls();
		},
		async runReply({ signal, onToken, onMessage }) {
			const fence = String.fromCharCode(96).repeat(3);
			const parts = [
				"## Example reply\n\nA paragraph with **bold text**.\n\n",
				fence + "js\nconst count = 2;\n" + fence + "\n\n",
				fence + 'svg\n<svg xmlns="http://www.w3.org/2000/svg" width="96" height="48">' +
					'<title>Two dots</title><circle cx="24" cy="24" r="10"/><circle cx="72" cy="24" r="10"/></svg>\n' + fence + "\n\n",
				fence + "mermaid\nflowchart LR\n  A[Prompt] --> B[Reply]\n",
				fence + "\n"
			];
			for (const part of parts) {
				signal.throwIfAborted();
				onToken(part);
				await new Promise(resolve => setTimeout(resolve, 180));
			}
			signal.throwIfAborted();
			await onMessage({ role: "assistant", content: parts.join("") });
		}
	});

	function updateControls() {
		const { loading, readError, conflict } = session.history;
		prompt.disabled = send.disabled = Boolean(loading || readError || conflict || session.running);
		stop.disabled = !session.canStop;
		retry.disabled = send.disabled || !session.turns.length;
	}

	function appendTurn(turn) {
		const article = document.createElement("article");
		const user = document.createElement("p");
		user.textContent = "You: " + turn.prompt;
		const replies = document.createElement("div");
		const note = document.createElement("p");
		note.textContent = turn.note;
		article.append(user, replies, note);
		transcript.append(article);
		for (const message of turn.messages) {
			if (message.role === "assistant" && message.content) renderer.append(replies, message.content);
		}
		return { replies, note };
	}

	async function run(turn) {
		const { replies, note } = appendTurn(turn);
		const reply = renderer.stream(replies);
		try {
			await session.reply(turn, undefined, {
				onStart() { status.textContent = "Replying…"; updateControls(); },
				onToken: reply.update,
				onMessage: message => reply.finish(message.content),
				onInterrupted: reply.finish,
				onSettled() { note.textContent = turn.note; }
			});
			if (!session.history.unsaved) status.textContent = "Ready";
		} finally {
			reply.dispose();
			updateControls();
			prompt.focus();
		}
	}

	form.addEventListener("submit", event => {
		event.preventDefault();
		const text = prompt.value.trim();
		if (send.disabled || !text) return;
		prompt.value = "";
		void run(session.addTurn({ prompt: text }));
	});
	stop.addEventListener("click", () => { session.stop(); updateControls(); });
	retry.addEventListener("click", () => {
		if (retry.disabled) return;
		const turn = session.turns.at(-1);
		if (!session.retryTurn(turn, {})) return;
		transcript.lastElementChild.remove();
		void run(turn);
	});
	window.addEventListener("pagehide", event => {
		void session.persist();
		session.stop("Generation interrupted.");
		if (!event.persisted) {
			session.dispose();
			renderer.dispose();
		}
	});
	void session.open(key);
})();
