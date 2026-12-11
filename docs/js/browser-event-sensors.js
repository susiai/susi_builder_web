"use strict";

// These sources push events. Serialize workspace writes in arrival order and
// drop pending work when the user stops the sensor.
class BrowserEventSensor extends EventTarget {
	constructor(queue, listen) {
		super();
		this.queue = queue;
		this.listen = listen;
		this.activity = "Off";
		this.error = "";
	}

	status(activity) {
		this.activity = activity;
		this.dispatchEvent(new Event("change"));
	}

	stop(error = "") {
		this.session?.abort();
		this.session = null;
		this.error = error;
		this.status("Off");
	}

	async start(options) {
		if (this.session) return;
		const controller = this.session = new AbortController();
		const { signal } = controller;
		this.error = "";
		this.status("Starting");
		let writes = Promise.resolve(), pending = 0, draining = false;
		const fail = error => {
			if (!signal.aborted) this.stop(error.message || String(error));
		};
		const deliver = reading => {
			if (signal.aborted || draining) return;
			if (pending >= 64) {
				draining = true;
				this.status("Finishing queued events");
				writes.then(() => fail(new Error("Events arrived faster than the workspace could save them. Narrow the filter and restart.")));
				return;
			}
			const capturedAt = new Date().toISOString();
			pending++;
			writes = writes.then(async () => {
				if (!signal.aborted) await this.queue.deliver(reading, capturedAt, signal);
			}).catch(fail).finally(() => pending--);
			return writes;
		};
		try {
			await this.listen(options, { signal, deliver, fail, status: activity => { if (!draining && !signal.aborted) this.status(activity); } });
		} catch (error) { fail(error); }
	}
}

function listenToTerminal({ form, input, send, focusOnStart = true }, { signal, deliver, status }) {
	input.disabled = send.disabled = false;
	input.readOnly = false;
	signal.addEventListener("abort", () => { input.disabled = send.disabled = true; }, { once: true });
	form.addEventListener("submit", async event => {
		event.preventDefault();
		const text = input.value.trim();
		if (!text) return;
		input.value = "";
		input.focus();
		try { await deliver(text); }
		catch (error) {
			if (!signal.aborted) {
				input.value = [text, input.value].filter(Boolean).join(" ");
				status(error.message || String(error));
			}
		}
	}, { signal });
	status("Listening");
	if (focusOnStart) input.focus();
}

function observePageElement({ address, selector, attribute, container }, { signal, deliver, fail, status }) {
	if (typeof MutationObserver === "undefined") throw new Error("This browser does not support DOM observation.");
	const url = new URL(address, location.href);
	if (!["https:", "http:"].includes(url.protocol) || url.origin !== location.origin || url.username || url.password) {
		throw new Error("Choose an HTTP or HTTPS page on the same origin as Builder. For local files, serve Builder on localhost.");
	}
	if (url.pathname === location.pathname) throw new Error("Choose a different page to avoid observing this sensor’s own delivery queue.");
	document.createDocumentFragment().querySelector(selector); // Validate before loading the page.
	const frame = document.createElement("iframe");
	frame.title = "Live page monitored for element changes";
	let observer;
	signal.addEventListener("abort", () => { observer?.disconnect(); frame.remove(); }, { once: true });
	frame.addEventListener("load", () => {
		observer?.disconnect();
		try {
			const doc = frame.contentDocument;
			if (!doc) throw new Error("The page could not be observed. Check its origin and embedding permissions.");
			const loaded = new URL(doc.URL);
			if (loaded.origin !== url.origin || loaded.pathname !== url.pathname || loaded.search !== url.search) {
				throw new Error("The frame navigated away from the selected page. Choose its new URL to watch it.");
			}
			const read = () => {
				const node = doc.querySelector(selector);
				if (!node) return { state: "Element absent", value: null };
				const value = attribute ? node.getAttribute(attribute) : node.textContent.trim();
				return { state: value === null ? "Attribute absent" : "Present", value };
			};
			let previous = read();
			const update = () => status(previous.state === "Present" ? "Watching" : previous.state);
			observer = new MutationObserver(() => {
				try {
					const next = read();
					if (previous.state === next.state && previous.value === next.value) return;
					const { before, after } = sensorChangeExcerpts(previous.value ?? previous.state, next.value ?? next.state);
					previous = next;
					deliver({ url: url.href, selector, attribute, before, after,
						text: `${selector}${attribute ? " · " + attribute : ""}\nBefore · ${before}\nAfter · ${after}` });
					if (!signal.aborted) update();
				} catch (error) { fail(error); }
			});
			// Observe the document so a framework can insert or replace the matching element.
			observer.observe(doc, { subtree: true, childList: true, attributes: true, characterData: true });
			update();
		} catch (error) { fail(error); }
	}, { signal });
	status("Loading page");
	frame.src = url.href;
	container.append(frame);
}

// Messages may contain cycles or binary data. Keep a bounded, readable preview
// without expanding large buffers or traversing an entire application state.
function channelMessagePreview(data) {
	if (typeof data === "string") return data.slice(0, 2000) || "(empty string)";
	let remaining = 48;
	function preview(value, depth) {
		if (typeof value === "string") return value.slice(0, 500);
		if (typeof value === "bigint" || value === undefined) return String(value);
		if (value === null || typeof value !== "object") return value;
		const kind = Object.prototype.toString.call(value).slice(8, -1);
		if (value instanceof Date) return value.toJSON();
		if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) return `[${kind} · ${value.byteLength} bytes]`;
		if (kind !== "Object" && kind !== "Array") return "[" + kind + "]";
		if (depth >= 4) return "…";
		const result = Array.isArray(value) ? [] : Object.create(null);
		for (const key in value) {
			if (!Object.hasOwn(value, key)) continue;
			if (--remaining < 0) { if (Array.isArray(result)) result.push("…"); else result["…"] = "…"; break; }
			if (Array.isArray(result)) result.push(preview(value[key], depth + 1));
			else result[key.slice(0, 200)] = preview(value[key], depth + 1);
		}
		return result;
	}
	return JSON.stringify(preview(data, 0)).slice(0, 2000);
}

function listenToChannel({ name, type, queue }, { signal, status, deliver, fail }) {
	if (!name) throw new Error("Enter a channel name.");
	if (name === `${queue.vfs.databaseName}:${queue.path}`) throw new Error("Choose a producer channel instead of this sensor’s delivery queue.");
	if (typeof BroadcastChannel === "undefined") throw new Error("Broadcast channels are unavailable in this browser.");
	const channel = new BroadcastChannel(name);
	signal.addEventListener("abort", () => channel.close(), { once: true });
	channel.onmessageerror = () => fail(new Error("The browser could not decode a channel message. Restart to listen again."));
	channel.onmessage = ({ data }) => {
		// On the Automation channel, workspace refresh notifications include writes
		// caused by this sensor itself. Its start/stop events are independent inputs.
		if (name === queue.vfs.databaseName + ":automation" && data === "changed") return;
		if (type && data?.type !== type) return;
		try {
			const message = channelMessagePreview(data);
			deliver({ channel: name, message, text: `${name}\n${message}` });
		} catch (error) { fail(error); }
	};
	status("Listening");
}
