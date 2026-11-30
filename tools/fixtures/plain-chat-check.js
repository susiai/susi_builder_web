"use strict";

(async () => {
	const url = new URL(location.href);
	if (!url.searchParams.has("check")) return;
	const restored = url.searchParams.get("check") === "restore";
	const key = "susi.fixture.plain-chat.check";
	const result = document.getElementById("check-result");
	result.hidden = false;
	result.textContent = "Checking plain chat…";

	function assert(condition, message) {
		if (!condition) throw new Error(message);
	}
	async function until(condition, message) {
		const deadline = performance.now() + 10000;
		while (!condition()) {
			if (performance.now() > deadline) throw new Error(message);
			await new Promise(resolve => setTimeout(resolve, 20));
		}
	}

	try {
		assert(typeof mountCodingAgent === "undefined" && typeof WorkstationToolRegistry === "undefined" &&
			typeof vfsReady === "undefined", "The fixture loaded Coding Agent dependencies.");
		if (!restored) sessionStorage.removeItem(key);
		const copied = [];
		Object.defineProperty(navigator, "clipboard", { value: {
			async writeText(source) { copied.push(source); }
		} });

		const send = document.getElementById("send");
		const stop = document.getElementById("stop");
		const retry = document.getElementById("retry");
		const saved = () => JSON.parse(sessionStorage.getItem(key));
		await until(() => !send.disabled, "The session did not open.");

		if (!restored) {
			document.getElementById("prompt").value = "Check the plain chat session";
			send.form.requestSubmit(send);
			await until(() => document.querySelector("#transcript h2") && !stop.disabled, "The draft did not stream.");
			stop.click();
			await until(() => !retry.disabled, "Stop did not settle the reply.");
			const stopped = saved()[0];
			assert(stopped.state === "stopped" && stopped.messages[0].content.includes("Example reply"),
				"Stop did not save the partial reply.");
			retry.click();
			await until(() => !retry.disabled, "Retry did not settle.");
		}

		const transcript = document.getElementById("transcript");
		const [turn] = saved();
		assert(saved().length === 1 && transcript.children.length === 1 && turn.state === "complete" &&
			transcript.textContent.includes(turn.prompt), "The completed turn was not saved and rendered.");
		await until(() => transcript.querySelectorAll(".chat-diagram-preview").length === 2, "The diagram previews did not render.");
		const images = transcript.querySelectorAll(".chat-diagram-preview");
		await Promise.all(Array.from(images, image => image.decode()));
		assert(transcript.querySelector("strong")?.textContent === "bold text" &&
			transcript.querySelector(".hljs-keyword")?.textContent === "const", "Markdown or syntax highlighting is missing.");
		const code = transcript.querySelector(".chat-code:not(.chat-diagram) .chat-copy");
		code.click();
		await until(() => copied.length === 1, "Code copy did not run.");
		assert(copied[0] === "const count = 2;\n", "Code copy changed the source.");
		transcript.querySelector('[data-format="Mermaid"] .chat-copy').click();
		await until(() => copied.length === 2, "Diagram copy did not run.");
		assert(copied[1] === "flowchart LR\n  A[Prompt] --> B[Reply]\n", "Diagram copy changed the source.");

		if (!restored) {
			url.searchParams.set("check", "restore");
			location.replace(url);
			return;
		}
		result.textContent = "PASS · Streaming, Stop, retry, history reload, Markdown, code, SVG, Mermaid, and source copy.";
	} catch (error) {
		result.textContent = "FAIL · " + error.message;
	}
})();
