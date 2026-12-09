"use strict";

// The same native disclosure is used for saved replies and live model output.
class ChatThinking {
	#summary;
	#body;
	#text;
	#waiting;
	#streaming = false;
	#roundStart = 0;
	#follow = true;
	#frame = 0;

	constructor(container, saved = "") {
		const doc = container.ownerDocument;
		this.details = doc.createElement("details");
		this.details.className = "chat-reasoning";
		this.#summary = doc.createElement("summary");
		this.#waiting = doc.createElement("small");
		this.#waiting.textContent = "Waiting for reasoning text…";
		this.#body = doc.createElement("pre");
		this.#text = doc.createTextNode("");
		this.#body.append(this.#text);
		this.#body.addEventListener("scroll", () => {
			const body = this.#body;
			this.#follow = body.scrollHeight - body.scrollTop - body.clientHeight < 16;
		}, { passive: true });
		this.details.addEventListener("toggle", () => this.#followLatest());
		this.details.append(this.#summary, this.#waiting, this.#body);
		container.prepend(this.details);
		this.replace(saved);
	}

	begin(expected = true) {
		this.#roundStart = this.#text.length;
		if (expected) this.#showLive();
	}

	#showLive() {
		if (this.#streaming) return;
		this.#streaming = true;
		this.details.hidden = false;
		this.#summary.textContent = "Thinking…";
		this.#waiting.hidden = Boolean(this.#text.length);
	}

	#followLatest() {
		if (!this.details.open || !this.#follow || this.#frame) return;
		this.#frame = this.details.ownerDocument.defaultView.requestAnimationFrame(() => {
			this.#frame = 0;
			if (this.details.open && this.#follow) this.#body.scrollTop = this.#body.scrollHeight;
		});
	}

	append(chunk) {
		if (!chunk) return;
		this.#showLive();
		const separator = this.#roundStart && this.#roundStart === this.#text.length ? "\n\n" : "";
		this.#waiting.hidden = true;
		this.#text.appendData(separator + chunk);
		this.#followLatest();
	}

	restart() {
		const expected = !this.details.hidden;
		this.#text.deleteData(this.#roundStart, this.#text.length - this.#roundStart);
		this.#showSaved();
		this.begin(expected);
	}

	finish() {
		if (!this.#streaming) return;
		this.#showSaved();
	}

	#showSaved() {
		this.#streaming = false;
		this.#summary.textContent = "Model reasoning";
		this.#waiting.hidden = true;
		this.details.hidden = !this.#text.length;
	}

	replace(text) {
		this.#text.data = text;
		this.#roundStart = text.length;
		this.#showSaved();
	}

	// Single-request editors keep the disclosure beside their prompt until the result opens.
	static async during(form, generate) {
		const view = new ChatThinking(form);
		form.append(view.details);
		try {
			return await generate({
				onRound: ({ thinking }) => view.begin(thinking),
				onToken: () => view.finish(),
				onRestart: () => view.restart(),
				onReasoning: chunk => view.append(chunk)
			});
		} finally { view.details.remove(); }
	}
}
