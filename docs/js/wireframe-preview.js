"use strict";

function mountWireframePreview(canvas, { speed, azimuth, elevation, rotationToggle, signal } = {}) {
	const context = canvas.getContext("2d");
	if (!context) throw new Error("This browser could not open the wireframe preview.");
	const radians = Math.PI / 180;
	const cameraDistance = 3.8;
	const depthColors = ["#537be7", "#4897e9", "#57c5fb", "#88e9ff", "#d9ffff"];
	const motion = matchMedia("(prefers-reduced-motion: reduce)");
	const values = [speed, azimuth, elevation].map(input => input && document.querySelector(`output[for="${input.id}"]`));
	let mesh, frame, lastTime, width, height, ratio;
	let angle = Number(azimuth?.value ?? -20);
	let paused = motion.matches;
	const rotation = () => Number(speed?.value ?? (paused ? 0 : 24));
	if (motion.matches && speed) speed.value = "0";

	function updateValues() {
		if (rotationToggle) {
			rotationToggle.disabled = !mesh;
			rotationToggle.textContent = paused ? "Resume rotation" : "Pause rotation";
		}
		if (values[0]) values[0].value = rotation() ? `${rotation()}°/s` : "Paused";
		if (values[1]) values[1].value = `${azimuth.value}°`;
		if (values[2]) values[2].value = `${elevation.value}°`;
	}

	function draw() {
		context.clearRect(0, 0, width, height);
		if (!mesh || !width || !height) return;
		const yaw = angle * radians;
		const pitch = Number(elevation?.value ?? 12) * radians;
		const cy = Math.cos(yaw), sy = Math.sin(yaw);
		const cp = Math.cos(pitch), sp = Math.sin(pitch);
		const size = Math.min(width, height) * 0.39;
		const projection = mesh.vertices.map(([x, y, z]) => {
			const across = x * cy + z * sy;
			const side = z * cy - x * sy;
			const up = y * cp - side * sp;
			const depth = y * sp + side * cp;
			const scale = size * cameraDistance / (cameraDistance - depth);
			return [width / 2 + across * scale, height / 2 - up * scale, depth];
		});
		const colors = mesh.strokeColors ?? depthColors;
		const strokes = colors.map(() => new Path2D());
		for (let i = 0; i < mesh.edges.length; i++) {
			const [first, second] = mesh.edges[i];
			const [x, y, z] = projection[first];
			const [endX, endY, endZ] = projection[second];
			const band = mesh.edgeInks?.[i] ?? Math.max(0, Math.min(colors.length - 1, Math.floor((z + endZ + 2) * 1.25)));
			const stroke = strokes[band];
			stroke.moveTo(x, y);
			stroke.lineTo(endX, endY);
		}
		context.lineCap = "round";
		context.lineJoin = "round";
		context.globalAlpha = 0.35;
		context.shadowBlur = 10 * ratio;
		context.lineWidth = 2.2;
		for (const [index, stroke] of strokes.entries()) {
			context.strokeStyle = context.shadowColor = mesh.strokeColors?.[index] ?? "#36b9ff";
			context.stroke(stroke);
		}
		context.shadowBlur = 0;
		context.lineWidth = 1.05;
		for (const [index, stroke] of strokes.entries()) {
			context.globalAlpha = mesh.strokeColors ? 1 : 0.45 + index * 0.135;
			context.strokeStyle = colors[index];
			context.stroke(stroke);
		}
		context.globalAlpha = 1;
	}

	function resize() {
		const bounds = canvas.getBoundingClientRect();
		width = bounds.width;
		height = bounds.height;
		ratio = Math.min(window.devicePixelRatio || 1, 2);
		canvas.width = Math.round(width * ratio);
		canvas.height = Math.round(height * ratio);
		context.setTransform(ratio, 0, 0, ratio, 0, 0);
		draw();
	}

	function animate(now) {
		frame = undefined;
		if (lastTime !== undefined) {
			angle = (angle + Math.min(now - lastTime, 50) * rotation() / 1000 + 180) % 360 - 180;
			const displayed = String(Math.round(angle));
			if (azimuth && azimuth.value !== displayed) {
				azimuth.value = displayed;
				if (values[1]) values[1].value = `${displayed}°`;
			}
		}
		lastTime = now;
		draw();
		schedule();
	}

	function schedule() {
		if (frame === undefined && mesh && rotation() && !document.hidden) {
			frame = requestAnimationFrame(animate);
		}
	}

	function update() {
		if (frame !== undefined) cancelAnimationFrame(frame);
		frame = lastTime = undefined;
		updateValues();
		draw();
		schedule();
	}

	speed?.addEventListener("input", update, { signal });
	rotationToggle?.addEventListener("click", () => { paused = !paused; update(); }, { signal });
	azimuth?.addEventListener("input", () => {
		angle = Number(azimuth.value);
		update();
	}, { signal });
	elevation?.addEventListener("input", update, { signal });
	motion.addEventListener("change", () => {
		paused = motion.matches;
		if (motion.matches && speed) speed.value = "0";
		update();
	}, { signal });
	document.addEventListener("visibilitychange", update, { signal });
	const observer = new ResizeObserver(resize);
	observer.observe(canvas);
	signal?.addEventListener("abort", () => {
		mesh = undefined;
		observer.disconnect();
		if (frame !== undefined) cancelAnimationFrame(frame);
	}, { once: true });
	updateValues();
	return next => {
		mesh = next;
		update();
	};
}
