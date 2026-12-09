"use strict";

function webWatchUrls(input) {
	const urls = input.split(/\r?\n/).map(line => line.trim()).filter(Boolean).map(line => {
		const url = parseAgentPageURL(line);
		url.hash = "";
		return url.href;
	});
	if (!urls.length) throw new Error("Enter at least one HTTP or HTTPS page URL.");
	return [...new Set(urls)];
}

class WebChangeSensor extends EventTarget {
	constructor(queue, sourceMode) {
		super();
		this.queue = queue;
		this.sourceMode = sourceMode;
		this.activity = "Off";
		this.error = "";
	}

	update() { this.dispatchEvent(new Event("change")); }

	stop(error = "") {
		if (!this.session) return;
		this.session.controller.abort();
		for (const page of this.session.pages) clearTimeout(page.timer);
		this.session = null;
		this.activity = "Off";
		this.error = error;
		this.update();
	}

	async start(urls, seconds) {
		if (this.session) return;
		const session = this.session = { controller: new AbortController(), delay: seconds * 1000,
			pages: urls.map(url => ({ url, status: "Fetching baseline…" })) };
		this.error = "";
		this.activity = "Starting";
		this.update();
		try {
			await runSensor(this.queue.sensor, session.controller.signal, () => {
				this.activity = "Watching";
				this.update();
				for (const page of session.pages) this.check(session, page);
			});
		} catch (error) {
			if (!session.controller.signal.aborted) this.stop(error.message || String(error));
		}
	}

	async check(session, page) {
		const { signal } = session.controller;
		try {
			const result = await fetchPageContent(page.url, signal, "no-cache");
			signal.throwIfAborted();
			if (result.exit_code) throw new Error(result.output);
			if (result.truncated) throw new Error("The response exceeds the 512 KiB comparison limit.");
			let content = result.source;
			if (!this.sourceMode) {
				const { title, output } = readablePageContent(content, result.content_type);
				const body = output.replace(/\s+/g, " ").trim();
				content = title ? title + "\n" + body : body;
			}
			if (page.previous === undefined) {
				page.status = "Baseline set";
			} else if (content === page.previous) {
				page.status = "No change";
			} else {
				const { before, after } = sensorChangeExcerpts(page.previous, content);
				await this.queue.deliver({ url: page.url, fetchedUrl: result.url, before, after,
					text: `${page.url}\nBefore · ${before}\nAfter · ${after}` }, new Date().toISOString(), signal);
				page.status = "Change queued";
			}
			// Advance only after successful delivery so a failed write can be retried.
			page.previous = content;
		} catch (error) {
			if (signal.aborted) return;
			page.status = `Check failed · ${error.message || error} Retrying at the next interval.`;
		}
		if (signal.aborted) return;
		page.checkedAt = new Date();
		this.update();
		page.timer = setTimeout(() => this.check(session, page), session.delay);
	}
}
