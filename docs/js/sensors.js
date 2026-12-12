"use strict";

// Chat and Automation use the same event format, including older single-frame captures.
async function sensorInputEntry(reading, prompt, signal) {
	const { sensor, imagePath, beforeImagePath, expiresAt, graceUntil, reviewUntil, retentionSeconds, agentReceipts, skippedChats, automationPrompt, deliveredTo, dismissedAt, ...details } = reading;
	if (["camera", "screen", "window"].includes(sensor)) {
		return { prompt, sensorReading: { sensor, ...details }, messages: [] };
	}
	const name = "sensor_" + sensor.replaceAll("-", "_");
	const registry = new ToolRegistry();
	registry.register({ type: "function", function: { name, description: "Present one " + sensor + " reading.",
		parameters: { type: "object", properties: {}, additionalProperties: false } } }, () => ({ sensor, ...details }));
	const call = { id: "call_" + crypto.randomUUID().replaceAll("-", ""), type: "function",
		function: { name, arguments: "{}" } };
	const result = await registry.runTool(call, { signal });
	return { prompt,
		messages: [{ role: "assistant", content: "", tool_calls: [call] },
			{ role: "tool", tool_call_id: call.id, content: JSON.stringify(result) }] };
}

function sensorRetention(value, sensor) {
	const field = SensorCatalog.definitions.get(sensor)?.settings.retentionSeconds ?? SensorCatalog.definitions.get("terminal").settings.retentionSeconds;
	return SensorCatalog.validValue(field, value) ? value : field.initial;
}

// graceUntil records one minute from stack entry, including when transcription finished
// long after capture. Older rows without it use their capture timestamp.
function sensorExpiry(reading) {
	const pickupLimit = reading.graceUntil ?? (Date.parse(reading.capturedAt) || 0) + 60000;
	return Math.min(pickupLimit, Number.isFinite(reading.expiresAt) ? reading.expiresAt : Infinity);
}

function chatReadingAvailable(reading, now = Date.now()) {
	return !reading.deliveredTo && !reading.dismissedAt && now < sensorExpiry(reading);
}

function sensorLogUnfinished(messages) {
	const last = messages.at(-1);
	return last && last.role !== "system" && (last.role !== "assistant" || last.tool_calls?.length || !last.content?.trim());
}

// Processing is visible to the capture tab and ends with the run, including on tab close.
// The storage fallback expires abandoned markers in browsers without Web Locks.
const sensorProcessing = {
	prefix(vfs) { return vfs.databaseName + ":sensor-processing:"; },
	run(vfs, receiver, task) { return this.hold(this.prefix(vfs) + receiver, task); },
	async hold(key, task) {
		if (navigator.locks?.query) return navigator.locks.request(key, { mode: "shared" }, task);
		const marker = key + ":" + crypto.randomUUID();
		const renew = () => localStorage.setItem(marker, String(Date.now() + 300000));
		renew();
		const timer = setInterval(renew, 30000);
		const release = () => { clearInterval(timer); localStorage.removeItem(marker); };
		globalThis.addEventListener("pagehide", release, { once: true });
		try { return await task(); }
		finally { globalThis.removeEventListener("pagehide", release); release(); }
	},
	async active(vfs) {
		const prefix = this.prefix(vfs);
		const receivers = new Set();
		if (navigator.locks?.query) {
			const { held } = await navigator.locks.query();
			for (const lock of held) if (lock.name.startsWith(prefix)) receivers.add(lock.name.slice(prefix.length));
		} else for (const key of Object.keys(localStorage)) {
			if (!key.startsWith(prefix)) continue;
			if (Number(localStorage.getItem(key)) > Date.now()) receivers.add(key.slice(prefix.length, key.lastIndexOf(":")));
			else localStorage.removeItem(key);
		}
		// The live execution marker identifies both the busy recipient and its host/log.
		for (const key of receivers) if (key.startsWith("execution/")) receivers.add("agent/" + decodeURIComponent(key.split("/")[1]));
		return receivers;
	}
};

// The queue belongs to the workspace. A consumer can acknowledge the reading it
// actually handled, even if another tab has already advanced the queue.
class SensorDeliveryQueue extends EventTarget {
	get captureLock() {
		return "susi.sensor." + this.sensor + (this.vfs.databaseName === "vfs" ? "" : ":" + this.vfs.databaseName);
	}

	constructor(vfs, sensor) {
		super();
		this.vfs = vfs;
		this.sensor = sensor;
		this.path = `/Sensors/${sensor}.json`;
		try {
			this.channel = new BroadcastChannel(`${vfs.databaseName}:${this.path}`);
			this.channel.onmessage = event => this.notify(event.data);
		} catch { /* The configuration page also reads the queue on focus. */ }
	}

	async stored() {
		try { return JSON.parse(await this.vfs.getasync(this.path)); }
		catch (error) {
			if (error === "Key not found" || error?.code === "ENOENT") return [];
			throw error;
		}
	}

	async retained() {
		const rows = await this.stored();
		const now = Date.now();
		const expired = rows.filter(row => sensorExpiry(row) <= now);
		return expired.length ? this.removeReadings(expired) : rows;
	}

	// Remove only the observed IDs and their snapshots in the same commit.
	async removeReadings(readings) {
		const ids = new Set(readings.map(row => row.id));
		const files = readings.flatMap(row => this.snapshotPaths(row).map(path => ({ action: "remove", path })));
		const remaining = await this.vfs.fileSystem.updateWithFiles(this.path, source =>
			JSON.stringify(JSON.parse(source ?? "[]").filter(row => !ids.has(row.id))), files);
		this.changed();
		return JSON.parse(remaining);
	}

	async readings() { return (await this.retained()).filter(row => chatReadingAvailable(row)); }

	// Schedule the next actual expiry even while capture is off. Reopening or
	// focusing a workspace catches up after browser suspension.
	maintain(signal) {
		let timer, revision = 0;
		const schedule = async () => {
			const version = ++revision;
			clearTimeout(timer);
			try {
				const rows = await this.retained();
				if (version !== revision || signal.aborted) return;
				const next = rows.reduce((time, row) => Math.min(time, sensorExpiry(row)), Infinity);
				const delay = Math.min(next - Date.now(), this.channel ? Infinity : 30000);
				if (Number.isFinite(delay)) timer = setTimeout(schedule, Math.max(1, delay));
			} catch (error) {
				if (version !== revision || signal.aborted) return;
				console.warn("Could not expire readings for " + this.sensor, error);
				timer = setTimeout(schedule, 30000);
			}
		};
		this.addEventListener("change", schedule, { signal });
		window.addEventListener("pageshow", schedule, { signal });
		window.addEventListener("focus", schedule, { signal });
		signal.addEventListener("abort", () => { clearTimeout(timer); this.channel?.close(); this.channel = null; }, { once: true });
		schedule();
	}

	notify(reading) {
		if (reading) this.dispatchEvent(new CustomEvent("deliver", { detail: reading }));
		this.dispatchEvent(new Event("change"));
	}

	changed(reading = null) {
		this.channel?.postMessage(reading);
		this.notify(reading);
	}

	snapshotPath(id, before = false) { return `/Sensors/${this.sensor}/${id}${before ? "-before" : ""}.jpg`; }

	snapshotPaths(reading) {
		if (!reading || !/^[a-f0-9-]{36}$/i.test(reading.id)) return [];
		const paths = [];
		if (reading.beforeImagePath === this.snapshotPath(reading.id, true)) paths.push(reading.beforeImagePath);
		if (reading.imagePath === this.snapshotPath(reading.id)) paths.push(reading.imagePath);
		return paths;
	}

	async readSnapshot(reading, path = reading?.imagePath) {
		if (!this.snapshotPaths(reading).includes(path)) return;
		try { return await this.vfs.getasync(path); }
		catch (error) {
			if (error !== "Key not found" && error?.code !== "ENOENT") throw error;
		}
	}

	async imageAttachments(reading, signal) {
		const paths = this.snapshotPaths(reading);
		if (paths.length !== (reading.beforeImagePath ? 2 : 1)) return;
		const files = await Promise.all(paths.map(path => this.readSnapshot(reading, path)));
		if (files.some(file => !file)) return;
		return Promise.all(files.map((file, index) => {
			const suffix = files.length === 2 ? ["-before", "-after"][index] : "";
			return documentAttachments.readImage(new File([file], this.sensor + suffix + ".jpg", { type: "image/jpeg" }), signal);
		}));
	}

	async deliver(payload, capturedAt, signal, snapshot, beforeSnapshot) {
		const data = typeof payload === "string" ? { text: payload } : payload;
		const text = data.text.trim();
		if (!text) return;
		const config = await new WorkspaceConfigStore(this.vfs).read();
		const retentionSeconds = sensorRetention(this.retentionSeconds ?? config.pages?.sensorRetention?.[this.sensor], this.sensor);
		const reading = { ...data, id: crypto.randomUUID(), sensor: this.sensor, capturedAt, text,
			automationPrompt: SensorCatalog.prompt(this.sensor, config.pages?.sensorPrompts), agentReceipts: [] };
		if (this.sensor === "microphone") reading.retentionSeconds = retentionSeconds;
		const enqueue = source => {
			signal?.throwIfAborted();
			const readings = JSON.parse(source ?? "[]");
			const now = Date.now();
			reading.graceUntil = now + 60000;
			reading.expiresAt = now + retentionSeconds * 1000;
			readings.push(reading);
			return JSON.stringify(readings);
		};
		if (snapshot) {
			reading.imagePath = this.snapshotPath(reading.id);
			const files = [{ action: "create", path: reading.imagePath, value: snapshot }];
			if (beforeSnapshot) {
				reading.beforeImagePath = this.snapshotPath(reading.id, true);
				files.push({ action: "create", path: reading.beforeImagePath, value: beforeSnapshot });
			}
			await this.vfs.fileSystem.updateWithFiles(this.path, enqueue, files);
		} else await this.vfs.update(this.path, enqueue);
		this.changed(reading);
	}

	async acknowledge(id) {
		const [first] = await this.readings();
		if (!first || first.id !== id) return false;
		let dismissed = false;
		await this.vfs.update(this.path, source => {
			const rows = JSON.parse(source ?? "[]");
			const next = rows.find(row => chatReadingAvailable(row));
			if (!next || next.id !== id) return source ?? "[]";
			next.dismissedAt = Date.now();
			dismissed = true;
			return JSON.stringify(rows);
		});
		if (dismissed) this.changed();
		return dismissed;
	}
}

function sensorChangeExcerpt(content, offset) {
	if (!content) return "(empty)";
	const start = Math.max(0, offset - 60), end = Math.min(content.length, offset + 220);
	return (start ? "…" : "") + content.slice(start, end) + (end < content.length ? "…" : "");
}

function sensorChangeExcerpts(previous, current) {
	let offset = 0;
	while (offset < previous.length && previous[offset] === current[offset]) offset++;
	return { before: sensorChangeExcerpt(previous, offset), after: sensorChangeExcerpt(current, offset) };
}

// Segment the PCM stream by sample count so a delayed background tab still
// measures the pause in the recording rather than in wall-clock time.
function microphoneSegments(sampleRate, thresholdDb, pauseMs, maxBytes, onBegin, onClip, onLimit) {
	const thresholdSquared = (32767 * 10 ** (thresholdDb / 20)) ** 2;
	const pauseSamples = sampleRate * pauseMs / 1000;
	let chunks = [], length = 0, quiet = 0, capturedAt;
	return chunk => {
		let sum = 0;
		for (const sample of chunk) sum += sample * sample;
		const loud = sum > thresholdSquared * chunk.length;
		if (!length) {
			if (!loud) return;
			capturedAt = new Date().toISOString();
			onBegin();
		}
		length += chunk.length;
		quiet = loud ? 0 : quiet + chunk.length;
		if (chunks && (length * 2 + 44 > maxBytes || length > sampleRate * 1800)) {
			chunks = null;
			onLimit();
		}
		chunks?.push(chunk);
		if (quiet < pauseSamples) return;
		const audio = chunks && stt.microphoneWave(chunks, length * 2, sampleRate);
		chunks = [];
		length = quiet = 0;
		onClip({ audio, capturedAt });
	};
}

class MicrophoneSensor extends EventTarget {
	constructor(vfs, queue) {
		super();
		this.vfs = vfs;
		this.queue = queue;
		this.activity = "Off";
		this.pending = 0;
		this.error = "";
	}

	updated() { this.dispatchEvent(new Event("change")); }

	stop(error = "") {
		const session = this.session;
		if (!session) return;
		this.session = null;
		session.controller.abort();
		clearTimeout(session.restart);
		session.recognition?.abort();
		session.clips.length = 0;
		session.source?.disconnect();
		session.recorder?.disconnect();
		session.recorder?.port.close();
		for (const track of session.stream?.getTracks() ?? []) track.stop();
		session.context?.close().catch(() => {});
		stt.close();
		this.activity = "Off";
		this.pending = 0;
		this.error = error;
		this.updated();
	}

	async start(thresholdDb, pauseMs) {
		if (this.session) return;
		const session = this.session = { controller: new AbortController(), clips: [] };
		const { signal } = session.controller;
		this.activity = "Starting";
		this.error = "";
		this.updated();
		try {
			stt.watchSettings(this.vfs, () => {
				if (!signal.aborted) this.stop("Transcription settings changed. Turn on the microphone to use the saved method.");
			}, signal);
			const settings = await stt.activeSettings(this.vfs);
			signal.throwIfAborted();
			if (!settings) throw new Error("Configure speech to text in Voice Models, then turn the sensor on again.");
			if (settings.provider === "system") {
				this.listenWithSystem(session, settings.language);
				return;
			}
			const Audio = globalThis.AudioContext || globalThis.webkitAudioContext;
			if (!Audio || !globalThis.AudioWorkletNode || !navigator.mediaDevices?.getUserMedia) {
				throw new Error("Microphone capture requires a supported browser on HTTPS or localhost.");
			}
			session.context = new Audio();
			await this.listen(session, settings, thresholdDb, pauseMs);
		} catch (error) {
			if (!signal.aborted) this.stop(error.name === "NotAllowedError" ?
				"Allow microphone access in your browser, then turn the sensor on again." : error.message || String(error));
		}
	}

	listenWithSystem(session, language) {
		const { signal } = session.controller;
		let delivery = Promise.resolve(), startedAt, quickEnds = 0;
		const recognition = session.recognition = stt.createSystemRecognition(language, text => {
			const capturedAt = new Date().toISOString();
			delivery = delivery.then(() => {
				if (!signal.aborted) return this.queue.deliver(text, capturedAt, signal);
			}).catch(error => { if (!signal.aborted) this.stop(error.message || String(error)); });
		}, error => { if (!signal.aborted) this.stop(error.message); });
		const activity = label => {
			if (signal.aborted) return;
			this.activity = label;
			this.updated();
		};
		const start = () => {
			if (signal.aborted) return;
			startedAt = Date.now();
			try { recognition.start(); }
			catch (error) { this.stop(error.message || String(error)); }
		};
		recognition.onstart = () => activity("Listening");
		recognition.onspeechstart = () => activity("Recording");
		recognition.onspeechend = () => activity("Listening");
		recognition.onend = () => {
			if (signal.aborted) return;
			// Some system services end even a continuous session after a pause.
			quickEnds = Date.now() - startedAt < 1000 ? quickEnds + 1 : 0;
			if (quickEnds >= 3) return this.stop("System speech recognition keeps disconnecting. Check the transcription method in Voice Models.");
			activity("Starting");
			session.restart = setTimeout(start, 250);
		};
		activity("Waiting for microphone access");
		start();
	}

	async listen(session, settings, thresholdDb, pauseMs) {
		const { context, controller: { signal } } = session;
		signal.throwIfAborted();
		this.activity = "Waiting for microphone access";
		this.updated();
		const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
		if (signal.aborted) {
			for (const track of stream.getTracks()) track.stop();
			return;
		}
		session.stream = stream;
		for (const track of stream.getAudioTracks()) {
			track.addEventListener("ended", () => this.stop("Microphone disconnected. Reconnect it and turn the sensor on again."), { signal });
		}
		await context.resume();
		signal.throwIfAborted();
		await stt.loadMicrophoneWorklet(context);
		signal.throwIfAborted();
		const recorder = session.recorder = new AudioWorkletNode(context, "susi-microphone", {
			channelCount: 1, channelCountMode: "explicit"
		});
		recorder.addEventListener("processorerror", () => this.stop("Audio processing stopped. Turn the sensor on to retry."), { signal });
		const receive = microphoneSegments(context.sampleRate, thresholdDb, pauseMs, stt.maxRecordingBytes(settings), () => {
			this.activity = "Recording";
			this.updated();
		}, clip => {
			this.activity = "Listening";
			// Bound raw audio in memory when the transcriber falls behind.
			if (!clip.audio) {
				this.updated();
				return;
			}
			if (session.clips.length >= 4) {
				this.error = "Transcription is behind. One recording was skipped.";
			} else {
				session.clips.push(clip);
				this.pending++;
				this.transcribeClips(session, settings);
			}
			this.updated();
		}, () => {
			this.activity = "Waiting for a pause";
			this.error = "Recording exceeded the transcription size limit and was discarded.";
			this.updated();
		});
		recorder.port.onmessage = ({ data }) => { if (!signal.aborted && data?.length) receive(data); };
		session.source = context.createMediaStreamSource(stream);
		session.source.connect(recorder);
		recorder.connect(context.destination); // The worklet outputs silence.
		this.activity = "Listening";
		this.updated();
	}

	async transcribeClips(session, settings) {
		if (session.transcribing) return;
		session.transcribing = true;
		const { signal } = session.controller;
		try {
			while (session.clips.length && !signal.aborted) {
				const { audio, capturedAt } = session.clips.shift();
				const text = await stt.transcribe(this.vfs, settings, audio, message => {
					if (signal.aborted || settings.provider !== "browser") return;
					session.transcription = message;
					this.updated();
				}, signal, { allowEmpty: true });
				signal.throwIfAborted();
				session.transcription = "";
				await this.queue.deliver(text, capturedAt, signal);
				if (signal.aborted) return;
				this.pending--;
				this.updated();
			}
		} catch (error) {
			if (!signal.aborted) this.stop(error.message || String(error));
		} finally { session.transcribing = false; }
	}
}
