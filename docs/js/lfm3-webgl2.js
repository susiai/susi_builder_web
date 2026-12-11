"use strict";

// Shared by the capability probe and the inference worker. Weights use integer
// textures. Hidden states, attention caches and logits use floating point render targets.
function modelWebGLContext() {
	const gl = typeof OffscreenCanvas !== "undefined" && new OffscreenCanvas(1, 1).getContext("webgl2", {
		antialias: false, depth: false, stencil: false, failIfMajorPerformanceCaveat: true,
		powerPreference: "high-performance"
	});
	if (!gl || !gl.getExtension("EXT_color_buffer_float") || gl.getParameter(gl.MAX_TEXTURE_SIZE) < 4096) {
		gl?.getExtension?.("WEBGL_lose_context")?.loseContext();
		throw new Error("Browser inference needs accelerated WebGL2 with floating point render targets and 4096-pixel textures.");
	}
	return gl;
}

// This worker uses the initializer directory in the pinned Q4F16 ONNX graph.
// Keep the large external tensor file as a Blob and upload one matrix at a time.
async function createWebGLTextModel(files, contextLimit) {
	const gl = modelWebGLContext();
	const model = JSON.parse(await files["config.json"].text());
	const qwen = model.model_type === "qwen3_5", llama = model.model_type === "llama";
	const lfm2 = model.model_type === "lfm2", lfm3 = model.model_type === "lfm3", liquid = lfm3 || lfm2;
	if (!llama && !liquid && !qwen) throw new Error("Unsupported WebGL2 model architecture.");
	const config = model.text_config ?? model;
	const graphPath = qwen ? "onnx/decoder_model_merged_q4f16.onnx" : "onnx/model_q4f16.onnx";
	const graph = new Uint8Array(await files[graphPath].arrayBuffer());
	const external = files[graphPath + "_data"];
	const epsilon = config.rms_norm_eps ?? config.norm_eps;
	const generation = JSON.parse(await files["generation_config.json"].text());
	const eos = new Set([generation.eos_token_id ?? config.eos_token_id].flat());
	const decoder = new TextDecoder();
	function* fields(bytes) {
		let index = 0;
		function varint() {
			let result = 0;
			for (let shift = 0; shift < 70 && index < bytes.length; shift += 7) {
				const value = bytes[index++];
				result += (value & 127) * 2 ** shift;
				if (value < 128) return result;
			}
			throw new Error("Invalid model ONNX field.");
		}
		while (index < bytes.length) {
			const tag = varint();
			switch (tag % 8) {
				case 0: yield [tag >>> 3, varint()]; break;
				case 1: index += 8; break;
				case 5: index += 4; break;
				case 2: {
					const size = varint();
					if (size > bytes.length - index) throw new Error("Incomplete model ONNX graph.");
					yield [tag >>> 3, bytes.subarray(index, index + size)];
					index += size;
					break;
				}
				default: throw new Error("Unsupported model ONNX field.");
			}
		}
	}
	const tensors = new Map();
	for (const [field, body] of fields(graph)) {
		if (field !== 7) continue; // ModelProto.graph
		for (const [field, tensor] of fields(body)) {
			if (field !== 5) continue; // GraphProto.initializer
			let name, raw, type;
			const storage = {};
			for (const [key, value] of fields(tensor)) {
				if (key === 2) type = value;
				if (key === 8) name = decoder.decode(value);
				if (key === 9) raw = new Blob([value]);
				if (key === 13) {
					const entry = new Map(fields(value));
					storage[decoder.decode(entry.get(1))] = decoder.decode(entry.get(2));
				}
			}
			if (storage.length) raw = external.slice(Number(storage.offset), Number(storage.offset) + Number(storage.length));
			if (raw) tensors.set(name, { data: raw, type });
		}
	}

	const halves = Float32Array.from({ length: 65536 }, (_, bits) => {
		const exponent = bits >> 10 & 31, fraction = bits & 1023;
		if (exponent === 31) return fraction ? NaN : (bits & 32768 ? -Infinity : Infinity);
		const value = exponent === 0 ? fraction * 2 ** -24 : (1 + fraction / 1024) * 2 ** (exponent - 15);
		return bits & 32768 ? -value : value;
	});
	const bytes = async name => {
		const tensor = tensors.get(name);
		if (!tensor) throw new Error("Missing model weight " + name);
		return tensor.data.arrayBuffer();
	};
	const floats = async (name, count) => {
		const tensor = tensors.get(name);
		if (!tensor) throw new Error("Missing model weight " + name);
		const stride = tensor.type === 1 ? 4 : 2; // ONNX FLOAT or FLOAT16
		const data = count ? tensor.data.slice(0, count * stride) : tensor.data;
		if (tensor.type === 1) return new Float32Array(await data.arrayBuffer());
		if (tensor.type !== 10) throw new Error("Expected floating point weight " + name);
		return Float32Array.from(new Uint16Array(await data.arrayBuffer()), bits => halves[bits]);
	};

	function shader(type, source) {
		const object = gl.createShader(type);
		gl.shaderSource(object, source);
		gl.compileShader(object);
		if (!gl.getShaderParameter(object, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(object));
		return object;
	}
	const vocabularyParts = 8;
	const program = gl.createProgram();
	const vertexShader = shader(gl.VERTEX_SHADER, `#version 300 es
		void main() {
			vec2 corner = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
			gl_Position = vec4(corner * 2.0 - 1.0, 0.0, 1.0);
		}`);
	gl.attachShader(program, vertexShader);
	// Each texel holds one 32-weight block, packed low nibble first. Compute
	// one output channel per fragment. Rows above the first tile hold more
	// output channels (the vocabulary projection) or additional prompt tokens.
	gl.attachShader(program, shader(gl.FRAGMENT_SHADER, `#version 300 es
		precision highp float;
		precision highp int;
		uniform highp usampler2D weights, metadata;
		uniform highp sampler2D activations;
		uniform int blocks, channels, width, tileRows, outputRow;
		uniform bool fp16;
		out vec4 result;
		void main() {
			int y = int(gl_FragCoord.y) - outputRow;
			int row = (y % tileRows) * width + int(gl_FragCoord.x);
			int token = y / tileRows;
			float sum = 0.0;
			if (row < channels && fp16) {
				// Llama ties the unquantized FP16 embedding table to its output projection.
				// Split the long FP16 dot product across fragments, then sum the partial scores.
				for (int b = y / tileRows; b < blocks; b += ${vocabularyParts}) {
					int address = ((row >> 5) * blocks + b) * 32 + (row & 31);
					uvec4 w = texelFetch(weights, ivec2(address & 4095, address >> 12), 0);
					sum += dot(vec4(unpackHalf2x16(w.x), unpackHalf2x16(w.y)), texelFetch(activations, ivec2(2*b,0),0));
					sum += dot(vec4(unpackHalf2x16(w.z), unpackHalf2x16(w.w)), texelFetch(activations, ivec2(2*b+1,0),0));
				}
			} else if (row < channels) {
				for (int b = 0; b < blocks; ++b) {
					int address = ((row >> 5) * blocks + b) * 32 + (row & 31);
					ivec2 uv = ivec2(address & 4095, address >> 12);
					uvec4 packedW = texelFetch(weights, uv, 0);
					uint meta = texelFetch(metadata, uv, 0).r;
					float scale = unpackHalf2x16(meta).x;
					float zero = float(meta >> 16u);
					float subtotal = 0.0;
					for (int j = 0; j < 4; ++j) {
						uint w = packedW[j];
						uvec4 shifts = uvec4(0u,4u,8u,12u);
						vec4 lo = vec4((uvec4(w) >> shifts) & 15u) - zero;
						vec4 hi = vec4((uvec4(w >> 16u) >> shifts) & 15u) - zero;
						int x = b * 8 + j * 2;
						subtotal += dot(lo, texelFetch(activations, ivec2(x,token),0));
						subtotal += dot(hi, texelFetch(activations, ivec2(x+1,token),0));
					}
					sum += scale * subtotal;
				}
			}
			result = vec4(sum,0.0,0.0,1.0);
		}`));
	gl.linkProgram(program);
	if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
	gl.useProgram(program);
	const uniforms = Object.fromEntries(["fp16","blocks","channels","width","tileRows","outputRow","weights","metadata","activations"]
		.map(name => [name, gl.getUniformLocation(program, name)]));
	gl.uniform1i(uniforms.weights, 0);
	gl.uniform1i(uniforms.metadata, 1);
	gl.uniform1i(uniforms.activations, 2);
	function checkGL() {
		const error = gl.getError();
		if (error || gl.isContextLost()) throw new Error("WebGL2 device failed (" + error + ").");
	}
	function texture() {
		const tex = gl.createTexture();
		gl.bindTexture(gl.TEXTURE_2D, tex);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
		return tex;
	}
	function weightTexture(format, data, components) {
		const width = 4096, height = Math.ceil(data.length / (width * components));
		const tex = texture();
		gl.texStorage2D(gl.TEXTURE_2D, 1, format, width, height);
		const pixels = components === 4 ? gl.RGBA_INTEGER : gl.RED_INTEGER;
		const rows = Math.floor(data.length / (width * components));
		if (rows) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, width, rows, pixels, gl.UNSIGNED_INT, data);
		const offset = rows * width * components;
		if (offset < data.length) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, rows, (data.length - offset) / components,
			1, pixels, gl.UNSIGNED_INT, data.subarray(offset));
		return tex;
	}

	function drawProjection(matrix, input, width, height, tileRows, outputRow = 0) {
		gl.useProgram(program);
		gl.activeTexture(gl.TEXTURE2);
		gl.bindTexture(gl.TEXTURE_2D, input);
		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, matrix.weights);
		gl.activeTexture(gl.TEXTURE1);
		gl.bindTexture(gl.TEXTURE_2D, matrix.metadata ?? matrix.weights);
		gl.uniform1i(uniforms.fp16, matrix.fp16 ? 1 : 0);
		gl.uniform1i(uniforms.blocks, matrix.k / (matrix.fp16 ? 8 : 32));
		gl.uniform1i(uniforms.channels, matrix.n);
		gl.uniform1i(uniforms.width, width);
		gl.uniform1i(uniforms.tileRows, tileRows);
		gl.uniform1i(uniforms.outputRow, outputRow);
		gl.viewport(0, outputRow, width, height);
		gl.drawArrays(gl.TRIANGLES, 0, 3);
	}
	// Each texel contains four words. Neighboring shader invocations read the
	// same block from adjacent output channels, in both Q4 and FP16 matrices.
	function tiledMatrix(words, rows, blocks, scales, zeros) {
		const slots = Math.ceil(rows / 32) * 32 * blocks;
		const tiled = new Uint32Array(slots * 4);
		const metadata = scales && new Uint32Array(slots);
		for (let row = 0; row < rows; row += 32) {
			const lanes = Math.min(32, rows - row);
			for (let b = 0; b < blocks; b++) {
				let src = row * blocks + b, dst = row * blocks + b * 32;
				for (let lane = 0; lane < lanes; lane++, src += blocks, dst++) {
					const from = 4 * src, to = 4 * dst;
					tiled[to] = words[from];
					tiled[to + 1] = words[from + 1];
					tiled[to + 2] = words[from + 2];
					tiled[to + 3] = words[from + 3];
					if (metadata) {
						const zero = zeros ? zeros[src >> 1] >> ((src & 1) * 4) & 15 : 8;
						metadata[dst] = scales[src] | (zero << 16);
					}
				}
			}
		}
		return { weights: weightTexture(gl.RGBA32UI, tiled, 4),
			metadata: metadata && weightTexture(gl.R32UI, metadata, 1) };
	}
	async function loadMatrix(prefix, k) {
		const [packedBytes, scaleBytes, zeroBytes] = await Promise.all([
			bytes(prefix + (llama ? "_Q4" : "_quant")), bytes(prefix + "_scales"),
			tensors.has(prefix + "_zp") ? bytes(prefix + "_zp") : null
		]);
		const packed = new Uint8Array(packedBytes), scales = new Uint16Array(scaleBytes);
		const zeros = zeroBytes && new Uint8Array(zeroBytes);
		const words = new Uint32Array(packed.buffer, packed.byteOffset, packed.byteLength / 4);
		const blocks = k / 32;
		const n = packed.length * 2 / k;
		return { k, n, ...tiledMatrix(words, n, blocks, scales, zeros) };
	}
	const dim = config.hidden_size, headDim = config.head_dim ?? dim / config.num_attention_heads;
	const kvDim = config.num_key_value_heads * headDim, attentionDim = config.num_attention_heads * headDim;
	const vocabulary = [];
	if (llama) {
		// Split the tied FP16 embedding table by row to stay within texture limits.
		const denseEmbedding = tensors.get("model.embed_tokens.weight").data;
		const rowsPerTexture = 16384;
		for (let row = 0; row < config.vocab_size; row += rowsPerTexture) {
			const n = Math.min(rowsPerTexture, config.vocab_size - row);
			const data = await denseEmbedding.slice(row * dim * 2, (row + n) * dim * 2).arrayBuffer();
			vocabulary.push({ fp16: true, k: dim, n, ...tiledMatrix(new Uint32Array(data), n, dim / 8) });
		}
	} else {
		// Qwen stores the tied embedding table in the quantized output head.
		vocabulary.push(await loadMatrix(qwen ? "lm_head_MatMul_weight" : "model_embed_tokens_weight", dim));
	}

	const rotations = {};
	if (qwen) {
		// For text, all three multimodal position indices are the token position.
		const freq = await floats("model.inv_freq"), half = freq.length;
		const cos = new Float32Array(contextLimit * half), sin = new Float32Array(cos.length);
		for (let t = 0; t < contextLimit; t++) {
			for (let j = 0; j < half; j++) {
				cos[t * half + j] = Math.cos(t * freq[j]);
				sin[t * half + j] = Math.sin(t * freq[j]);
			}
		}
		rotations.full_attention = { half, cos, sin };
	} else {
		const tables = lfm3 ? [["full_attention", "_global"], ["sliding_attention", "_local"]] : [["full_attention", ""]];
		for (const [type, suffix] of tables) {
			const half = headDim * (config.rope_parameters[type]?.partial_rotary_factor ?? 1) / 2;
			rotations[type] = { half, cos: await floats("cos_cache" + suffix, contextLimit * half),
				sin: await floats("sin_cache" + suffix, contextLimit * half) };
		}
	}
	const layers = [];
	const types = llama ? Array(config.num_hidden_layers).fill("full_attention") : config.layer_types;
	for (const [i, type] of types.entries()) {
		const layer = { type };
		const prefix = "model.layers." + i + ".";
		const matrix = (module, name, size = dim) => {
			const weight = llama ? prefix + module + "." + name + ".MatMul.weight"
				: `model_layers_${i}_${module}_${name}_MatMul_weight`;
			return loadMatrix(weight, size);
		};
		layer.operatorNorm = await floats(prefix + (liquid ? "operator_layernorm" : "input_layernorm") + ".weight");
		layer.ffnNorm = await floats(prefix + (liquid ? "ffn_layernorm" : "post_attention_layernorm") + ".weight");
		if (lfm3) {
			layer.postOperatorNorm = await floats(prefix + "post_operator_layernorm.weight");
			layer.postFfnNorm = await floats(prefix + "post_ffn_layernorm.weight");
		}
		if (type === "conv") {
			layer.filter = await floats(prefix + "conv.conv.weight");
			layer.input = await matrix("conv", "in_proj");
			layer.output = await matrix("conv", "out_proj");
		} else if (type === "linear_attention") {
			layer.filter = await floats(prefix + "gdn.conv1d.weight_3d");
			layer.decay = await floats(prefix + "gdn.A_neg_exp");
			layer.bias = await floats(prefix + "gdn.dt_bias");
			layer.norm = await floats(prefix + "gdn.norm.weight");
			layer.qkv = await matrix("gdn", "in_proj_qkv");
			layer.z = await matrix("gdn", "in_proj_z");
			layer.a = await matrix("gdn", "in_proj_a");
			layer.b = await matrix("gdn", "in_proj_b");
			layer.output = await matrix("gdn", "out_proj", layer.z.n);
		} else {
			if (!llama) {
				layer.qScale = await floats(prefix + "attn.q_norm.layernorm.weight");
				layer.kScale = await floats(prefix + "attn.k_norm.layernorm.weight");
			}
			layer.q = await matrix("attn", "q_proj");
			layer.k = await matrix("attn", "k_proj");
			layer.v = await matrix("attn", "v_proj");
			layer.output = await matrix("attn", "o_proj", attentionDim);
		}
		layer.gate = await matrix("mlp", "gate_proj");
		layer.up = await matrix("mlp", "up_proj");
		layer.down = await matrix("mlp", "down_proj", layer.up.n);
		layers.push(layer);
		checkGL();
		self.postMessage({ active: true });
	}
	const finalNorm = await floats("model.layers." + layers.length + ".final_norm_layernorm.weight");

	const batchSize = 64;
	function createForward() {
		const gpuFramebuffer = gl.createFramebuffer();
		const heads = config.num_attention_heads, kvHeads = config.num_key_value_heads;
		const headWidth = headDim / 4, width = dim / 4, window = config.conv_L_cache ?? config.linear_conv_kernel_dim;
		// Activations are RGBA32F: one texture row per token, four channels per texel.
		const scratch = new Map();
		function surface(name, w, h, format = gl.RGBA32F) {
			let s = scratch.get(name);
			if (!s || s.w !== w || s.h < h) {
				if (s) gl.deleteTexture(s.tex);
				s = { tex: texture(), w, h };
				gl.texStorage2D(gl.TEXTURE_2D, 1, format, w, h);
				scratch.set(name, s);
			}
			return s;
		}
		function upload(s, w, h, data) {
			gl.bindTexture(gl.TEXTURE_2D, s.tex);
			gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, gl.RGBA, gl.FLOAT, data);
			return s;
		}
		function bindTarget(s, w, h, y = 0, x = 0) {
			gl.bindFramebuffer(gl.FRAMEBUFFER, gpuFramebuffer);
			gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, s.tex, 0);
			gl.viewport(x, y, w, h);
		}
		// Each pass draws a rectangle. p carries the two integer parameters of the pass.
		function kernel(names, body, helpers = "", sampler = "sampler2D") {
			const prog = gl.createProgram();
			gl.attachShader(prog, vertexShader);
			const fragment = shader(
				gl.FRAGMENT_SHADER,
				`#version 300 es
					precision highp float; precision highp int;
					${names.map((n) => "uniform highp " + sampler + " " + n + ";").join("\n")}
					uniform ivec2 p;
					out vec4 value;
					vec4 loadAt(highp sampler2D source, int x, int y) { return texelFetch(source, ivec2(x, y), 0); }
					${helpers}
					void main() { ivec2 at = ivec2(gl_FragCoord.xy); int x = at.x, y = at.y; ${body} }`
			);
			gl.attachShader(prog, fragment);
			gl.linkProgram(prog);
			gl.deleteShader(fragment);
			if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
			gl.useProgram(prog);
			names.forEach((n, i) => gl.uniform1i(gl.getUniformLocation(prog, n), i));
			const params = gl.getUniformLocation(prog, "p");
			return (dest, w, h, inputs, a = 0, b = 0, y = 0, x = 0) => {
				bindTarget(dest, w, h, y, x);
				gl.useProgram(prog);
				inputs.forEach((s, i) => {
					gl.activeTexture(gl.TEXTURE0 + i);
					gl.bindTexture(gl.TEXTURE_2D, s.tex);
				});
				gl.uniform2i(params, a, b);
				gl.drawArrays(gl.TRIANGLES, 0, 3);
				return dest;
			};
		}
		// Gather embedding rows directly from the same tiled weights as the vocabulary projection.
		const gather = kernel(["ids", "weights", "metadata"], `
			int row = int(texelFetch(ids, ivec2(0, y), 0).r) - p.x;
			if (row < 0 || row >= p.y) discard;
			int block = x / ${llama ? 2 : 8};
			int address = ((row >> 5) * ${dim / (llama ? 8 : 32)} + block) * 32 + (row & 31);
			ivec2 uv = ivec2(address & 4095, address >> 12);
			uvec4 words = texelFetch(weights, uv, 0);
			${llama ? `int i = (x % 2) * 2;
				value = vec4(unpackHalf2x16(words[i]), unpackHalf2x16(words[i+1]));`
			: `uint bits = words[(x % 8) / 2] >> uint((x % 2) * 16);
				uint meta = texelFetch(metadata, uv, 0).r;
				vec4 q4 = vec4((uvec4(bits) >> uvec4(0u,4u,8u,12u)) & 15u);
				value = (q4 - float(meta >> 16u)) * unpackHalf2x16(meta).x;`}`, "", "usampler2D");
		function embed(tokens, dest) {
			const ids = surface("tokenIds", 1, tokens.length, gl.R32UI);
			gl.bindTexture(gl.TEXTURE_2D, ids.tex);
			gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 1, tokens.length, gl.RED_INTEGER, gl.UNSIGNED_INT, new Uint32Array(tokens));
			let start = 0;
			for (const matrix of vocabulary) {
				gather(dest, width, tokens.length, [ids, { tex: matrix.weights }, { tex: matrix.metadata ?? matrix.weights }], start, matrix.n);
				start += matrix.n;
			}
			return dest;
		}
		const sumVocabulary = llama && kernel(["src"], `
			float sum = 0.0;
			for (int part = 0; part < ${vocabularyParts}; ++part) sum += loadAt(src, x, y - p.x + part * p.y).r;
			value = vec4(sum, 0, 0, 1);`);
		const pack = kernel(
			["src"],
			`
				int channel = x * 4, col = channel % p.x, row = y * p.y + channel / p.x;
				value = vec4(loadAt(src, col, row).r, loadAt(src, col+1, row).r,
					loadAt(src, col+2, row).r, loadAt(src, col+3, row).r);`
		);
		function projectTo(matrix, src, name, count) {
			const w = Math.min(matrix.n, 2048), tiles = Math.ceil(matrix.n / w), h = tiles * count;
			const out = surface("projection" + w, w, h, gl.R32F);
			gl.bindFramebuffer(gl.FRAMEBUFFER, gpuFramebuffer);
			gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, out.tex, 0);
			drawProjection(matrix, src.tex, w, h, tiles);
			return pack(surface(name, matrix.n / 4, count), matrix.n / 4, count, [out], w, tiles);
		}
		const rms = kernel(
			["src"],
			`
				float sum = 0.0;
				for (int j = 0; j < p.x; ++j) {
					vec4 v = loadAt(src, x * p.x + j, y + p.y);
					sum += dot(v, v);
				}
				value = vec4(inversesqrt(sum / float(4 * p.x) + ${epsilon}));`
		);
		const scale = kernel(
			["src", "inv", "weight"],
			`
				value = loadAt(src, x, y + p.y) * loadAt(inv, x / p.x, y).r * loadAt(weight, x % p.x, 0);`
		);
		function norm(src, weight, w, groups, count, name, offset = 0) {
			if (!weight) return src;
			const size = w / groups;
			const inv = rms(surface("rms" + groups, groups, count), groups, count, [src], size, offset);
			return scale(surface(name, w, count), w, count, [src, inv, weight], size, offset);
		}
		const add = kernel(["a", "b"], "value = loadAt(a, x, y) + loadAt(b, x, y);");
		const swiglu = kernel(["gate", "up"], "vec4 g = loadAt(gate, x, y); value = g * loadAt(up, x, y) / (1.0 + exp(-g));");
		const conv = window && kernel(
			["src", "history", "weights"],
			`
				vec4 sum = vec4(0);
				for (int j = 0; j < ${window}; ++j) {
					int t = y + j - ${window - 1};
					if (p.x + t < 0) continue;
					vec4 v = t < 0 ? loadAt(history, x, (p.x + t) % ${window})
						: loadAt(src, x, t) ${liquid ? `* loadAt(src, x + ${2 * width}, t)` : ""};
					sum += v * loadAt(weights, x, j);
				}
				value = ${liquid ? `sum * loadAt(src, x + ${width}, y)` : "sum / (1.0 + exp(-sum))"};`
		);
		// Only the last window of products is needed by the next convolution batch.
		const remember = window && kernel(
			["src"],
			`
				int t = p.y - 1 - (p.x + p.y - 1 - y + ${window}) % ${window};
				if (t < 0) discard;
				value = loadAt(src, x, t) ${liquid ? `* loadAt(src, x + ${2 * width}, t)` : ""};`
		);
		const rotateHeads = kernel(
			["src", "cosines", "sines"],
			`
				int t = y - p.x, col = x - p.y, lane = col % ${headWidth};
				int halfWidth = textureSize(cosines, 0).x;
				vec4 inputValue = loadAt(src, col, t);
				if (lane >= 2 * halfWidth) { value = inputValue; return; }
				bool first = lane < halfWidth;
				int other = col + (first ? halfWidth : -halfWidth), j = lane % halfWidth;
				value = inputValue * loadAt(cosines, j, t)
					+ (first ? -1.0 : 1.0) * loadAt(src, other, t) * loadAt(sines, j, t);`
		);
		// Cache pages go side by side so the full 8192-token context also fits 4096-pixel devices.
		const pageHeight = 2048;
		const slidingWindow = config.sliding_window ?? 0;
		// A whole batch is written before its queries run. Retain its oldest visible key.
		const ringSize = Math.ceil((slidingWindow + batchSize) / batchSize) * batchSize;
		const cacheFetch = `vec4 cached(highp sampler2D tex, int col, int t, int windowSize) {
			int slot = windowSize > 0 ? t % ${ringSize} : t;
			return loadAt(tex, col + (slot / ${pageHeight}) * ${kvDim / 4}, slot % ${pageHeight});
		}`;
		const scores = kernel(
			["q", "k"],
			`
				int t = y / ${heads}, head = y % ${heads}, last = p.x + t;
				int first = x * 4 + (p.y > 0 ? max(0, last - p.y) : 0);
				if (first > last) { value = vec4(-1e30); return; }
				int hq = head * ${headWidth}, hk = (head / ${heads / kvHeads}) * ${headWidth};
				vec4 sums = vec4(0);
				for (int d = 0; d < ${headWidth}; ++d) {
					vec4 v = loadAt(q, hq + d, t);
					sums += vec4(dot(v, cached(k, hk + d, first, p.y)), dot(v, cached(k, hk + d, min(first+1, last), p.y)),
						dot(v, cached(k, hk + d, min(first+2, last), p.y)), dot(v, cached(k, hk + d, min(first+3, last), p.y)));
				}
				bvec4 causal = lessThanEqual(ivec4(first) + ivec4(0,1,2,3), ivec4(last));
				value = mix(vec4(-1e30), sums * ${1 / Math.sqrt(headDim)}, causal);`, cacheFetch
		);
		// First reduce each causal score row, then normalize it once for all value channels.
		const softmax = kernel(
			["s"],
			`
				int last = p.x + y / ${heads};
				int n = (p.y > 0 ? min(last, p.y) : last) / 4 + 1;
				float m = -1e30;
				for (int j = 0; j < n; ++j) {
					vec4 v = loadAt(s, j, y);
					m = max(m, max(max(v.x, v.y), max(v.z, v.w)));
				}
				vec4 sum = vec4(0);
				for (int j = 0; j < n; ++j) sum += exp(loadAt(s, j, y) - m);
				value = vec4(m, 1.0 / dot(sum, vec4(1)), 0, 0);`
		);
		const probabilities = kernel(["s", "stats"], "vec2 v = loadAt(stats, 0, y).rg; value = exp(loadAt(s, x, y) - v.x) * v.y;");
		const attend = kernel(
			["prob", "v"],
			`
				int head = x / ${headWidth}, col = (head / ${heads / kvHeads}) * ${headWidth} + x % ${headWidth};
				int row = y * ${heads} + head, last = p.x + y;
				vec4 sum = vec4(0);
				int start = p.y > 0 ? max(0, last - p.y) : 0;
				for (int j = start; j <= last; j += 4) {
					vec4 w = loadAt(prob, (j - start) / 4, row);
					sum += w.x * cached(v, col, j, p.y) + w.y * cached(v, col, min(j+1, last), p.y)
						+ w.z * cached(v, col, min(j+2, last), p.y) + w.w * cached(v, col, min(j+3, last), p.y);
				}
				value = sum;`, cacheFetch
		);
		const copy = kernel(["src"], "value = loadAt(src, x - p.y, y - p.x);");
		const unpackQuery = qwen && kernel(["raw"], `
			int col = 2 * (x / ${headWidth}) * ${headWidth} + x % ${headWidth};
			value = loadAt(raw, col, y);`);
		const gateAttention = (qwen || lfm3) && kernel(["mixed", "raw"], `
			int head = x / ${headWidth};
			vec4 gate = ${qwen ? `loadAt(raw, (2 * head + 1) * ${headWidth} + x % ${headWidth}, y)`
				: `vec4(loadAt(raw, ${attentionDim / 4} + head / 4, y)[head % 4])`};
			value = loadAt(mixed, x, y) / (1.0 + exp(-gate));`);
		function attention(layer, weights, input, index, pos, count, length, table) {
			const qw = attentionDim / 4, kw = kvDim / 4;
			const raw = projectTo(layer.q, input, "rawQ", count);
			const q = qwen ? unpackQuery(surface("q", qw, count), qw, count, [raw]) : raw;
			const queries = rotateHeads(surface("rotQ", qw, count), qw, count,
				[norm(q, weights.q, qw, heads, count, "qn"), ...table]);
			const k = norm(projectTo(layer.k, input, "k", count), weights.k, kw, kvHeads, count, "kn");
			const v = projectTo(layer.v, input, "v", count);
			const windowSize = layer.type === "sliding_attention" ? slidingWindow : 0;
			const capacity = windowSize ? Math.min(length, ringSize) : length;
			const cacheWidth = kw * Math.ceil(capacity / pageHeight), cacheHeight = Math.min(capacity, pageHeight);
			const keys = surface("keys" + index, cacheWidth, cacheHeight);
			const values = surface("values" + index, cacheWidth, cacheHeight);
			const slot = windowSize ? pos % ringSize : pos;
			const x = Math.floor(slot / pageHeight) * kw, y = slot % pageHeight;
			rotateHeads(keys, kw, count, [k, ...table], y, x, y, x);
			copy(values, kw, count, [v], y, x, y, x);
			const cols = Math.ceil(Math.min(pos + count, windowSize ? windowSize + 1 : length) / 4);
			const maxCols = Math.ceil(Math.min(length, windowSize ? windowSize + 1 : length) / 4);
			const rows = count * heads;
			const s = scores(surface("scores" + windowSize, maxCols, rows), cols, rows, [queries, keys], pos, windowSize);
			const stats = softmax(surface("stats", 1, rows), 1, rows, [s], pos, windowSize);
			const prob = probabilities(surface("prob" + windowSize, maxCols, rows), cols, rows, [s, stats]);
			const mixed = attend(surface("attended", qw, count), qw, count, [prob, values], pos, windowSize);
			return gateAttention ? gateAttention(surface("gated", qw, count), qw, count, [mixed, raw]) : mixed;
		}
		function constant(name, data, h = 1) {
			const w = data.length / (4 * h);
			return upload(surface(name, w, h), w, h, data);
		}
		// Qwen's gated delta rule keeps a key-by-value state per head. Within a
		// block, derive each update from the incoming state and earlier deltas.
		// This lets all value channels run in parallel without a draw per token.
		function createGatedDelta() {
			const block = 16, dk = config.linear_key_head_dim, dv = config.linear_value_head_dim;
			const keyHeads = config.linear_num_key_heads, valueHeads = config.linear_num_value_heads;
			const keyWidth = keyHeads * dk / 4, valueWidth = valueHeads * dv / 4;
			const headGroup = valueHeads / keyHeads;
			const magnitudes = kernel(["qkv"], `
				float q2 = 0.0, k2 = 0.0;
				for (int j = 0; j < ${dk / 4}; ++j) {
					int col = x * ${dk / 4} + j;
					vec4 q = loadAt(qkv, col, y), k = loadAt(qkv, col + ${keyWidth}, y);
					q2 += dot(q,q); k2 += dot(k,k);
				}
				value = vec4(inversesqrt((q2 + 1e-6) * ${dk}.0), inversesqrt(k2 + 1e-6), 0, 0);`);
			const unitQK = kernel(["qkv", "inv"], `
				vec2 scales = loadAt(inv, (x % ${keyWidth}) / ${dk / 4}, y).rg;
				value = loadAt(qkv, x, y) * (x < ${keyWidth} ? scales.x : scales.y);`);
			const decayGates = kernel(["a", "b", "bias", "rate"], `
				float logDecay = 0.0;
				float biasH = loadAt(bias, x/4, 0)[x%4], rateH = loadAt(rate, x/4, 0)[x%4];
				for (int t = y - y % ${block}; t <= y; ++t) {
					float step = loadAt(a, x/4, t)[x%4] + biasH;
					logDecay += rateH * (max(step, 0.0) + log(1.0 + exp(-abs(step))));
				}
				float beta = 1.0 / (1.0 + exp(-loadAt(b, x/4, y)[x%4]));
				value = vec4(exp(logDecay), beta, logDecay, 0);`);
			// A past delta at j contributes (k_t·k_j) to the next prediction
			// and (q_t·k_j) to the readout, decayed over the interval (j,t].
			const interactions = kernel(["qk", "gates"], `
				int head = y % ${valueHeads}, t = y / ${valueHeads}, j = t - t % ${block} + x;
				if (j > t) { value = vec4(0); return; }
				int col = (head / ${headGroup}) * ${dk / 4};
				vec2 dots = vec2(0);
				for (int i = 0; i < ${dk / 4}; ++i) {
					vec4 k = loadAt(qk, ${keyWidth} + col + i, j);
					dots += vec2(dot(loadAt(qk, ${keyWidth} + col + i, t), k), dot(loadAt(qk, col + i, t), k));
				}
				vec3 gate = loadAt(gates, head, t).rgb;
				float decay = exp(gate.z - loadAt(gates, head, j).z);
				value = vec4(dots * decay * vec2(gate.y, 1.0), 0, 0);`);
			// Project the incoming state onto all keys (first rows) and queries
			// (second rows) of this block. A state texel stores four value channels.
			const projectState = kernel(["state", "qk", "gates"], `
				int head = x / ${dv / 4}, t = p.x + y % p.y;
				int col = (head / ${headGroup}) * ${dk / 4} + (y < p.y ? ${keyWidth} : 0);
				vec4 sum = vec4(0);
				for (int i = 0; i < ${dk / 4}; ++i) {
					vec4 k = loadAt(qk, col + i, t);
					sum += k.x * loadAt(state, x, 4*i) + k.y * loadAt(state, x, 4*i+1)
						+ k.z * loadAt(state, x, 4*i+2) + k.w * loadAt(state, x, 4*i+3);
				}
				value = sum * loadAt(gates, head, t).x;`);
			const solveDeltas = kernel(["qkv", "gates", "prior", "coeff"], `
				int head = x / ${dv / 4};
				vec4 delta[${block}];
				for (int i = 0; i <= y; ++i) {
					int t = p.x + i;
					vec4 d = loadAt(gates, head, t).y * (loadAt(qkv, ${2 * keyWidth} + x, t) - loadAt(prior, x, i));
					for (int j = 0; j < i; ++j) d -= loadAt(coeff, j, t * ${valueHeads} + head).x * delta[j];
					delta[i] = d;
				}
				value = delta[y];`);
			const readState = kernel(["prior", "delta", "coeff"], `
				int t = y - p.x, row = y * ${valueHeads} + x / ${dv / 4};
				vec4 sum = loadAt(prior, x, p.y + t);
				for (int j = 0; j <= t; ++j) sum += loadAt(coeff, j, row).y * loadAt(delta, x, j);
				value = sum;`);
			const advanceState = kernel(["state", "delta", "qk", "gates"], `
				int head = x / ${dv / 4}, last = p.x + p.y - 1;
				int col = ${keyWidth} + (head / ${headGroup}) * ${dk / 4} + y / 4;
				vec3 gate = loadAt(gates, head, last).rgb;
				vec4 sum = gate.x * loadAt(state, x, y);
				for (int j = 0; j < p.y; ++j) {
					int t = p.x + j;
					float k = loadAt(qk, col, t)[y%4];
					sum += k * exp(gate.z - loadAt(gates, head, t).z) * loadAt(delta, x, j);
				}
				value = sum;`);
			const zero = new Float32Array(4);
			return (layer, weights, input, index, pos, count) => {
				const chunk = (name, w) => surface(name, w, count);
				const packedWidth = layer.qkv.n / 4;
				const projected = projectTo(layer.qkv, input, "rawQKV", count);
				const history = surface("history" + index, packedWidth, window);
				const qkv = conv(chunk("qkv", packedWidth), packedWidth, count, [projected, history, weights.conv], pos);
				remember(history, packedWidth, window, [projected], pos, count);
				const inv = magnitudes(chunk("qkInv", keyHeads), keyHeads, count, [qkv]);
				const qk = unitQK(chunk("unitQK", 2 * keyWidth), 2 * keyWidth, count, [qkv, inv]);
				const a = projectTo(layer.a, input, "a", count), b = projectTo(layer.b, input, "b", count);
				const gates = decayGates(chunk("decays", valueHeads), valueHeads, count, [a, b, weights.bias, weights.decay]);
				const rows = count * valueHeads;
				const coeff = interactions(surface("interactions", block, rows), Math.min(count, block), rows, [qk, gates]);
				const states = [surface("stateA" + index, valueWidth, dk), surface("stateB" + index, valueWidth, dk)];
				if (pos === 0) {
					layer.stateIndex = 0;
					bindTarget(states[0], valueWidth, dk);
					gl.clearBufferfv(gl.COLOR, 0, zero);
				}
				const mixed = chunk("linearMix", valueWidth);
				for (let start = 0; start < count; start += block) {
					const size = Math.min(block, count - start);
					const state = states[layer.stateIndex];
					const prior = projectState(surface("prior", valueWidth, 2 * size), valueWidth, 2 * size, [state, qk, gates], start, size);
					const delta = solveDeltas(surface("delta", valueWidth, size), valueWidth, size, [qkv, gates, prior, coeff], start);
					readState(mixed, valueWidth, size, [prior, delta, coeff], start, size, start);
					layer.stateIndex = 1 - layer.stateIndex;
					advanceState(states[layer.stateIndex], valueWidth, dk, [state, delta, qk, gates], start, size);
				}
				const normalized = norm(mixed, weights.norm, valueWidth, valueHeads, count, "linearNorm");
				const z = projectTo(layer.z, input, "z", count);
				return swiglu(chunk("gated", valueWidth), valueWidth, count, [z, normalized]);
			};
		}
		const gatedDelta = qwen && createGatedDelta();
		const weights = layers.map((layer, i) => {
			const result = { op: constant("op" + i, layer.operatorNorm), ffn: constant("ffn" + i, layer.ffnNorm) };
			if (layer.postOperatorNorm) {
				result.postOp = constant("postOp" + i, layer.postOperatorNorm);
				result.postFfn = constant("postFfn" + i, layer.postFfnNorm);
			}
			if (layer.filter) {
				const filter = new Float32Array(layer.filter.length);
				const channels = filter.length / window;
				for (let j = 0; j < window; j++) {
					for (let c = 0; c < channels; c++) filter[j * channels + c] = layer.filter[c * window + j];
				}
				result.conv = constant("filter" + i, filter, window);
				if (layer.type === "linear_attention") {
					result.bias = constant("bias" + i, layer.bias);
					result.decay = constant("decay" + i, layer.decay);
					result.norm = constant("gdnNorm" + i, layer.norm);
				}
			} else if (layer.qScale) {
				result.q = constant("qn" + i, layer.qScale);
				result.k = constant("kn" + i, layer.kScale);
			}
			return result;
		});
		const lastNorm = constant("final", finalNorm);
		checkGL();
		// Only the vocabulary logits cross back to the CPU for sampling.
		let readback;
		return async (tokens, pos, length, logits) => {
			const count = tokens.length;
			const chunk = (name, w) => surface(name, w, count);
			let hidden = embed(tokens, chunk("hidden", width));
			const tables = {};
			for (const [type, { half, cos, sin }] of Object.entries(rotations)) {
				const table = (name, data) => upload(chunk(type + name, half / 4), half / 4, count,
					data.subarray(pos * half, (pos + count) * half));
				tables[type] = [table("cos", cos), table("sin", sin)];
			}
			for (const [i, layer] of layers.entries()) {
				const weightsForLayer = weights[i];
				const input = norm(hidden, weightsForLayer.op, width, 1, count, "input");
				let mix;
				if (layer.type === "conv") {
					const projected = projectTo(layer.input, input, "convInput", count);
					const history = surface("history" + i, width, window);
					mix = conv(chunk("mixed", width), width, count, [projected, history, weightsForLayer.conv], pos);
					remember(history, width, window, [projected], pos, count);
				} else if (layer.type === "linear_attention") {
					mix = gatedDelta(layer, weightsForLayer, input, i, pos, count);
				} else {
					mix = attention(layer, weightsForLayer, input, i, pos, count, length, tables[layer.type]);
				}
				const projected = projectTo(layer.output, mix, "out", count);
				const residual = add(chunk("residual", width), width, count, [hidden,
					norm(projected, weightsForLayer.postOp, width, 1, count, "postOp")]);
				const ffn = norm(residual, weightsForLayer.ffn, width, 1, count, "input");
				const gate = projectTo(layer.gate, ffn, "gate", count);
				const up = projectTo(layer.up, ffn, "up", count);
				const mid = swiglu(chunk("swiglu", layer.up.n / 4), layer.up.n / 4, count, [gate, up]);
				const down = projectTo(layer.down, mid, "out", count);
				hidden = add(chunk("hidden", width), width, count, [residual,
					norm(down, weightsForLayer.postFfn, width, 1, count, "postFfn")]);
			}
			if (logits) {
				const last = norm(hidden, lastNorm, width, 1, 1, "last", count - 1);
				const vocabWidth = Math.min(config.vocab_size, 2048);
				const out = surface("logits", vocabWidth, Math.ceil(config.vocab_size / vocabWidth), gl.R32F);
				let row = 0;
				for (const matrix of vocabulary) {
					// Llama's FP16 vocabulary spans several weight textures. Render them into one target.
					const h = Math.ceil(matrix.n / vocabWidth);
					if (matrix.fp16) {
						const partial = surface("vocabPartial", vocabWidth, h * vocabularyParts, gl.R32F);
						bindTarget(partial, vocabWidth, h * vocabularyParts);
						drawProjection(matrix, last.tex, vocabWidth, h * vocabularyParts, h);
						sumVocabulary(out, vocabWidth, h, [partial], row, h, row);
					} else {
						bindTarget(out, vocabWidth, h, row);
						drawProjection(matrix, last.tex, vocabWidth, h, h, row);
					}
					row += h;
				}
				if (!readback) {
					const red = gl.getParameter(gl.IMPLEMENTATION_COLOR_READ_FORMAT) === gl.RED &&
						gl.getParameter(gl.IMPLEMENTATION_COLOR_READ_TYPE) === gl.FLOAT;
					const stride = red ? 1 : 4;
					readback = { pixels: new Float32Array(out.w * out.h * stride), stride, format: red ? gl.RED : gl.RGBA };
				}
				gl.readPixels(0, 0, out.w, out.h, readback.format, gl.FLOAT, readback.pixels);
				checkGL();
				return readback;
			}
			// Limit queued work and report prefill progress after the GPU finishes the batch.
			const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
			gl.flush();
			try {
				let state;
				while ((state = gl.clientWaitSync(fence, 0, 0)) === gl.TIMEOUT_EXPIRED) {
					if (performance.now() - lastHeartbeat >= 500) {
						self.postMessage({ active: true });
						lastHeartbeat = performance.now();
					}
					await new Promise((resolve) => setTimeout(resolve, 4));
				}
				if (state === gl.WAIT_FAILED) throw new Error("WebGL2 could not finish prompt processing.");
			} finally {
				gl.deleteSync(fence);
			}
			checkGL();
		};
	}

	const forward = createForward();
	let lastHeartbeat = 0;

	function sample({ pixels, stride }, temperature) {
		let best = -1, max = -Infinity;
		for (let i = 0; i < config.vocab_size; i++) {
			// Gumbel-max draws a categorical sample directly from temperature-scaled logits.
			const logit = pixels[i * stride];
			const score = temperature > 0 ? logit - temperature * Math.log(-Math.log(Math.random())) : logit;
			if (score > max) { best = i; max = score; }
		}
		if (best < 0 || !Number.isFinite(max)) throw new Error("Invalid WebGL2 logits.");
		return best;
	}
	return async function generate(ids, limit, temperature, streamer, stopped, maskScores) {
		const tokens = Array.from(ids.data, Number);
		const length = Math.min(contextLimit, tokens.length + limit);
		streamer.put([tokens.map(BigInt)]);
		let pos = 0, logits;
		self.postMessage({ status: "Reading the prompt locally…" });
		while (pos < tokens.length) {
			const end = Math.min(tokens.length, pos + batchSize);
			logits = await forward(tokens.slice(pos, end), pos, length, end === tokens.length);
			pos = end;
			self.postMessage({ status: end === tokens.length ? "Generating locally…" : `Reading the prompt locally… ${Math.floor(100 * end / tokens.length)}%` });
		}
		for (let i = 0; i < limit; i++) {
			maskScores?.(logits.pixels, logits.stride);
			const token = sample(logits, temperature);
			streamer.put([[BigInt(token)]]);
			if (eos.has(token) || stopped() || i + 1 === limit) break;
			logits = await forward([token], pos++, length, true);
		}
		streamer.end();
	};
}
