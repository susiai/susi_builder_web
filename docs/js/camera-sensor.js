"use strict";

// Compare brightness and signed horizontal/vertical edges between sampled frames.
// The gradient of the frame difference equals the difference of the frame gradients.
function cameraFrameDelta(rgba, previous, width) {
	const luma = new Uint8Array(rgba.length / 4);
	for (let i = 0, p = 0; i < luma.length; i++, p += 4) {
		luma[i] = (77 * rgba[p] + 150 * rgba[p + 1] + 29 * rgba[p + 2]) >> 8;
	}
	if (!previous || previous.length !== luma.length) return { luma, percent: null };
	let changed = 0;
	for (let i = 0; i < luma.length; i++) {
		const delta = luma[i] - previous[i];
		const dx = i % width ? delta - (luma[i - 1] - previous[i - 1]) : 0;
		const dy = i >= width ? delta - (luma[i - width] - previous[i - width]) : 0;
		// Ignore small fluctuations from webcam noise and video compression.
		if (Math.abs(delta) >= 24 || Math.abs(dx) >= 32 || Math.abs(dy) >= 32) changed++;
	}
	return { luma, percent: 100 * changed / luma.length };
}

function drawCameraFrame(context, source, maxWidth, maxHeight) {
	const sourceWidth = source.videoWidth || source.width, sourceHeight = source.videoHeight || source.height;
	const scale = Math.min(1, maxWidth / sourceWidth, maxHeight / sourceHeight);
	const width = Math.max(1, Math.round(sourceWidth * scale));
	const height = Math.max(1, Math.round(sourceHeight * scale));
	const { canvas } = context;
	if (canvas.width !== width || canvas.height !== height) {
		canvas.width = width;
		canvas.height = height;
	}
	context.drawImage(source, 0, 0, width, height);
}

function frameJpeg(canvas) {
	return new Promise((resolve, reject) => canvas.toBlob(blob => {
		if (blob) resolve(blob);
		else reject(new Error("Could not save the snapshot. Turn the sensor on to retry."));
	}, "image/jpeg", 0.75));
}

class ImageChangeSensor extends EventTarget {
	constructor(queue) {
		super();
		this.queue = queue;
		this.name = queue.sensor;
		this.surface = { screen: "monitor", window: "window" }[this.name];
		this.activity = "Off";
		this.percent = null;
		this.error = "";
	}

	update(activity, percent = null) {
		this.activity = activity;
		this.percent = percent;
		this.dispatchEvent(new Event("change"));
	}

	stop(error = "") {
		const session = this.session;
		if (!session) return;
		this.session = null;
		session.controller.abort();
		clearTimeout(session.timer);
		for (const track of session.stream?.getTracks() ?? []) track.stop();
		session.video.srcObject = null;
		this.error = error;
		this.update("Off");
	}

	async start(threshold, intervalMs = 250) {
		if (this.session) return;
		const session = this.session = { controller: new AbortController(), video: document.createElement("video") };
		const { signal } = session.controller;
		this.error = "";
		this.update(this.surface ? "Waiting for selection" : "Waiting for camera access");
		try {
			// A display picker needs the original button gesture, before the async ownership lock.
			const selection = this.surface ? this.acquire(session) : null;
			const owner = runSensor(this.name, signal, async () => {
				await (selection || this.acquire(session));
				signal.throwIfAborted();
				await this.watch(session, threshold, intervalMs);
			});
			await Promise.all([selection, owner]);
		} catch (error) {
			if (signal.aborted) return;
			let message = error.message || String(error);
			if (error.name === "NotAllowedError") message = this.surface ?
				`Sharing was cancelled or denied. Turn on ${this.name} to choose a source again.` :
				"Allow camera access in your browser, then turn the camera on again.";
			this.stop(message);
		}
	}

	async acquire(session) {
		const devices = navigator.mediaDevices;
		let stream;
		if (this.surface) {
			if (!devices?.getDisplayMedia) throw new Error("Open Sensors on HTTPS or localhost in a desktop browser with screen sharing.");
			stream = await devices.getDisplayMedia({ audio: false, video: { displaySurface: this.surface, frameRate: { max: 8 } },
				monitorTypeSurfaces: this.surface === "monitor" ? "include" : "exclude", surfaceSwitching: "exclude" });
		} else {
			if (!devices?.getUserMedia) throw new Error("Open Sensors on HTTPS or localhost to use your webcam.");
			stream = await devices.getUserMedia({ audio: false, video: {
				width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 8 }
			} });
		}
		if (session.controller.signal.aborted) {
			for (const track of stream.getTracks()) track.stop();
			return;
		}
		session.stream = stream;
	}

	checkSurface(track) {
		if (!this.surface) return;
		const actual = track.getSettings().displaySurface;
		if (!actual) throw new Error("This browser could not identify the shared source. Try a desktop browser that reports the selected surface.");
		if (actual !== this.surface) throw new Error(this.surface === "monitor" ?
			"Choose an entire screen in the sharing picker." : "Choose one application window in the sharing picker.");
	}

	async watch(session, threshold, intervalMs) {
		const { stream, video, controller: { signal } } = session;
		const [track] = stream.getVideoTracks();
		if (!track || track.readyState === "ended") throw new Error(`No live ${this.name} capture. Turn the sensor on to retry.`);
		this.checkSurface(track);
		track.addEventListener("ended", () => this.stop(this.surface ? "Sharing ended." : "Camera disconnected. Reconnect it and turn the sensor on again."), { signal });
		video.addEventListener("error", () => this.stop("Video playback stopped. Turn the sensor on to retry."), { signal });
		video.muted = video.playsInline = true;
		video.srcObject = stream;
		this.update("Waiting for first frame");
		await video.play();
		signal.throwIfAborted();

		const canvas = document.createElement("canvas");
		const context = canvas.getContext("2d", { willReadFrequently: true });
		// Freeze each sample once. The detector and both event images share those frames.
		const frames = [document.createElement("canvas"), document.createElement("canvas")];
		let frameIndex = 0;
		let previous, lastFrame, lastFrameAt, above = false;
		const reset = () => {
			previous = lastFrame = undefined;
			above = false;
			this.update(track.muted ? "Capture paused" : "Waiting for first frame");
		};
		track.addEventListener("mute", reset, { signal });
		track.addEventListener("unmute", reset, { signal });
		video.addEventListener("resize", reset, { signal });

		const compare = async () => {
			// A paused stream can expose the same decoded frame on several timer ticks.
			const frame = video.getVideoPlaybackQuality?.().totalVideoFrames || video.currentTime;
			if (track.muted || video.readyState < 2 || !video.videoWidth) return;
			this.checkSurface(track);
			if (frame === lastFrame) {
				// Display capture may send no frames at all between slide changes.
				if (this.surface && this.percent > 0 && performance.now() - lastFrameAt >= 500) {
					above = false;
					this.update("Watching", 0);
				}
				return;
			}
			lastFrameAt = performance.now();
			lastFrame = frame;
			const before = frames[frameIndex];
			frameIndex = 1 - frameIndex;
			const after = frames[frameIndex];
			drawCameraFrame(after.getContext("2d"), video, 480, 360);
			drawCameraFrame(context, after, 128, 96);
			const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
			const { luma, percent } = cameraFrameDelta(pixels.data, previous, pixels.width);
			previous = luma;
			const crossed = percent !== null && percent >= threshold;
			const fire = crossed && !above;
			above = crossed;
			this.update(crossed ? "Change detected" : "Watching", percent);
			if (!fire) return;
			const capturedAt = new Date().toISOString();
			const [beforeJpeg, afterJpeg] = await Promise.all([frameJpeg(before), frameJpeg(after)]);
			signal.throwIfAborted();
			await this.queue.deliver({
				text: `${percent.toFixed(1)}% of the ${this.name} image changed.`,
				changedPercent: percent, thresholdPercent: threshold
			}, capturedAt, signal, afterJpeg, beforeJpeg);
		};
		const sample = async () => {
			try {
				await compare();
				// Timers can sample in background tabs. Serialize writes before the next sample.
				if (!signal.aborted) session.timer = setTimeout(sample, intervalMs);
			} catch (error) {
				if (!signal.aborted) this.stop(error.message || String(error));
			}
		};
		await sample();
	}
}
