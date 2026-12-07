(globalThis.document?.currentScript?.susiSource || (run => run.call(globalThis)))(function () { /* susi source */
"use strict";

(() => {
	const arena = document.getElementById("glitchrail");
	if (!arena) return;
	const canvas = arena.querySelector("canvas");
	const ctx = canvas.getContext("2d");
	const status = arena.querySelector("#gr-status");
	if (!ctx) { status.textContent = "This game needs a browser with Canvas 2D support."; return; }
	const selector = arena.querySelector("#gr-sector");
	const sockets = arena.querySelector("#gr-pads");
	const shop = arena.querySelector(".gr-shop");
	const action = arena.querySelector("#gr-action");
	const speed = arena.querySelector("#gr-speed");
	const audio = createGlitchrayAudio(arena.querySelector("#gr-audio"));
	const coreDisplay = arena.querySelector("#gr-core");
	const chargeDisplay = arena.querySelector("#gr-charge");
	const waveDisplay = arena.querySelector("#gr-wave");
	const briefing = arena.querySelector("#gr-briefing");

	const pack = (kind, count, { lane = 0, at = 0, every = .7 } = {}) => ({ kind, count, lane, at, every });
	const wavePlan = (title, ...packs) => ({ title, packs });
	// Routes use a 12-column, 6-row circuit board. Every lane ends at the same core.
	const sectors = [
		{ name: "First Light", ink: "#49f4ee", core: 8, charge: 88,
			hint: "Place Pulse inside a bend so it can fire at two stretches of rail.",
			routes: [[[0,2],[3,2],[3,4],[7,4],[7,1],[9,1],[9,2],[11,2]]],
			pads: [[2,3],[4,3],[6,3],[8,2],[8,4]], waves: [
				wavePlan("First contact", pack("bit", 6, { every: .95 })),
				wavePlan("Fast finish", pack("bit", 6), pack("rush", 4, { at: 4.2, every: .6 })),
				wavePlan("Convoy", pack("bit", 8, { every: .46 }), pack("rush", 6, { at: 4, every: .45 }))
			] },
		{ name: "Violet Switch", ink: "#b79bff", core: 8, charge: 92,
			hint: "Rush packets cross the straights fast. Slow them with Cryo on a turn.",
			routes: [[[0,1],[4,1],[4,3],[7,3],[7,2],[11,2]]],
			pads: [[1.5,2],[3,2],[5,2],[6,4],[8.5,3]], waves: [
				wavePlan("Breakaway", pack("rush", 11, { every: .45 })),
				wavePlan("Two sprints", pack("rush", 8, { every: .36 }), pack("rush", 8, { at: 4, every: .3 })),
				wavePlan("Slipstream", pack("bit", 9, { every: .48 }), pack("rush", 13, { at: 1.7, every: .32 }))
			] },
		{ name: "Copper Current", ink: "#ffb06a", core: 8, charge: 98,
			hint: "Shell armor absorbs part of each hit. Nova blasts get through it.",
			routes: [[[0,4],[2,4],[2,1],[5,1],[5,3],[8,3],[8,4],[11,4]]],
			pads: [[1,2],[3,2],[4,3],[6,2],[7,4],[9.5,3]], waves: [
				wavePlan("Armored escort", pack("shell", 5, { every: .95 }), pack("bit", 7, { at: .55 })),
				wavePlan("Steel column", pack("shell", 10, { every: .55 }), pack("rush", 7, { at: 4.2, every: .42 })),
				wavePlan("Break the line", pack("shell", 13, { every: .48 }), pack("rush", 10, { at: 2, every: .35 }))
			] },
		{ name: "Glass Narrows", ink: "#82ffb1", core: 7, charge: 105,
			hint: "Place Arc near the merge so its lightning can jump between the two lanes.",
			routes: [[[0,0],[4,0],[4,2.5],[8,2.5],[8,3.5],[11,3.5]], [[0,5],[5,5],[5,2.5],[8,2.5],[8,3.5],[11,3.5]]],
			pads: [[2,1],[3,4],[5.2,1.25],[6.2,3.8],[7.2,1.3],[9.3,2.4]], waves: [
				wavePlan("Split signal", pack("bit", 8), pack("shell", 5, { at: .6 }), pack("rush", 9, { lane: 1, at: 1.3 })),
				wavePlan("Opposite ends", pack("shell", 7, { lane: 1 }), pack("rush", 9, { at: 1.8, every: .4 })),
				wavePlan("At the merge", pack("rush", 12, { lane: 1, every: .37 }), pack("bit", 12, { at: .7, every: .38 })),
				wavePlan("Narrow escape", pack("shell", 11, { every: .44 }), pack("rush", 14, { lane: 1, at: 1, every: .3 }))
			] },
		{ name: "Magenta Drift", ink: "#fe82d4", core: 7, charge: 112,
			hint: "The upper lane is shorter. Read the wave briefing and split your opening charge.",
			routes: [[[0,0],[6,0],[6,1.3],[9,1.3],[9,2.5],[11,2.5]], [[0,5],[3,5],[3,3.3],[5,3.3],[5,4.8],[8.5,4.8],[8.5,2.5],[11,2.5]]],
			pads: [[2,1.15],[3.9,2.15],[4.05,4.45],[6.5,3.25],[7.8,2.1],[9.7,.4],[10.2,3.6]], waves: [
				wavePlan("High road", pack("rush", 12, { every: .4 }), pack("shell", 6, { lane: 1, at: .7 })),
				wavePlan("Low convoy", pack("shell", 12, { lane: 1, every: .5 }), pack("bit", 10, { at: 2, every: .38 })),
				wavePlan("Closing speed", pack("rush", 14, { every: .29 }), pack("rush", 14, { lane: 1, at: .65, every: .33 })),
				wavePlan("Cutoff", pack("shell", 14, { every: .43 }), pack("rush", 18, { lane: 1, at: .8, every: .29 }))
			] },
		{ name: "Ghost Cache", ink: "#89baff", core: 7, charge: 128,
			hint: "Jammers dampen Nova blasts and slow nearby towers. Spread your defenses and use Pulse to pick them off.",
			routes: [[[0,0],[3,0],[3,1.65],[7.8,1.65],[7.8,2.5],[11,2.5]], [[0,5],[4,5],[4,3.65],[8.8,3.65],[8.8,2.5],[11,2.5]]],
			pads: [[2,1.4],[4.8,.55],[5.8,2.65],[7,.5],[7,4.75],[9.3,1],[10,4]], waves: [
				wavePlan("Interference", pack("jam", 4, { every: 1.65 }), pack("rush", 9, { lane: 1, at: 1.2, every: .53 }), pack("bit", 5, { at: 4 })),
				wavePlan("Signal drop", pack("shell", 10, { lane: 1, every: .51 }), pack("jam", 5, { lane: 1, at: .3, every: 1.1 }), pack("bit", 10, { at: 1.8 })),
				wavePlan("White noise", pack("rush", 15, { every: .32 }), pack("jam", 7, { at: .2, every: .9 }), pack("shell", 9, { lane: 1, at: .65 })),
				wavePlan("Dead air", pack("shell", 13, { every: .45 }), pack("jam", 7, { at: .4, every: .83 }), pack("rush", 16, { lane: 1, every: .31 }))
			] },
		{ name: "Acid Cascade", ink: "#cbf86d", core: 6, charge: 146,
			hint: "The stair-step lanes reconnect near the core. Put Arc beside the merge to cover traffic from all three.",
			routes: [
				[[0,0],[2.15,0],[2.15,1.35],[4.15,1.35],[4.15,0],[6.35,0],[6.35,1.28],[8.65,1.28],[8.65,2.5],[11,2.5]],
				[[0,2.5],[2.9,2.5],[2.9,3.65],[4.92,3.65],[4.92,2.5],[11,2.5]],
				[[0,5],[5.8,5],[5.8,3.85],[7.75,3.85],[7.75,5],[9.65,5],[9.65,2.5],[11,2.5]]
			],
			pads: [[1.05,1.25],[1.65,3.7],[4,2.5],[5.25,1.32],[6.55,4.95],[7,3.14],[9.5,1.2],[10.55,3.75]], waves: [
				wavePlan("Triple feed", pack("bit", 8), pack("rush", 7, { lane: 1, at: .4, every: .51 }), pack("jam", 1, { lane: 1, at: 3.2 }), pack("shell", 4, { lane: 2, at: 1.4 })),
				wavePlan("Fast center", pack("rush", 16, { lane: 1, every: .29 }), pack("jam", 5, { at: 1.5, every: 1.1 }), pack("bit", 10, { lane: 2 })),
				wavePlan("Flanking armor", pack("shell", 10, { every: .55 }), pack("shell", 10, { lane: 2, at: .45, every: .55 }), pack("rush", 10, { lane: 1, at: 2.1 })),
				wavePlan("Three-way jam", pack("jam", 6, { every: .83 }), pack("jam", 6, { lane: 2, at: .3, every: .88 }), pack("rush", 19, { lane: 1, every: .28 })),
				wavePlan("Overflow", pack("shell", 12, { every: .44 }), pack("rush", 18, { lane: 1, at: .8, every: .25 }), pack("jam", 9, { lane: 2, every: .58 }))
			] },
		{ name: "Black Ice", ink: "#72dafa", core: 6, charge: 154,
			hint: "Lane A doubles back. Lane C starts deep inside the board, so reinforce the lower shortcut.",
			routes: [
				[[0,0],[5.35,0],[5.35,1.1],[2,1.1],[2,2.16],[7.85,2.16],[7.85,.34],[10.45,.34],[10.45,3.1],[11,3.1]],
				[[0,3.45],[4.9,3.45],[4.9,4.26],[7.05,4.26],[7.05,3.1],[11,3.1]],
				[[3.8,5],[8.55,5],[8.55,3.1],[11,3.1]]
			],
			pads: [[1.05,1.08],[2.1,4.55],[3.6,2.8],[6.55,1.05],[6,3.12],[7.95,3.96],[9.55,1.8],[9.72,4.35]], waves: [
				wavePlan("Quick entry", pack("rush", 8, { lane: 1, every: .49 }), pack("shell", 4, { lane: 2, at: .8, every: .87 }), pack("jam", 4, { at: 1.75, every: .91 }), pack("bit", 6, { lane: 1, at: 4 })),
				wavePlan("Blindsided", pack("rush", 12, { every: .38 }), pack("jam", 6, { lane: 2, at: .5, every: .83 }), pack("bit", 10, { lane: 1, at: 2.8, every: .38 })),
				wavePlan("Hard freeze", pack("shell", 13, { lane: 1, every: .42 }), pack("jam", 8, { lane: 1, at: .1, every: .73 }), pack("rush", 17, { lane: 2, every: .31 })),
				wavePlan("Double sprint", pack("rush", 19, { every: .26 }), pack("rush", 18, { lane: 1, at: .9, every: .28 }), pack("shell", 10, { lane: 2, at: .5 })),
				wavePlan("No clear lane", pack("jam", 10, { every: .58 }), pack("rush", 23, { lane: 1, every: .24 }), pack("shell", 16, { lane: 2, at: .7, every: .4 }))
			] },
		{ name: "Redshift", ink: "#ff808f", core: 5, charge: 164,
			hint: "The three routes weave through one another. Put Arc near a crossing to hit packets on different lanes.",
			routes: [
				[[0,0],[3.1,0],[3.1,3.9],[6.2,3.9],[6.2,.25],[9.35,.25],[9.35,4.55],[10.5,4.55],[10.5,2.5],[11,2.5]],
				[[0,2.5],[4.55,2.5],[4.55,1.45],[8.15,1.45],[8.15,2.5],[11,2.5]],
				[[0,5],[4.35,5],[4.35,.5],[5.15,.5],[5.15,3.05],[7.45,3.05],[7.45,4.85],[8.5,4.85],[8.5,2.5],[11,2.5]]
			],
			pads: [[1.3,1.2],[1.6,3.75],[3.72,1.02],[3.72,3.2],[5.52,4.73],[6.86,2.25],[6.84,4.46],[9.93,3.56],[10.15,1.25]], waves: [
				wavePlan("Pinch", pack("rush", 9, { every: .48 }), pack("rush", 8, { lane: 2, at: .9, every: .49 }), pack("jam", 4, { lane: 1, at: 1.25, every: 1.08 }), pack("bit", 8, { lane: 1, at: 5 })),
				wavePlan("Fast armor", pack("shell", 13, { lane: 1, every: .38 }), pack("rush", 14, { at: .7, every: .32 }), pack("rush", 15, { lane: 2, at: 1.4, every: .32 })),
				wavePlan("Interlocked", pack("shell", 13, { every: .41 }), pack("jam", 9, { lane: 1, every: .58 }), pack("rush", 22, { lane: 2, at: .45, every: .24 })),
				wavePlan("Double blackout", pack("jam", 11, { every: .57 }), pack("jam", 11, { lane: 2, at: .6, every: .56 }), pack("shell", 16, { lane: 1, every: .37 })),
				wavePlan("Core squeeze", pack("shell", 15, { every: .37 }), pack("rush", 27, { lane: 1, every: .21 }), pack("jam", 12, { lane: 2, at: .2, every: .52 }))
			] },
		{ name: "Overclock", ink: "#ffd172", core: 5, charge: 174,
			hint: "The outer routes curl around the board, but lane B cuts straight past them. Keep Cryo or Lance on the boss shortcut.",
			routes: [
				[[0,0],[4.95,0],[4.95,.85],[1.65,.85],[1.65,1.6],[6.25,1.6],[6.25,.25],[9.18,.25],[9.18,1.42],[8.02,1.42],[8.02,2.5],[11,2.5]],
				[[3.1,2.24],[6.88,2.24],[6.88,2.5],[11,2.5]],
				[[0,5],[5.5,5],[5.5,4.18],[1.9,4.18],[1.9,3.55],[6.68,3.55],[6.68,4.98],[9.26,4.98],[9.26,3.68],[10.4,3.68],[10.4,2.5],[11,2.5]]
			],
			pads: [[.83,1.86],[2.35,2.66],[.91,3.78],[4.85,2.9],[7.18,1.15],[7.42,3.41],[7.94,4.31],[10.05,1.38],[10.05,4.54]], waves: [
				wavePlan("Lockstep", pack("shell", 7, { every: .65 }), pack("rush", 10, { lane: 1, every: .47 }), pack("jam", 5, { lane: 2, at: .65, every: .83 })),
				wavePlan("Pressure shift", pack("rush", 20, { at: .5, every: .26 }), pack("shell", 16, { lane: 2, every: .39 }), pack("jam", 10, { lane: 1, at: 1.5, every: .58 })),
				wavePlan("Choke point", pack("jam", 11, { every: .54 }), pack("rush", 24, { lane: 1, every: .22 }), pack("shell", 17, { lane: 2, at: .7, every: .36 })),
				wavePlan("Triple surge", pack("rush", 21, { every: .24 }), pack("jam", 12, { lane: 1, at: .45, every: .5 }), pack("rush", 22, { lane: 2, every: .24 })),
				wavePlan("Core siege", pack("shell", 18, { every: .36 }), pack("shell", 16, { lane: 2, at: .3, every: .36 }), pack("jam", 14, { lane: 1, every: .5 })),
				wavePlan("The Overclock", pack("boss", 1, { lane: 1, at: .6 }), pack("rush", 17, { lane: 1, every: .32 }), pack("jam", 12, { at: .35, every: .48 }), pack("shell", 16, { lane: 2, every: .35 }))
			] }
	];
	const towers = {
		pulse: { name: "Pulse", role: "Rapid fire", cost: 32, range: 143, damage: 10, cycle: .40 },
		cryo: { name: "Cryo", role: "Slow field", cost: 42, range: 152, damage: 7, cycle: .48 },
		nova: { name: "Nova", role: "Area burst", cost: 54, range: 130, damage: 23, cycle: .91 },
		arc: { name: "Arc", role: "Chain lightning", unlockSector: 4, cost: 58, range: 148, damage: 20, cycle: .65 },
		lance: { name: "Lance", role: "Long-range pierce", unlockSector: 7, cost: 68, range: 222, damage: 55, cycle: 1.7 }
	};
	const traffic = {
		bit: { name: "Bit", hp: 24, speed: 73, size: 9, reward: 4, leak: 1 },
		rush: { name: "Rush", hp: 19, speed: 113, size: 8, reward: 3, leak: 1 },
		shell: { name: "Shell", hp: 64, speed: 61, size: 13, reward: 6, leak: 2, armor: 5 },
		jam: { name: "Jammer", hp: 45, speed: 86, size: 11, reward: 5, leak: 2, blastScale: .65 },
		boss: { name: "Overclock", hp: 720, speed: 66, size: 22, reward: 30, leak: 8, armor: 5 }
	};
	const field = document.createElement("canvas");
	field.width = canvas.width; field.height = canvas.height;
	const base = field.getContext("2d");
	const W = field.width, H = field.height;
	const point = ([col, row]) => ({ x: 46 + col * 79, y: 62 + row * 69 });
	const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
	const two = n => String(n).padStart(2, "0");
	const laneName = lane => "ABC"[lane];
	const jammerRange = 92;
	const towerAvailable = kind => level + 1 >= (towers[kind].unlockSector ?? 1);
	let level, sector, routes, pads, units, shots, charge, core, wave, phase, queue, elapsed;
	let palette;
	let frame = 0, lastTime = 0, rate = 1, selected = "pulse", indicated = -1;
	const cleared = new Set();

	function readPalette(sectorInk) {
		// Resolve CSS colors in the arena's color scheme before painting to the offscreen canvas.
		const probe = document.createElement("span");
		probe.hidden = true;
		arena.append(probe);
		const color = value => {
			probe.style.color = value;
			return getComputedStyle(probe).color;
		};
		const tokens = Object.fromEntries(["detail", "signal", "text", "muted", "panel", "raised", "field", "grid", ...Object.keys(towers)]
			.map(name => [name, color(`var(--gr-${name})`)]));
		const theme = {
			...tokens,
			tint: color("color-mix(in srgb, var(--gr-field) 86%, var(--gr-track))"),
			shadow: color("color-mix(in srgb, var(--gr-field) 76%, var(--gr-text))"),
			ink: color(`color-mix(in srgb, var(--gr-track) 86%, ${sectorInk})`),
			shell: color("color-mix(in srgb, var(--gr-detail) 55%, var(--gr-text))"),
			boss: color("color-mix(in srgb, var(--gr-signal) 55%, var(--gr-detail))"),
			font: getComputedStyle(probe).getPropertyValue("--font-mono").trim() || "monospace"
		};
		probe.remove();
		return theme;
	}

	// Chamfer the bends once. Movement and the illuminated track share this polyline.
	function traceRoute(grid) {
		const vertices = grid.map(point);
		const path = [vertices[0]];
		for (let i = 1; i < vertices.length - 1; i++) {
			const corner = vertices[i];
			for (const adjacent of [vertices[i - 1], vertices[i + 1]]) {
				const fraction = Math.min(19 / distance(adjacent, corner), .4);
				path.push({ x: corner.x + (adjacent.x - corner.x) * fraction, y: corner.y + (adjacent.y - corner.y) * fraction });
			}
		}
		path.push(vertices.at(-1));
		let length = 0;
		for (let i = 0; i < path.length; i++) {
			if (i) length += distance(path[i - 1], path[i]);
			path[i].at = length;
		}
		return path;
	}
	function locate(unit) {
		const { route } = unit;
		while (unit.segment < route.length - 1 && route[unit.segment].at < unit.travel) unit.segment++;
		const end = route[unit.segment], from = route[unit.segment - 1];
		const t = Math.min(1, (unit.travel - from.at) / (end.at - from.at));
		unit.x = from.x + (end.x - from.x) * t;
		unit.y = from.y + (end.y - from.y) * t;
		unit.angle = Math.atan2(end.y - from.y, end.x - from.x);
	}

	// Render the circuit substrate to a separate canvas; only the moving pieces are redrawn per tick.
	function polygon(g, points, fill, stroke) {
		g.beginPath();
		for (const [i, p] of points.entries()) i ? g.lineTo(...p) : g.moveTo(...p);
		g.closePath();
		if (fill) { g.fillStyle = fill; g.fill(); }
		if (stroke) { g.strokeStyle = stroke; g.lineWidth = 1.5; g.stroke(); }
	}
	function chip(x, y, w, h, depth, light) {
		const top = [[x,y-h-depth],[x+w,y-depth],[x,y+h-depth],[x-w,y-depth]];
		polygon(base, [top[3],top[2],[x,y+h],[x-w,y]], palette.tint, palette.grid);
		polygon(base, [top[2],top[1],[x+w,y],[x,y+h]], palette.field, palette.grid);
		polygon(base, top, palette.raised, palette.grid);
		base.fillStyle = light;
		for (let i = 6; i < depth; i += 6) base.fillRect(x+3, y+h-i-2, w*.28, 1.7);
	}
	function drawBase() {
		const { ink, field, tint, shadow, panel, raised, grid, muted, text, detail } = palette;
		const bg = base.createLinearGradient(0, 0, W, H);
		bg.addColorStop(0, tint); bg.addColorStop(.52, field); bg.addColorStop(1, panel);
		base.fillStyle = bg; base.fillRect(0, 0, W, H);
		base.lineWidth = 1; base.strokeStyle = grid;
		base.beginPath();
		for (let x = -H; x < W+H; x += 34) {
			base.moveTo(x, 0); base.lineTo(x+H*.55, H);
		}
		for (let y = 0; y < H; y += 24) { base.moveTo(0,y); base.lineTo(W,y); }
		base.stroke();
		const segments = routes.flatMap(route => route.slice(1).map((end, i) => [route[i], end]));
		const onTrack = p => segments.some(([a, end]) => {
			const dx = end.x-a.x, dy = end.y-a.y;
			const t = Math.max(0, Math.min(1, ((p.x-a.x)*dx + (p.y-a.y)*dy) / (dx*dx+dy*dy)));
			return Math.hypot(p.x-a.x-dx*t, p.y-a.y-dy*t) < 62;
		});
		// Low-rise memory stacks, connector pins and lit traces in the unused parts of each map.
		for (let r = 0; r < 8; r++) for (let c = 0; c < 16; c++) {
			const n = (c*53 + r*37 + level*11) % 97;
			const x = c*64 + (r%2)*18, y = 22+r*63;
			const p = { x, y };
			if (onTrack(p) || pads.some(pad => distance(pad,p) < 56)) continue;
			if (n % 4 === 0) {
				base.strokeStyle = shadow; base.beginPath(); base.moveTo(x-25,y+9); base.lineTo(x-6,y+9);
				base.lineTo(x+3,y); base.lineTo(x+24,y); base.stroke();
				base.fillStyle = muted; base.fillRect(x+23,y-2,4,4);
			} else {
				chip(x, y+8, 11+n%14, 6+n%7, 5+n%24, n%3 ? muted : ink);
			}
		}
		base.save();
		base.lineJoin = "round"; base.lineCap = "round";
		const rail = new Path2D();
		const lanePaths = routes.map(([entry, ...points]) => {
			const path = new Path2D();
			path.moveTo(entry.x, entry.y);
			for (const p of points) path.lineTo(p.x, p.y);
			rail.addPath(path);
			return path;
		});
		for (const [width,color] of [[43,panel],[36,shadow],[29,ink],[23,raised],[12,field]]) {
			base.shadowBlur = width === 29 ? 15 : 0; base.shadowColor = ink;
			base.lineWidth = width; base.strokeStyle = color; base.stroke(rail);
		}
		const laneColors = [ink, palette.cryo, palette.nova];
		base.shadowBlur = 0; base.setLineDash([6,13]); base.lineWidth = 2; base.globalAlpha = .72;
		for (const [lane, path] of lanePaths.entries()) {
			base.strokeStyle = laneColors[lane]; base.lineDashOffset = -lane*6; base.stroke(path);
		}
		base.restore();
		// In the mazes, mark the direction along long stretches, including return runs.
		if (level >= 6) {
			for (const [lane, route] of routes.entries()) {
				for (const [index, to] of route.slice(1).entries()) {
					const from = route[index];
					if (to.at - from.at < 145) continue;
					base.save();
					base.translate((from.x + to.x) / 2, (from.y + to.y) / 2);
					base.rotate(Math.atan2(to.y - from.y, to.x - from.x));
					polygon(base, [[-7,-5],[1,-5],[7,0],[1,5],[-7,5],[-1,0]], laneColors[lane]);
					base.restore();
				}
			}
		}
		base.font = "bold 13px " + palette.font; base.textAlign = "center";
		for (const [lane, [entry, next]] of routes.entries()) {
			base.save(); base.translate(entry.x, entry.y);
			base.save(); base.rotate(Math.atan2(next.y-entry.y, next.x-entry.x));
			for (let i = -1; i <= 1; i++) polygon(base, [[i*10-8,-15],[i*10,0],[i*10-8,15],[i*10-3,15],[i*10+5,0],[i*10-3,-15]],
				routes.length > 1 ? laneColors[lane] : detail);
			base.restore();
			base.fillStyle = text;
			base.fillText(routes.length > 1 ? "LANE " + laneName(lane) : "BREACH", 0, 42);
			base.restore();
		}
		const end = routes[0].at(-1);
		base.save(); base.translate(end.x,end.y);
		polygon(base,[[-27,3],[-13,-11],[13,-11],[27,3],[16,21],[-16,21]],raised,ink);
		base.shadowBlur = 18; base.shadowColor = ink;
		polygon(base,[[0,-31],[17,-3],[0,13],[-17,-3]],ink);
		base.shadowBlur = 0;
		polygon(base,[[0,-31],[17,-3],[0,13]],shadow);
		polygon(base,[[0,-31],[0,2],[-17,-3]],text);
		base.restore();
		base.fillStyle = text;
		base.fillText("CORE",end.x,end.y+42);
	}
	function drawPad(pad) {
		const color = pad.kind ? palette[pad.kind] : palette.muted;
		ctx.save(); ctx.translate(pad.x,pad.y);
		const foot = [[-20,-9],[-10,-19],[10,-19],[20,-9],[20,10],[10,20],[-10,20],[-20,10]];
		ctx.translate(0,5); polygon(ctx,foot,palette.shadow,palette.grid); ctx.translate(0,-5);
		polygon(ctx,foot,palette.panel,color);
		if (pad.kind) {
			ctx.shadowBlur = 9; ctx.shadowColor = color;
			ctx.rotate(pad.angle);
			if (pad.kind === "pulse") {
				polygon(ctx,[[-10,-9],[8,-9],[12,-5],[12,5],[8,9],[-10,9]],palette.tint,color);
				ctx.fillStyle = color; ctx.fillRect(4,-5,19,3); ctx.fillRect(4,2,19,3);
			} else if (pad.kind === "cryo") {
				polygon(ctx,[[0,-15],[12,0],[0,15],[-12,0]],color);
				polygon(ctx,[[0,-10],[5,0],[0,8],[-5,0]],palette.panel);
			} else if (pad.kind === "nova") {
				ctx.rotate(Math.PI/4); ctx.fillStyle = palette.tint; ctx.fillRect(-10,-10,20,20);
				ctx.strokeStyle = color; ctx.lineWidth = 3; ctx.strokeRect(-10,-10,20,20);
				ctx.fillStyle = color; ctx.fillRect(-4,-4,8,8);
			} else if (pad.kind === "arc") {
				polygon(ctx,[[-11,-8],[2,-12],[13,-7],[6,0],[13,7],[2,12],[-11,8]],palette.tint,color);
				polygon(ctx,[[-4,-8],[5,-8],[1,-1],[7,-1],[-4,10],[-1,2],[-7,2]],color);
			} else {
				polygon(ctx,[[-11,-9],[7,-9],[23,0],[7,9],[-11,9]],palette.tint,color);
				ctx.fillStyle = color; ctx.fillRect(-5,-2,21,4);
			}
		} else {
			ctx.fillStyle = palette.pulse; ctx.fillRect(-8,-1.5,16,3); ctx.fillRect(-1.5,-8,3,16);
		}
		ctx.restore();
		if (pad.jammed) {
			ctx.beginPath(); ctx.arc(pad.x,pad.y,25,0,Math.PI*2);
			ctx.strokeStyle = palette.detail; ctx.lineWidth = 2; ctx.stroke();
		}
		if (pad.rank === 2) {
			ctx.fillStyle = palette.signal; ctx.fillRect(pad.x-5,pad.y+14,4,3); ctx.fillRect(pad.x+2,pad.y+14,4,3);
		}
	}
	function draw() {
		ctx.drawImage(field, 0, 0);
		const pad = pads[indicated];
		if (pad && phase !== "lost" && phase !== "won") {
			const kind = pad.kind || selected, type = towers[kind], color = palette[kind];
			ctx.save();
			ctx.beginPath(); ctx.arc(pad.x,pad.y,type.range+(pad.rank === 2 ? 18 : 0),0,Math.PI*2);
			ctx.fillStyle = color; ctx.globalAlpha = .1; ctx.fill();
			ctx.strokeStyle = color; ctx.globalAlpha = .7; ctx.lineWidth = 1.5; ctx.stroke();
			ctx.restore();
		}
		const colors = { bit: palette.detail, rush: palette.signal, jam: palette.nova, shell: palette.shell, boss: palette.boss };
		for (const unit of units) {
			const spec = traffic[unit.kind], r = spec.size;
			const color = unit.enraged ? palette.detail : colors[unit.kind];
			if (unit.kind === "jam") {
				ctx.save();
				ctx.beginPath(); ctx.arc(unit.x,unit.y,jammerRange,0,Math.PI*2);
				ctx.fillStyle = color; ctx.globalAlpha = .05; ctx.fill();
				ctx.strokeStyle = color; ctx.globalAlpha = .3; ctx.setLineDash([5,7]); ctx.stroke();
				ctx.restore();
			}
			ctx.save(); ctx.translate(unit.x,unit.y); ctx.rotate(unit.angle);
			ctx.shadowColor = color; ctx.shadowBlur = 9;
			const shape = unit.kind === "rush" ? [[r*1.4,0],[-r,-r],[-r*.55,0],[-r,r]] :
				unit.kind === "bit" ? [[r,0],[0,-r],[-r,0],[0,r]] : [[r,0],[r*.5,-r],[-r*.65,-r],[-r,0],[-r*.65,r],[r*.5,r]];
			polygon(ctx,shape,unit.slow > 0 ? palette.cryo : color);
			ctx.fillStyle = palette.panel; ctx.fillRect(-r*.45,-r*.32,r*.75,r*.64);
			if (unit.kind === "jam") {
				ctx.beginPath(); ctx.arc(0,0,r*.55,0,Math.PI*2);
				ctx.strokeStyle = palette.text; ctx.lineWidth = 2; ctx.stroke();
			}
			if (unit.kind === "boss") {
				for (const side of [-1,1]) {
					polygon(ctx,[[-r,side*r*.35],[-r*1.35,side*r*1.15],[r*.1,side*r*1.4],[r*.7,side*r]],palette.shadow,color);
				}
				ctx.fillStyle = palette.text; ctx.fillRect(r*.1,-3,r*.6,6);
			}
			ctx.restore();
			if (unit.hp < unit.maxHP || unit.kind === "boss") {
				ctx.fillStyle = palette.shadow; ctx.fillRect(unit.x-r,unit.y-r-6,r*2,3);
				ctx.fillStyle = color; ctx.fillRect(unit.x-r,unit.y-r-6,r*2*unit.hp/unit.maxHP,3);
			}
		}
		pads.forEach(drawPad);
		for (const shot of shots) {
			ctx.save(); ctx.globalAlpha = shot.life/.17; ctx.strokeStyle = shot.color;
			ctx.lineWidth = shot.kind === "lance" ? 4 : 2.8; ctx.shadowColor = shot.color; ctx.shadowBlur = 7;
			ctx.beginPath(); ctx.moveTo(shot.from.x,shot.from.y); ctx.lineTo(shot.x,shot.y);
			for (const jump of shot.jumps ?? []) ctx.lineTo(jump.x,jump.y);
			ctx.stroke();
			if (shot.kind === "nova") {
				ctx.beginPath(); ctx.arc(shot.x,shot.y,8+(1-shot.life/.17)*52,0,Math.PI*2); ctx.stroke();
			}
			ctx.restore();
		}
	}

	function labelSector(i) {
		const { name, waves } = sectors[i];
		return two(i+1) + " / " + name + " · " + waves.length + " waves" + (cleared.has(i) ? " ✓" : "");
	}
	function showBriefing() {
		const index = phase === "ready" ? wave : wave - 1;
		const plan = sector.waves[index];
		const lanes = routes.map((_, lane) => new Map());
		for (const { kind, count, lane } of plan.packs) {
			lanes[lane].set(kind, (lanes[lane].get(kind) || 0) + count);
		}
		const entries = lanes.flatMap((counts, lane) => {
			if (!counts.size) return [];
			const contents = Array.from(counts, ([kind, count]) => count + " " + traffic[kind].name).join(", ");
			return [routes.length > 1 ? laneName(lane) + ": " + contents : contents];
		});
		const text = plan.title + " · " + entries.join("  /  ");
		if (briefing.textContent !== text) briefing.textContent = text;
	}
	function syncControls() {
		coreDisplay.textContent = core + " / " + sector.core;
		chargeDisplay.textContent = charge;
		waveDisplay.textContent = wave + " / " + sector.waves.length;
		action.textContent = { ready: "Launch wave " + (wave+1), running: "Pause", paused: "Resume",
			lost: "Retry sector", won: level === sectors.length-1 ? "Play again" : "Next sector" }[phase];
		showBriefing();
		for (const button of shop.children) {
			button.hidden = !towerAvailable(button.dataset.kind);
			button.setAttribute("aria-pressed", String(button.dataset.kind === selected));
		}
		for (const [i, pad] of pads.entries()) {
			const type = towers[pad.kind || selected], button = sockets.children[i];
			const verb = pad.kind ? (pad.rank === 2 ? "fully upgraded" : "upgrade for " + type.cost) : "build for " + type.cost;
			button.setAttribute("aria-label", "Socket " + (i+1) + ", " + type.name + ", " + verb);
			button.title = button.getAttribute("aria-label");
			button.disabled = phase === "lost" || phase === "won";
		}
	}
	function buildOn(i) {
		if (phase === "lost" || phase === "won") return;
		const pad = pads[i], kind = pad.kind || selected, spec = towers[kind];
		if (!towerAvailable(kind)) return;
		if (pad.rank === 2) { status.textContent = spec.name + " is already fully upgraded."; return; }
		if (charge < spec.cost) { status.textContent = "Need " + (spec.cost-charge) + " more charge for this " + spec.name + "."; return; }
		charge -= spec.cost;
		pad.kind = kind; pad.rank++;
		status.textContent = spec.name + (pad.rank === 2 ? " upgraded" : " built") + " on socket " + (i+1) + ".";
		audio.play(pad.rank === 2 ? "upgrade" : "build");
		syncControls(); draw();
	}
	function reset(i) {
		cancelAnimationFrame(frame); frame = 0;
		audio.stop();
		level = i; sector = sectors[i];
		if (!towerAvailable(selected)) selected = "pulse";
		wave = 0; core = sector.core; charge = sector.charge; phase = "ready";
		palette = readPalette(sector.ink);
		units = []; shots = []; queue = []; indicated = -1;
		routes = sector.routes.map(traceRoute);
		pads = sector.pads.map(cell => ({ ...point(cell), kind: null, rank: 0, cooldown: 0, angle: -.45 }));
		selector.value = String(i);
		sockets.replaceChildren(...pads.map((pad, index) => {
			const button = document.createElement("button");
			button.type = "button"; button.className = "gr-pad";
			button.style.left = (100*pad.x/W) + "%"; button.style.top = (100*pad.y/H) + "%";
			const indicate = () => { indicated = index; draw(); };
			const clear = () => { indicated = -1; draw(); };
			button.addEventListener("pointerenter", indicate); button.addEventListener("focus", indicate);
			button.addEventListener("pointerleave", clear); button.addEventListener("blur", clear);
			button.addEventListener("click", () => buildOn(index));
			return button;
		}));
		drawBase(); draw(); syncControls();
		const unlock = Object.values(towers).find(tower => tower.unlockSector === i + 1);
		status.textContent = unlock ? unlock.name + " unlocked. " + sector.hint : sector.hint;
	}
	function launchWave() {
		const plan = sector.waves[wave++];
		queue = plan.packs.flatMap(({ kind, count, lane, at, every }) =>
			Array.from({ length: count }, (_, i) => ({ kind, lane, at: at + i*every })))
			.sort((a, b) => a.at - b.at);
		elapsed = 0; phase = "running";
		status.textContent = "Wave " + wave + " incoming. Build or upgrade while packets are on the rail.";
		audio.play("wave");
		syncControls(); animate();
	}
	function spawn({ kind, lane }) {
		const spec = traffic[kind];
		const hp = kind === "boss" ? spec.hp : Math.round(spec.hp * (1 + level*.035 + (wave-1)*.085));
		const unit = { kind, hp, maxHP: hp, route: routes[lane], travel: 0, segment: 1, slow: 0 };
		locate(unit); units.push(unit);
		if (kind === "boss") {
			status.textContent = "The Overclock is on lane " + laneName(lane) + ". Hold the core!";
			audio.play("boss");
		}
	}
	function finishWave() {
		audio.stop();
		if (core === 0) {
			phase = "lost";
			status.textContent = "Core breached. Retry this sector and cover the bends with overlapping towers.";
			audio.play("loss");
		} else if (wave === sector.waves.length) {
			phase = "won"; cleared.add(level); selector.options[level].textContent = labelSector(level);
			status.textContent = level === sectors.length-1 ? "Overclock defeated. The last core is online!" :
				sectors[level].name + " secured. Continue to " + sectors[level+1].name + ".";
			audio.play("win");
		} else {
			phase = "ready"; charge += 16;
			status.textContent = "Wave cleared. +16 charge for reinforcements before the next wave.";
			audio.play("clear");
		}
		for (const pad of pads) { pad.jammed = false; pad.cooldown = 0; }
		shots = []; syncControls();
	}
	function tick(dt) {
		while (dt > 0 && phase === "running") {
			const slice = Math.min(dt, .04);
			simulate(slice); dt -= slice;
		}
	}
	function hit(unit, tower, damage) {
		const spec = traffic[unit.kind];
		if (tower === "nova") unit.hp -= damage * (spec.blastScale ?? 1);
		else if (tower === "lance") unit.hp -= damage;
		else unit.hp -= Math.max(1, damage - (spec.armor ?? 0));
	}
	function arcJumps(first, damage) {
		const struck = new Set([first]);
		const points = [];
		let previous = first;
		for (let jump = 0; jump < 2; jump++) {
			let next;
			let closest = 112;
			for (const unit of units) {
				if (unit.hp <= 0 || unit.remaining <= 0 || struck.has(unit)) continue;
				const gap = distance(previous, unit);
				if (gap < closest) { closest = gap; next = unit; }
			}
			if (!next) break;
			damage *= .78;
			hit(next, "arc", damage);
			struck.add(next);
			points.push({ x: next.x, y: next.y });
			previous = next;
		}
		return points;
	}
	function simulate(dt) {
		elapsed += dt;
		while (queue[0]?.at <= elapsed) spawn(queue.shift());
		for (const unit of units) {
			if (unit.kind === "boss" && !unit.enraged && unit.hp <= unit.maxHP / 2) {
				unit.enraged = true;
				status.textContent = "Overclock is accelerating. Keep it within Cryo range.";
				audio.play("boss");
			}
			const speed = traffic[unit.kind].speed * (unit.enraged ? 1.5 : 1);
			unit.travel += dt*speed*(unit.slow > 0 ? .50 : 1);
			unit.remaining = unit.route.at(-1).at - unit.travel;
			unit.timeToCore = unit.remaining / speed;
			unit.slow = Math.max(0, unit.slow-dt); locate(unit);
		}
		const jammers = units.filter(unit => unit.kind === "jam");
		for (const pad of pads) {
			if (!pad.kind) continue;
			pad.jammed = jammers.some(unit => unit.hp > 0 && unit.remaining > 0 && distance(unit,pad) <= jammerRange);
			pad.cooldown = Math.max(0, pad.cooldown - dt * (pad.jammed ? .65 : 1));
			if (pad.cooldown > 0) continue;
			const spec = towers[pad.kind], range = spec.range + (pad.rank === 2 ? 18 : 0);
			let lead;
			let leadPriority = 0;
			for (const unit of units) {
				if (unit.hp <= 0) continue;
				const priority = pad.kind === "lance" && (unit.kind === "jam" || unit.kind === "boss") ? 1 : 0;
				if ((!lead || priority > leadPriority || (priority === leadPriority && unit.timeToCore < lead.timeToCore)) && distance(unit,pad) <= range) {
					lead = unit; leadPriority = priority;
				}
			}
			if (!lead) continue;
			const damage = spec.damage * (pad.rank === 2 ? 1.8 : 1);
			hit(lead, pad.kind, damage);
			const jumps = pad.kind === "arc" ? arcJumps(lead, damage) : undefined;
			if (pad.kind === "cryo") lead.slow = 1.35;
			if (pad.kind === "nova") for (const other of units) {
				if (other !== lead && distance(other,lead) <= 68) hit(other, pad.kind, damage);
			}
			pad.angle = Math.atan2(lead.y-pad.y,lead.x-pad.x); pad.cooldown = spec.cycle;
			shots.push({ from: pad, x: lead.x, y: lead.y, color: palette[pad.kind], kind: pad.kind, jumps, life: .17 });
			audio.play(pad.kind);
		}
		shots = shots.filter(shot => (shot.life -= dt) > 0);
		const remaining = [];
		const previousCore = core;
		for (const unit of units) {
			if (unit.hp <= 0) charge += traffic[unit.kind].reward;
			else if (unit.remaining <= 0) core = Math.max(0, core-traffic[unit.kind].leak);
			else remaining.push(unit);
		}
		if (remaining.length !== units.length) {
			coreDisplay.textContent = core + " / " + sector.core; chargeDisplay.textContent = charge;
		}
		units = remaining;
		if (core === 0 || (!queue.length && !units.length)) finishWave();
		else if (core < previousCore) audio.play("leak");
	}
	function animate() {
		lastTime = performance.now();
		function loop(now) {
			tick(Math.max(0, Math.min(.09,(now-lastTime)/1000))*rate);
			lastTime = now; draw();
			frame = phase === "running" ? requestAnimationFrame(loop) : 0;
		}
		frame = requestAnimationFrame(loop);
	}
	function pause() {
		cancelAnimationFrame(frame); frame = 0; phase = "paused";
		audio.stop();
		status.textContent = "Paused. Place or upgrade towers, then resume the wave."; syncControls();
	}
	for (const [id,type] of Object.entries(towers)) {
		const button = document.createElement("button");
		button.type = "button"; button.className = "gr-tower"; button.dataset.kind = id;
		const title = document.createElement("strong"), info = document.createElement("small");
		title.textContent = type.name + " · " + type.cost; info.textContent = type.role;
		button.append(title,info); shop.append(button);
		button.addEventListener("click", () => {
			if (!towerAvailable(id)) return;
			selected = id; syncControls(); draw();
			if (phase !== "won" && phase !== "lost") status.textContent = type.name + " selected. Choose a + socket to spend " + type.cost + " charge.";
		});
	}
	sectors.forEach((sector,i) => selector.add(new Option(labelSector(i), String(i))));
	selector.addEventListener("change", () => reset(Number(selector.value)));
	arena.querySelector("#gr-restart").addEventListener("click", () => reset(level));
	speed.addEventListener("click", () => {
		rate = rate === 1 ? 2 : 1; speed.textContent = rate+"×"; speed.setAttribute("aria-pressed", String(rate === 2));
	});
	action.addEventListener("click", () => {
		switch (phase) {
		case "ready": launchWave(); break;
		case "running": pause(); break;
		case "paused": phase = "running"; status.textContent = "Wave " + wave + " resumed."; syncControls(); animate(); break;
		case "lost": reset(level); break;
		case "won": reset((level+1)%sectors.length); break;
		}
	});
	document.addEventListener("visibilitychange", () => {
		if (!document.hidden) return;
		if (phase === "running") pause();
		else audio.stop();
	});
	reset(0);
})();

/* end susi source */
});
