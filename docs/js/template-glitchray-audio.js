(globalThis.document?.currentScript?.susiSource || (run => run.call(globalThis)))(function () { /* susi source */
"use strict";

globalThis.createGlitchrayAudio = function (button) {
	const note = (type, from, to, duration, volume, delay = 0) => ({ type, from, to, duration, volume, delay });
	const cues = {
		enable: [note("sine", 520, 670, .12, .15)],
		build: [note("triangle", 340, 540, .09, .16)],
		upgrade: [note("triangle", 460, 710, .09, .14), note("sine", 680, 910, .12, .12, .08)],
		wave: [note("triangle", 190, 310, .15, .16), note("sine", 310, 460, .18, .16, .12)],
		pulse: [note("triangle", 460, 225, .06, .12)],
		cryo: [note("sine", 900, 520, .10, .13)],
		nova: [note("triangle", 175, 53, .16, .24)],
		arc: [note("square", 490, 260, .065, .065), note("triangle", 730, 390, .08, .10, .035)],
		lance: [note("sawtooth", 350, 103, .10, .075), note("sine", 165, 70, .16, .16)],
		leak: [note("triangle", 175, 94, .15, .20)],
		boss: [note("sawtooth", 100, 145, .28, .10), note("triangle", 130, 170, .27, .16, .19)],
		clear: [note("sine", 440, 520, .12, .14), note("triangle", 590, 710, .17, .15, .12)],
		win: [note("sine", 440, 480, .14, .15), note("sine", 550, 595, .16, .15, .12), note("triangle", 660, 790, .24, .17, .24)],
		loss: [note("triangle", 280, 170, .18, .19), note("sine", 155, 74, .26, .19, .14)]
	};
	// At double speed, many towers can fire during one frame.
	const cooldowns = { pulse: .095, cryo: .11, nova: .16, arc: .13, lance: .16, leak: .2 };
	const Context = globalThis.AudioContext || globalThis.webkitAudioContext;
	const voices = new Set();
	const nextCue = new Map();
	let context, output, enabled = false, generation = 0;

	function stop() {
		for (const voice of voices) voice.stop();
		voices.clear();
		nextCue.clear();
	}

	function play(cue) {
		const notes = cues[cue];
		if (!enabled || !notes || context?.state !== "running" || document.hidden) return;
		const now = context.currentTime;
		if (now < (nextCue.get(cue) ?? 0)) return;
		if (cooldowns[cue]) nextCue.set(cue, now + cooldowns[cue]);
		for (const { type, from, to, duration, volume, delay } of notes) {
			const start = now + delay, end = start + duration;
			const voice = context.createOscillator(), envelope = context.createGain();
			voice.type = type;
			voice.frequency.setValueAtTime(from, start);
			voice.frequency.exponentialRampToValueAtTime(to, end);
			envelope.gain.setValueAtTime(.0001, start);
			envelope.gain.exponentialRampToValueAtTime(volume, start + .012);
			envelope.gain.exponentialRampToValueAtTime(.0001, end);
			voice.connect(envelope);
			envelope.connect(output);
			voices.add(voice);
			voice.onended = () => {
				voices.delete(voice);
				voice.disconnect();
				envelope.disconnect();
			};
			voice.start(start);
			voice.stop(end);
		}
	}

	function updateButton(title = enabled ? "Turn game sound off" : "Turn game sound on") {
		button.setAttribute("aria-pressed", String(enabled));
		button.title = title;
	}

	if (Context) {
		button.disabled = false;
		button.addEventListener("click", async () => {
			const request = ++generation;
			enabled = !enabled;
			updateButton();
			if (!enabled) {
				if (output) output.gain.value = 0;
				stop();
				return;
			}
			try {
				if (!context || context.state === "closed") {
					context = new Context();
					output = context.createGain();
					output.gain.value = 0;
					output.connect(context.destination);
				}
				if (context.state !== "running") await context.resume();
				if (request !== generation) return;
				if (context.state !== "running") throw new Error("Audio is suspended.");
				output.gain.value = .4;
				play("enable");
			} catch {
				if (request !== generation) return;
				enabled = false;
				if (output) output.gain.value = 0;
				stop();
				updateButton("Audio could not start. Click to try again.");
			}
		});
	} else updateButton("Game sound requires Web Audio support.");

	return { play, stop };
};

/* end susi source */
});
