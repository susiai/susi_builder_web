"use strict";

function decodeWireframeFile(file) {
	const source = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(file.bytes);
	return { source, mesh: parseWireframeObj(source) };
}

globalThis.parseWireframeObj = function parseWireframeObj(source) {
	const limit = 20_000;
	if (source.length > 2_000_000) throw new Error("Choose an OBJ file with at most 2 million characters.");
	const vertices = [];
	const vertexColors = [];
	const shapes = [];
	const edges = [];
	const seen = new Set();
	const lines = source.replace(/\\[ \t]*\r?\n/g, " ").split(/\r\n?|\n/);
	for (const [index, line] of lines.entries()) {
		const [kind, ...fields] = line.split("#", 1)[0].trim().split(/\s+/);
		const lineNumber = index + 1;
		if (kind === "v") {
			const vertex = fields.slice(0, 3).map(Number);
			if (vertex.length !== 3 || !vertex.every(Number.isFinite)) {
				throw new Error(`Invalid vertex on OBJ line ${lineNumber}.`);
			}
			if (vertices.length === limit) throw new Error("The preview supports up to 20,000 vertices.");
			vertices.push(vertex);
			if (fields.length === 6) {
				const rgb = fields.slice(3).map(Number);
				if (rgb.every(channel => channel >= 0 && channel <= 1)) {
					vertexColors.push(rgb.map(channel => Math.round(channel * 255).toString(16).padStart(2, "0")).join(""));
				}
			}
		} else if (kind === "l" || kind === "f") {
			const closed = kind === "f";
			if (fields.length < (closed ? 3 : 2)) throw new Error(`Missing vertex indices on OBJ line ${lineNumber}.`);
			const indices = fields.map(field => {
				const value = field.split("/", 1)[0];
				const reference = Number(value);
				if (!/^[+-]?\d+$/.test(value) || !Number.isSafeInteger(reference) || reference === 0) {
					throw new Error(`Invalid vertex index on OBJ line ${lineNumber}.`);
				}
				return reference < 0 ? vertices.length + reference : reference - 1;
			});
			shapes.push({ indices, closed, lineNumber });
		}
	}

	for (const { indices, closed, lineNumber } of shapes) {
		if (indices.some(index => index < 0 || index >= vertices.length)) {
			throw new Error(`Vertex index out of range on OBJ line ${lineNumber}.`);
		}
		const count = closed ? indices.length : indices.length - 1;
		for (let index = 0; index < count; index++) {
			const a = indices[index];
			const b = indices[(index + 1) % indices.length];
			if (a === b) continue;
			const key = Math.min(a, b) * vertices.length + Math.max(a, b);
			if (seen.has(key)) continue;
			if (edges.length === limit) throw new Error("The preview supports up to 20,000 edges.");
			seen.add(key);
			edges.push([a, b]);
		}
	}
	if (!edges.length) throw new Error("The OBJ needs at least one line or face to draw.");

	// Fit only the geometry connected to edges. Translation in the source does not pan the preview.
	const used = new Set(edges.flat());
	const min = [Infinity, Infinity, Infinity];
	const max = [-Infinity, -Infinity, -Infinity];
	for (const index of used) {
		for (const [axis, value] of vertices[index].entries()) {
			min[axis] = Math.min(min[axis], value);
			max[axis] = Math.max(max[axis], value);
		}
	}
	const center = min.map((value, axis) => value / 2 + max[axis] / 2);
	let radius = 0;
	const normalized = vertices.map((vertex, index) => {
		if (!used.has(index)) return [0, 0, 0];
		const offset = vertex.map((value, axis) => value - center[axis]);
		radius = Math.max(radius, Math.hypot(...offset));
		return offset;
	});
	if (!Number.isFinite(radius) || radius === 0) throw new Error("The OBJ has no usable dimensions.");
	const mesh = { vertices: normalized.map(vertex => vertex.map(value => value / radius)), edges };
	// Face colors describe surfaces. For colored line art, batch strokes by ink
	// instead of depth. Bound the number of canvas passes for large RGB gradients.
	if (vertexColors.length === vertices.length && shapes.every(shape => !shape.closed)) {
		const reducePalette = new Set(vertexColors).size > 64;
		const inks = new Map();
		const vertexInks = vertexColors.map(rgb => {
			const color = reducePalette
				? rgb.match(/../g).map(hex => (Math.round(parseInt(hex, 16) / 85) * 5).toString(16)).join("")
				: rgb;
			if (!inks.has(color)) inks.set(color, inks.size);
			return inks.get(color);
		});
		mesh.strokeColors = Array.from(inks.keys(), color => "#" + color);
		mesh.edgeInks = edges.map(([first]) => vertexInks[first]);
	}
	return mesh;
};
