"use strict";

const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");

const source = ["template-glitchray-audio.js", "template-glitchray.js"]
	.map(file => readFileSync(join(__dirname, "../docs/js", file), "utf8")).join("\n");

function startGame(AudioContext) {
	const noop = () => {};
	let path = [];
	let lanes = [];
	let longestChain = 0;
	let longestLanceShot = 0;
	class RailPath {
		points = [];
		lanes = [];
		moveTo(x, y) { this.points.push([x, y]); }
		lineTo(x, y) { this.points.push([x, y]); }
		addPath(lane) { this.lanes.push(lane.points); }
	}
	const drawing = new Proxy({
		createLinearGradient: () => ({ addColorStop: noop }),
		beginPath() { path = []; },
		moveTo(x, y) { path.push([x, y]); },
		lineTo(x, y) { path.push([x, y]); },
		stroke(rail) {
			if (rail?.lanes.length) lanes = rail.lanes;
			if (this.lineWidth === 2.8) longestChain = Math.max(longestChain, path.length - 1);
			if (this.lineWidth === 4 && path.length === 2) {
				const [[x1, y1], [x2, y2]] = path;
				longestLanceShot = Math.max(longestLanceShot, Math.hypot(x2 - x1, y2 - y1));
			}
		}
	}, {
		get: (target, name) => target[name] ?? noop
	});
	class Control {
		children = [];
		options = [];
		handlers = new Map();
		attributes = new Map();
		style = {};
		dataset = {};
		history = [];
		get textContent() { return this.history.at(-1) ?? ""; }
		set textContent(value) { this.history.push(String(value)); }
		append(...children) { this.children.push(...children); }
		replaceChildren(...children) { this.children = children; }
		add(option) { this.options.push(option); }
		addEventListener(event, callback) { this.handlers.set(event, callback); }
		emit(event) { return this.handlers.get(event)?.(); }
		setAttribute(name, value) { this.attributes.set(name, value); }
		getAttribute(name) { return this.attributes.get(name); }
		getContext() { return drawing; }
		remove() {}
	}
	const controls = new Map();
	function control(id) {
		if (!controls.has(id)) controls.set(id, new Control());
		return controls.get(id);
	}
	const arena = new Control();
	arena.querySelector = control;
	const speaker = control("#gr-audio");
	speaker.disabled = true;
	speaker.setAttribute("aria-pressed", "false");
	Object.assign(control("canvas"), { width: 960, height: 480 });
	let time = 0;
	let pendingFrame;
	vm.runInNewContext(source, {
		document: { getElementById: () => arena, createElement: () => new Control(), addEventListener: noop },
		AudioContext,
		Option: class { constructor(text) { this.textContent = text; } },
		Path2D: RailPath,
		getComputedStyle: () => ({ color: "#333", getPropertyValue: () => "monospace" }),
		performance: { now: () => time },
		requestAnimationFrame(callback) { pendingFrame = callback; return 1; },
		cancelAnimationFrame() { pendingFrame = undefined; }
	});
	return {
		control,
		get lanes() { return lanes; },
		loadout() { return control(".gr-shop").children.filter(button => !button.hidden).map(button => button.dataset.kind); },
		get longestChain() { return longestChain; },
		get longestLanceShot() { return longestLanceShot; },
		selectSector(index) {
			const select = control("#gr-sector");
			select.value = String(index);
			select.emit("change");
		},
		place(instructions) {
			if (!instructions) return;
			for (const instruction of instructions.split(", ")) {
				const [socket, kind] = instruction.split(" ");
				const button = control(".gr-shop").children.find(tower => tower.dataset.kind === kind);
				assert.equal(button.hidden, false, kind + " must be available");
				button.emit("click");
				control("#gr-pads").children[Number(socket) - 1].emit("click");
				assert.match(control("#gr-status").textContent, /built|upgraded/);
			}
		},
		playWave() {
			const action = control("#gr-action");
			action.emit("click");
			assert.equal(action.textContent, "Pause");
			for (let i = 0; pendingFrame && i < 1500; i++) {
				const frame = pendingFrame;
				pendingFrame = undefined;
				frame(time += 80);
			}
			assert.equal(pendingFrame, undefined, "a wave should finish");
			return action.textContent;
		}
	};
}

// These layouts win using only the charge available before each wave.
const campaign = [
	["4 nova, 3 pulse", "2 cryo", "1 pulse"],
	["3 nova, 2 pulse", "5 cryo", "3 nova"],
	["2 nova, 4 pulse", "2 nova, 4 pulse", "1 cryo, 5 nova"],
	["3 nova, 6 cryo", "4 nova, 4 nova", "3 nova, 5 pulse", "5 pulse, 6 cryo"],
	["3 nova, 5 nova", "3 nova, 7 pulse", "5 nova, 6 cryo, 7 pulse", "1 pulse, 1 pulse, 6 cryo"],
	["6 cryo, 3 nova, 7 pulse", "5 nova", "3 nova, 6 cryo, 1 nova", "2 cryo, 4 nova, 1 nova"],
	["7 arc, 8 arc", "3 arc, 2 nova", "7 arc, 5 nova, 4 pulse", "6 lance, 6 lance", "3 arc, 1 cryo, 8 arc"],
	["5 lance, 6 nova, 7 pulse", "5 lance, 7 pulse", "8 lance, 3 nova", "6 nova, 8 lance, 2 lance", "4 lance, 4 lance, 3 nova"],
	["4 cryo, 3 arc, 6 arc", "9 nova, 6 arc", "7 lance, 3 arc, 8 arc", "1 nova, 2 arc, 8 arc, 4 cryo", "5 lance, 9 nova, 7 lance"],
	["5 nova, 4 nova, 6 nova", "2 lance, 4 nova", "7 lance, 2 lance, 6 nova, 8 pulse", "9 lance, 5 nova, 8 pulse, 7 lance", "1 lance, 9 lance, 1 lance", "3 cryo, 3 cryo"]
];

test("all ten sectors can be won and the last wave includes Overclock's acceleration", () => {
	const game = startGame();
	for (const [index, plan] of campaign.entries()) {
		game.selectSector(index);
		assert.equal(game.control("#gr-wave").textContent, "0 / " + plan.length);
		if (index >= 6) assert.match(game.control("#gr-briefing").textContent, /A:.*B:.*C:/);
		for (const [wave, build] of plan.entries()) {
			game.place(build);
			const expected = wave < plan.length - 1 ? "Launch wave " + (wave + 2) : index === 9 ? "Play again" : "Next sector";
			assert.equal(game.playWave(), expected, "sector " + (index + 1) + ", wave " + (wave + 1));
		}
		assert.match(game.control("#gr-sector").options[index].textContent, /✓$/);
		if (index === 2 || index === 5) {
			game.control("#gr-action").emit("click");
			assert.ok(game.loadout().includes(index === 2 ? "arc" : "lance"));
			assert.match(game.control("#gr-status").textContent, /unlocked/);
		}
	}
	assert.ok(game.control("#gr-status").history.some(value => /Overclock is accelerating/.test(value)));
	assert.equal(game.control("#gr-status").textContent, "Overclock defeated. The last core is online!");
});

test("the late mazes draw switchbacks and keep the boss shortcut shorter than its flanks", () => {
	const game = startGame();
	const foldsBack = lane => lane.some(([x], index) => index > 0 && lane[index - 1][0] - x > 100);
	const length = lane => lane.slice(1).reduce((sum, [x, y], index) =>
		sum + Math.hypot(x - lane[index][0], y - lane[index][1]), 0);
	game.selectSector(7);
	assert.ok(foldsBack(game.lanes[0]), "Black Ice's outer route doubles back");
	game.selectSector(9);
	const [upper, shortcut, lower] = game.lanes;
	assert.ok(foldsBack(upper) && foldsBack(lower));
	assert.ok(length(shortcut) * 2 < Math.min(length(upper), length(lower)));
});

test("a Pulse-only opening that clears First Light fails against Copper Current armor", () => {
	const game = startGame();
	game.place("2 pulse, 4 pulse");
	assert.equal(game.playWave(), "Launch wave 2");
	game.place("2 pulse, 4 pulse");
	assert.equal(game.playWave(), "Launch wave 3");
	assert.equal(game.playWave(), "Next sector");
	game.control("#gr-action").emit("click");
	assert.equal(game.control("#gr-sector").value, "1");
	assert.equal(game.control("#gr-action").textContent, "Launch wave 1");
	game.selectSector(2);
	game.place("2 pulse, 4 pulse, 6 pulse");
	assert.equal(game.playWave(), "Launch wave 2");
	assert.equal(game.playWave(), "Retry sector");
	game.control("#gr-action").emit("click");
	assert.equal(game.control("#gr-wave").textContent, "0 / 3");
});

test("Sector select grants the sector's loadout and clears a locked tower selection on return", () => {
	const game = startGame();
	const starter = ["pulse", "cryo", "nova"];
	assert.deepEqual(game.loadout(), starter);
	game.selectSector(3);
	assert.deepEqual(game.loadout(), [...starter, "arc"]);
	game.selectSector(6);
	assert.deepEqual(game.loadout(), [...starter, "arc", "lance"]);
	const lance = game.control(".gr-shop").children.find(tower => tower.dataset.kind === "lance");
	lance.emit("click");
	game.selectSector(2);
	assert.deepEqual(game.loadout(), starter);
	lance.emit("click");
	game.control("#gr-pads").children[0].emit("click");
	assert.equal(game.control("#gr-charge").textContent, "66");
	assert.match(game.control("#gr-status").textContent, /^Pulse built/);
});

test("Arc chains through three targets and Lance reaches beyond the starter towers on winning runs", () => {
	const game = startGame();
	game.selectSector(3);
	for (const build of ["6 arc, 5 cryo", "4 nova, 3 pulse", "6 arc, 3 pulse", "4 nova, 1 pulse"]) {
		game.place(build);
		assert.notEqual(game.playWave(), "Retry sector");
	}
	assert.equal(game.control("#gr-action").textContent, "Next sector");
	assert.equal(game.longestChain, 3);

	game.selectSector(6);
	for (const build of ["6 lance, 8 nova", "3 lance, 7 pulse", "8 nova, 6 lance", "3 lance, 4 lance, 2 pulse", "1 nova, 1 nova, 7 pulse"]) {
		game.place(build);
		assert.notEqual(game.playWave(), "Retry sector");
	}
	assert.equal(game.control("#gr-action").textContent, "Next sector");
	assert.ok(game.longestLanceShot > 170, "Lance should hit beyond an upgraded Cryo's range");
});

test("the speaker starts audio on demand, plays game cues and stops the active sounds on mute", async () => {
	const contexts = [];
	const notes = [];
	function parameter() {
		return { setValueAtTime(value) { this.value = value; }, exponentialRampToValueAtTime(value) { this.endValue = value; } };
	}
	class AudioContext {
		state = "suspended";
		currentTime = 0;
		gains = [];
		constructor() { contexts.push(this); }
		async resume() { this.state = "running"; }
		createGain() {
			const node = { gain: parameter(), connect() {}, disconnect() {} };
			this.gains.push(node);
			return node;
		}
		createOscillator() {
			const node = { frequency: parameter(), connect() {}, disconnect() {},
				start() { notes.push(this); }, stop(when) { this.stopTime = when; } };
			return node;
		}
	}
	const game = startGame(AudioContext);
	const speaker = game.control("#gr-audio");
	assert.equal(speaker.disabled, false);
	assert.equal(speaker.getAttribute("aria-pressed"), "false");
	game.place("2 pulse");
	assert.equal(contexts.length, 0);

	await speaker.emit("click");
	assert.equal(speaker.getAttribute("aria-pressed"), "true");
	const [context] = contexts;
	assert.equal(context.gains[0].gain.value, .4);
	game.place("2 pulse");
	game.playWave();
	assert.ok(notes.some(note => note.frequency.endValue === 225 && note.type === "triangle"));
	assert.ok(notes.some(note => note.frequency.value === 190));
	const finalNote = notes.at(-1), count = notes.length;

	await speaker.emit("click");
	assert.equal(speaker.getAttribute("aria-pressed"), "false");
	assert.equal(context.gains[0].gain.value, 0);
	assert.equal(finalNote.stopTime, undefined);
	game.selectSector(3);
	game.place("5 cryo");
	assert.equal(notes.length, count);
	assert.equal(contexts.length, 1);
});

test("muting while Web Audio starts cancels the queued confirmation cue", async () => {
	let resume;
	let oscillatorCount = 0;
	const output = { gain: { value: 0 }, connect() {} };
	class AudioContext {
		state = "suspended";
		createGain() { return output; }
		createOscillator() { oscillatorCount++; }
		resume() {
			return new Promise(resolve => {
				resume = () => { this.state = "running"; resolve(); };
			});
		}
	}
	const speaker = startGame(AudioContext).control("#gr-audio");
	const enabling = speaker.emit("click");
	await speaker.emit("click");
	resume();
	await enabling;
	assert.equal(oscillatorCount, 0);
	assert.equal(output.gain.value, 0);
	assert.equal(speaker.getAttribute("aria-pressed"), "false");
});
