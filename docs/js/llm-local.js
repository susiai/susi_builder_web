"use strict";

// The current local form is a closed object containing one score in [0, 1].
// Compile the field name from the schema. Reject unsupported constraints explicitly.
function compileScoreFormat(format, tokenizer) {
	const schema = format.json_schema?.schema, keys = Object.keys(schema?.properties ?? {});
	const key = keys[0], field = schema?.properties?.[key];
	if (format.type !== "json_schema" || schema?.type !== "object" || keys.length !== 1 ||
		schema.additionalProperties !== false || schema.required?.length !== 1 || schema.required[0] !== key ||
		Object.keys(schema).some(k => !["type", "properties", "required", "additionalProperties"].includes(k)) ||
		field?.type !== "number" || field.minimum !== 0 || field.maximum !== 1 ||
		Object.keys(field).some(k => !["type", "minimum", "maximum"].includes(k))) {
		throw Object.assign(new Error("Unsupported JSON response schema for the local decoder."), { code: "EFORM" });
	}
	// Each state lists the characters that may follow. Tokens can span several states.
	const start = new Map(), end = new Map();
	let cursor = start;
	for (const char of "{" + JSON.stringify(key) + ":") {
		const next = new Map();
		cursor.set(char, next);
		cursor = next;
	}
	for (const whole of ["0", "1"]) {
		const fraction = new Map(), afterDigit = new Map([["}", end]]);
		cursor.set(whole, new Map([["}", end], [".", fraction]]));
		for (const digit of whole === "0" ? "0123456789" : "0") {
			fraction.set(digit, afterDigit);
			afterDigit.set(digit, afterDigit);
		}
	}

	const candidates = new Map(), transitions = new Map();
	const alphabet = new Set("{" + JSON.stringify(key) + ":0123456789.}");
	const special = new Set(tokenizer.all_special_ids);
	for (const [piece, id] of tokenizer.get_vocab()) {
		if (!piece || special.has(id)) continue;
		// Byte-fallback tokenizers can spell ASCII as <0xHH>.
		const text = /^<0x[0-9A-Fa-f]{2}>$/.test(piece) ? String.fromCharCode(parseInt(piece.slice(3, 5), 16)) : piece;
		if (!alphabet.has(text[0]) || [...text].some(char => !alphabet.has(char))) continue;
		if (tokenizer.decode([id], { clean_up_tokenization_spaces: false }) !== text) continue;
		if (!candidates.has(text[0])) candidates.set(text[0], []);
		candidates.get(text[0]).push([id, text]);
	}
	function allowed(state) {
		if (transitions.has(state)) return transitions.get(state);
		const ids = new Map();
		for (const char of state.keys()) {
			for (const [id, text] of candidates.get(char) ?? []) {
				let next = state;
				for (const part of text) {
					next = next.get(part);
					if (!next) break;
				}
				if (next) ids.set(id, next);
			}
		}
		transitions.set(state, ids);
		return ids;
	}
	return () => {
		let state = start;
		return {
			get complete() { return state === end; },
			advance(id) {
				state = allowed(state).get(Number(id));
				if (!state) throw new Error("The decoder emitted a token outside the requested response format.");
			},
			mask(scores, stride = 1) {
				const saved = [];
				for (const id of allowed(state).keys()) {
					const index = id * stride;
					if (Number.isFinite(scores[index])) saved.push([index, scores[index]]);
				}
				if (!saved.length) throw Object.assign(new Error("The model has no available token for this JSON form."), { code: "EFORM" });
				scores.fill(-Infinity);
				for (const [index, score] of saved) scores[index] = score;
			}
		};
	};
}

globalThis.llmLocal = (function createBrowserBackend(temporary = false) {
	const root = "/Models/Chat/";
	const contextLimit = 8192;

	function isMobilePhone() {
		const browser = globalThis.navigator;
		const userAgent = browser?.userAgent ?? "";
		if (/\b(?:iPad|Tablet)\b/i.test(userAgent)) return false;
		return browser?.userAgentData?.mobile === true || /\biPhone\b|\bAndroid\b.*\bMobile\b/i.test(userAgent);
	}

	const primaryConfigKey = isMobilePhone() ? "chatLocalPrimaryMobile" : "chatLocalPrimaryDesktop";
	const defaultConfig = {
		chatProvider: "browser",
		chatLocalPrimary: "lfm3-1.7b-webgpu",
		chatLocalWebGL2: "lfm3-1.7b-webgl2",
		chatLocalFallback: "lfm2.5-350m-wasm",
		thinking: false
	};
	const metadata = [
		["generation_config.json", 219, "9e9e031ae8bca36eefcdcdd0b35d83c61baa01e31d68d5f5a961c9ca1a4b95bf"],
		["tokenizer.json", 9117040, "e7a95fce95bf5b0946d0ddb3f9d7caa030b7e850bbe92b0edb26bcf563e9f3d5"],
		["chat_template.jinja", 4116, "87a2728cb8dc9fe424d624542f6060ec05a1d285ebbec578bb078900e33396b5"]
	];
	const qwenSmallOriginal = {
		repo: "onnx-community/Qwen3-0.6B-ONNX", revision: "79346d370dfae34801d26993fda9ae2372900fd0"
	};
	const qwenSmallMetadata = [
		["config.json", 912, "8a04114ba59cc42b47d804d35d1d5c61d746ae4634f41f796768c6e302d39b9e"],
		["tokenizer_config.json", 10369, "7c5194eecfd95a4dcbd6b4b502af785d2541fd65a388d1cae7ad43693c67b802"],
		...metadata
	];
	const qwen35Small = {
		modelId: "qwen3.5-0.8b", label: "Qwen3.5 0.8B", toolFormat: "xml",
		repo: "onnx-community/Qwen3.5-0.8B-ONNX-OPT", revision: "38921de669a7e3195a843212a6f8fa3f78d1f550"
	};
	const qwen35SmallMetadata = [
		["config.json", 2849, "36fed6a902ccd06ef19a452bd5a0750bd88fe347d06ab75ef515615bac5b296d"],
		["generation_config.json", 248, "dc0cbe66543f310896469b7b1448af792f403293a1080baaf04d586c57b23e48"],
		["tokenizer.json", 19226111, "89da80cc6689bef4d90cc1028249436975ffb0814618f1d93c65310e05801a9b"],
		["tokenizer_config.json", 9161, "fccbff64ebe09343aa2171028657f5b038db96fb4f657609bc76743eddfa3b9d"],
		["chat_template.jinja", 7755, "273d8e0e683b885071fb17e08d71e5f2a5ddfb5309756181681de4f5a1822d80"]
	];
	const lfm350 = {
		modelId: "lfm2.5-350m", label: "LFM2.5 350M", toolFormat: "lfm2",
		repo: "onnx-community/LFM2.5-350M-ONNX", revision: "7dd4999565b0342c381ba90a3d8fc467d6df19c4"
	};
	const lfm350Metadata = [
		["config.json", 1443, "544d8d604bacf4cb89383c49c9a54621afa26a6741f3f55fd8b840ca1d640419"],
		["generation_config.json", 136, "94bfac0e1c207691baf4e172389a8efb114f8b60eb3a5c07a2f418aefa8f8bb6"],
		["tokenizer.json", 3297793, "29d43b4be8e8a896fefd7cd836ca6d6b4eedd249f823866ce0453b368e646f49"],
		["tokenizer_config.json", 3825, "e70cd070c2696bf1b0f1ad303c34502753670cca6f844637821cb1c37e6bea8d"],
		["chat_template.jinja", 2553, "013eed60546434b6967e3483153d8c5c37abcb1d667f8b1f914683f2a9411531"]
	];
	const gemma4WebGPU = {
		device: "webgpu", shaderF16: true, toolFormat: "gemma", supportsTools: false,
		stopTokens: ["<turn|>", "<|turn>", "<eos>"]
	};
	const gemma4VisionWebGPU = { ...gemma4WebGPU, vision: true, dtype: "q4f16" };
	const gemma4VisionMetadata = [
		["generation_config.json", 238, "e6a0b50de21a511f15ac4857b7f227f68ee60ecb1f11255d07b75e0bdc60e155"],
		["processor_config.json", 1689, "32bdf45d2ad4cc29a0822ddd157a182de76644f0419a6228d151495256e9813c"],
		["preprocessor_config.json", 43, "4457c6e8a09070d7d5d1cd983fbfb67ebafe602bd98120c3543a024f5d07056b"],
		["chat_template.jinja", 16317, "781d10940fbc44be40064b5d43a056fc486c84ceaa55538226368b57314132bf"],
		["tokenizer.json", 19439251, "47bd35616c7c782aaca6ccf48c75f3461d5877170984b8836b375107d0a9f566"],
		["tokenizer_config.json", 18590, "175c298b7bedbe83b3f2d6eecdc1fc9058cb4ff6d9f115c5990bc82d96336b9e"]
	];
	const models = [
		{
			...lfm350, id: "lfm2.5-350m-webgpu", device: "webgpu", dtype: "q4f16", shaderF16: true,
			files: [
				...lfm350Metadata,
				["onnx/model_q4f16.onnx", 182827, "3012c28a119828561c90196331435d91c43c1a6ab4898ac79715585fff1dff85"],
				["onnx/model_q4f16.onnx_data", 254965760, "9256ecd417b801b441d926ebe5ead4ebf50ac1a5a0f8f7914cf60d9d6452ef69"]
			]
		},
		{
			...qwen35Small, id: "qwen3.5-0.8b-webgpu", device: "webgpu", dtype: "q4f16", shaderF16: true,
			files: [
				...qwen35SmallMetadata,
				["onnx/embed_tokens_q4f16.onnx", 1064, "8218531ac44ae9978d50647f1d907c53c308f758514b992504238c77843c254d"],
				["onnx/embed_tokens_q4f16.onnx_data", 147005440, "ec4a1f13ff942653b52000a7a0ec40504110d8be9a0ecab2da4d3063588ed563"],
				["onnx/decoder_model_merged_q4f16.onnx", 697833, "bd556c6ba812cb7c46328d0caf05e9c3a7e3b8b644add85ae21ad7054524d387"],
				["onnx/decoder_model_merged_q4f16.onnx_data", 435777536, "e3459410bf09b756150fb590778f09a52dda85ca1426f65ecac18192fac18b91"]
			]
		},
		{
			id: "llama-3.2-1b-instruct-webgpu", modelId: "llama-3.2-1b-instruct", label: "Llama 3.2 1B Instruct",
			detail: "Text chat · Built with Llama", device: "webgpu", dtype: "q4f16", shaderF16: true,
			supportsTools: false, stopTokens: ["<|eot_id|>", "<|eom_id|>", "<|end_of_text|>"],
			repo: "onnx-community/Llama-3.2-1B-Instruct-ONNX", revision: "14007543b6dc92de88daf96a9aa85d2f95ace6ef",
			files: [
				["LICENSE.txt", 7712, "0b4284c1f87029e67654c7953afa16279961632cf73dcfe33374c4c2f298fa35"],
				["config.json", 1161, "7004209e8cdba9890495946c86705430d67c4d167c45df8021df9c3466341ec4"],
				["generation_config.json", 188, "cc5b5a4024436a2188736eafbe1651f7e758f5478e0200eb0aeb3c2abf445660"],
				["chat_template.jinja", 3827, "5816fce10444e03c2e9ee1ef8a4a1ea61ae7e69e438613f3b17b69d0426223a4"],
				["tokenizer.json", 11574638, "3a223ade375cc1d13b04e897ce1d36a04f50140e1ba3d107021ea68d4b5e614c"],
				["tokenizer_config.json", 54557, "fb8e113b6240ab997fe87464b8b58697cc769a8df40699356e8524d0dfc60c0e"],
				["onnx/model_q4f16.onnx", 149790, "fccc573530dbefac92a36797262e4228dc6fb474734d80f6781e37744550333c"],
				["onnx/model_q4f16.onnx_data", 1089605632, "3f11fd184cd0b34f359cc2696c898026dfc0e169e56c3a2505ae964948a873f1"]
			]
		},
		{
			...qwenSmallOriginal,
			id: "qwen3-0.6b-webgpu", modelId: "qwen3-0.6b", label: "Qwen3 0.6B", selectable: false,
			device: "webgpu", dtype: "q4f16", shaderF16: true,
			files: [
				...qwenSmallMetadata,
				["onnx/model_q4f16.onnx", 569789750, "9e33a5911974174761d0dfdcc0bec975d9c45af0eae5e9eb647b8ba9442a8f91"]
			]
		},
		{
			// Keep this model available to saved configurations and cached downloads.
			id: "qwen3-1.7b-webgpu", modelId: "qwen3-1.7b", label: "Qwen3 1.7B", selectable: false,
			device: "webgpu", dtype: "q4f16", shaderF16: true,
			repo: "sunxanadu/Qwen3-1.7B-ONNX-web", revision: "faf6f7aafaf8b0e80954ae165d83059cf865854e",
			files: [
				["config.json", 892, "02db82ca7ad8c14257371f41ce4e92f8c8709448afa20b1d74d6f506430ef0d5"],
				["tokenizer_config.json", 9705, "b0a8115cf05a7002cbe2575058c0139c1dee3f06f221c05717c3444947d78b9f"],
				...metadata,
				["onnx/model_q4f16.onnx", 329917, "5699d47a0a75502c628f9bfa624d61e1fa046b06f46544a8a1405c5d24fbcd1f"],
				["onnx/model_q4f16.onnx_data", 1138917376, "b1b2617c6929842acfa83f71632ac573ac13a0898132a0c57d310b60a2cbde8a"]
			]
		},
		{
			id: "lfm2.5-1.2b-instruct-webgpu", modelId: "lfm2.5-1.2b-instruct", label: "LFM2.5 1.2B Instruct",
			device: "webgpu", dtype: "q4f16", shaderF16: true, toolFormat: "lfm2",
			repo: "LiquidAI/LFM2.5-1.2B-Instruct-ONNX", revision: "10f72e70abf67ac0fd7ebf15bc5854726891d864",
			files: [
				["config.json", 1599, "dd5d4c6e32a992ad7ddac5c07f5e4711e42c69125f2b94287af7a8ec19963be5"],
				["generation_config.json", 131, "25f750b7e6a790f86ed01cd6f128f905152cb60bbfe2e6618ceca833b452cf80"],
				["tokenizer.json", 3297799, "0a1f2cb9fc2769030ca1f4207e81c1af493319373d41b8d3cf5be53860c13760"],
				["tokenizer_config.json", 2391, "0f11f4ffa5750369414bb24e41f26e2bbf23f1d01def533cad5f584e59ae3bef"],
				["chat_template.jinja", 1783, "f05bf4b967dc993bdc7a2fe6e43759ee218eb0eb340d68b063e1c4f8ad148176"],
				["onnx/model_q4f16.onnx", 182795, "a9986ad188200507342ac32f727aa4691edb5428b0aa8c4a9fbdf0c85a6fe667"],
				["onnx/model_q4f16.onnx_data", 760279040, "46cfacc12941150620a3f644a5269e9baebd75d681cfa09cadeef71b8ed64ac2"]
			]
		},
		{
			id: "lfm3-1.7b-webgpu", modelId: "lfm3-1.7b", label: "LFM3 1.7B",
			detail: "Built for Agentic Tool Use · 1.1 GB download",
			device: "webgpu", dtype: "q4f16", shaderF16: true, toolFormat: "xml", prefillChunkSize: 256,
			repo: "onnx-community/LFM3-1.7B-ONNX", revision: "ab9fec4c681a25bec3b48b0b97a62fc2660a2985",
			files: [
				["config.json", 1549, "beb7c0a3e61147e15b50151728b8dc15b994c46a3cd524264b98b1485b1acf9c"],
				["generation_config.json", 241, "422ed8749f8849f763ffe836a709a2c58e1adcf3d32dfa4da48b3959e87ecce9"],
				["tokenizer.json", 17908635, "7e226e34bface23ccf6e495d157bf77186c1c30a7659880e1a8994db528c3701"],
				["tokenizer_config.json", 14262, "4e1748d03b2162c6cf5d53b13cd0cf01aae0c98d47a8b99bfb737d7fdc3d1d05"],
				["chat_template.jinja", 12129, "f45005c50cd2a97329722bf3a2dee9f16c04cdf825a589b280fb7e99e6827818"],
				["onnx/model_q4f16.onnx", 296714, "ef4f1e8b5e1af2e1a64230c71a344954fa047db7f3d718437908030817a0ee73"],
				["onnx/model_q4f16.onnx_data", 1087789056, "7a83bb217011b85cdab7f0d42806f32b86dc4365201fd5a68bffa5b41f40cce7"]
			]
		},
		{
			id: "lfm3-vl-2b-webgpu", modelId: "lfm3-vl-2b", label: "LFM3-VL-2B", selectable: false,
			detail: "Vision · text and images", device: "webgpu", shaderF16: true, vision: true, toolFormat: "xml",
			dtype: { vision_encoder: "fp16", embed_tokens: "fp16", decoder_model_merged: "q4f16" },
			repo: "onnx-community/LFM3-VL-2B-ONNX", revision: "d40cacd75af603679f80574054ab763d3ebd8f3b",
			files: [
				["config.json", 3421, "1940d512805a564f7b6ae1b896470d11eaf6770950ac3e32d279e84621775d31"],
				["generation_config.json", 323, "30b1115bcdc4e5671567a5b1255a2f3d2f5a912a79292051c6f1e9db81b5e8c4"],
				["chat_template.jinja", 12129, "f45005c50cd2a97329722bf3a2dee9f16c04cdf825a589b280fb7e99e6827818"],
				["processor_config.json", 1535, "d3d5c3f9dc3d3f25c3177ba8bb05938b53c51799244af1ca6406cde78924b84e"],
				["preprocessor_config.json", 577, "867a27105d065821d30fa584af2cd3178c5458d4608c995e58511e3dc74fb84c"],
				["tokenizer.json", 17908258, "a39eed58008cbcbc09e5b629b81338a654269c64cd13348aaa6090f4db75c7e7"],
				["tokenizer_config.json", 14476, "0003700bc4c3fad69039fe5f5ddfff17945b54c13a1f6183486e4b88c59e46df"],
				["onnx/decoder_model_merged_q4f16.onnx", 303156, "8428c97f1c72b0dee668560f6af5030bc20ec3e57b4130f934b5eed2d0950ac8"],
				["onnx/decoder_model_merged_q4f16.onnx_data", 1036277760, "678e64d42eb43e70bf4c948df3f8c95f01f6eb9f3ef7bfb44d4909dc94731066"],
				["onnx/embed_tokens_fp16.onnx", 637, "e77a6d740efc0da1ac3ed0245ff586b64680f810fbbd0acc1142d96c1a8325f6"],
				["onnx/embed_tokens_fp16.onnx_data", 524288000, "6770d1af0a4e93b06b66635bf236d1bfa53ee1f7394eadc279b56c6ed0d6fc0c"],
				["onnx/vision_encoder_fp16.onnx", 157822, "a16079cabb4d973591205ac36f25bbf3b1867e0c5101232f649985f833e32051"],
				["onnx/vision_encoder_fp16.onnx_data", 378761216, "7c1fb02f4453f87940a9268b69a8137053ef1317255b08690d4e45a44d6eda80"]
			]
		},
		{
			id: "qwen3.5-2b-webgpu", modelId: "qwen3.5-2b", label: "Qwen3.5 2B", selectable: false,
			device: "webgpu", dtype: "q4f16", shaderF16: true, toolFormat: "xml",
			repo: "onnx-community/Qwen3.5-2B-ONNX-OPT", revision: "ed446636739bf426e73c5a00714fd8e010d36c21",
			// AutoModelForCausalLM opens only the text sessions of this multimodal export.
			files: [
				["config.json", 2993, "b028de63b0ed8b37107acaaf1475d40d6d4feb5721153674e7d1d0bdbfd0f258"],
				["generation_config.json", 248, "dc0cbe66543f310896469b7b1448af792f403293a1080baaf04d586c57b23e48"],
				["tokenizer.json", 19226111, "89da80cc6689bef4d90cc1028249436975ffb0814618f1d93c65310e05801a9b"],
				["tokenizer_config.json", 10069, "5dcac2c1306b11d1e18ec4c024a174bded2ca3178ce87b0aa590711696407f3d"],
				["chat_template.jinja", 7755, "273d8e0e683b885071fb17e08d71e5f2a5ddfb5309756181681de4f5a1822d80"],
				["onnx/embed_tokens_q4f16.onnx", 1064, "802a072ff21f540eda7f343aa71dbb0354c8859caaf34f09b3bf8117725d7de8"],
				["onnx/embed_tokens_q4f16.onnx_data", 294010880, "650aa8eb39b7404ca2c908d78243c82b6fd88321feeb8fca175745806c6b3a81"],
				["onnx/decoder_model_merged_q4f16.onnx", 707377, "c567d4d34dc97185e85bb40c9c30d6f73133858b1f8a32b90166b7fea4b653bf"],
				["onnx/decoder_model_merged_q4f16.onnx_data", 1088892928,
					"06dd7841f90e5c4ecc029193a29478750ae9dcbfeaf8cfb223cf8b69cc5666d6"]
			]
		},
		{
			id: "qwen3.5-4b-webgpu", modelId: "qwen3.5-4b", label: "Qwen3.5 4B",
			detail: "Vision · text and images · 3.0 GB download", device: "webgpu", dtype: "q4f16",
			shaderF16: true, vision: true, toolFormat: "xml",
			repo: "onnx-community/Qwen3.5-4B-ONNX-OPT", revision: "bb072268d0912bdc5cf4f41c8c6f53a03fd68624",
			files: [
				["config.json", 3198, "c6f9834460177e3821e035900320fa24bd11ad1c9f14bfe2e78e4398e38c4937"],
				["generation_config.json", 248, "dc0cbe66543f310896469b7b1448af792f403293a1080baaf04d586c57b23e48"],
				["chat_template.jinja", 7756, "a4aee8afcf2e0711942cf848899be66016f8d14a889ff9ede07bca099c28f715"],
				["processor_config.json", 1300, "14932921ca485d458a04dafd8069fbb0a4505622a48208d19ed247115801385b"],
				["preprocessor_config.json", 336, "6a970fd06f30e6943b3e2c14d5d3b42d49b06cf99b99103d56689bef462d90f8"],
				["tokenizer.json", 19226111, "89da80cc6689bef4d90cc1028249436975ffb0814618f1d93c65310e05801a9b"],
				["tokenizer_config.json", 10070, "2653056d02b8cf4452fa17e0048ec1d1504a2650d719ea0f928e0d216921f993"],
				["onnx/decoder_model_merged_q4f16.onnx", 933554, "8f159924389ced435ff445b9aaf1604d7de7756961299568f106990415bedcbb"],
				["onnx/decoder_model_merged_q4f16.onnx_data", 2065635328,
					"83a2b12931978d2a3577f1f1a19e7ec42b87a760e87567dd26313fd933dcddd3"],
				["onnx/decoder_model_merged_q4f16.onnx_data_1", 367513600,
					"fc1bb145d8839272a87c71e0cb4d34832a0d7bb4de06ab4fb74fea1aa6ddf7e5"],
				["onnx/embed_tokens_q4f16.onnx", 1064, "0e5fe965e5575b6428b7dea82661ed09bf7abadf29450c279e46e8113745110e"],
				["onnx/embed_tokens_q4f16.onnx_data", 367513600, "fc1bb145d8839272a87c71e0cb4d34832a0d7bb4de06ab4fb74fea1aa6ddf7e5"],
				["onnx/vision_encoder_q4f16.onnx", 394142, "68b093637448ec24a8f364546be8ce1d7ce6712b2c6df3de033e38382138ba32"],
				["onnx/vision_encoder_q4f16.onnx_data", 198159360, "c52931db472718a0b045b03487497e01b29a63028944bcc57019c20ef4ea15ff"]
			]
		},
		{
			...gemma4VisionWebGPU,
			id: "gemma-4-e2b-instruct-webgpu", modelId: "gemma-4-e2b-instruct", label: "Gemma 4 E2B Instruct",
			detail: "Vision · Q4F16 · 3.4 GB download",
			repo: "onnx-community/gemma-4-E2B-it-ONNX", revision: "6f21c99d7e18237f8d2ce92aadfdbfeba877f63a",
			files: [
				["config.json", 5549, "5494e6677d9e150ea20ba3101ae8a32b0f141004626f052725d8bf48991b9faa"],
				...gemma4VisionMetadata,
				["onnx/embed_tokens_q4f16.onnx", 5621, "d7ca53f6a169471b5699b2f57ee4c7aa2c73732b0152f3909e64b71384444825"],
				["onnx/embed_tokens_q4f16.onnx_data", 1590689792, "024b199e6358ed42970f807686add5f9430d7e254ca7ce22fc9c83f015b9c517"],
				["onnx/decoder_model_merged_q4f16.onnx", 673231, "73c0f1fe04f9a3a048fb3319c0671b6cf0346bf33a3a8624c853bcffe01c24a4"],
				["onnx/decoder_model_merged_q4f16.onnx_data", 1519700992, "3b27245a7396cb7039a4e4118bd2a8aa35106bae381522edf7c4867b5f22bb10"],
				["onnx/vision_encoder_q4f16.onnx", 189124, "e0a4e48e519ade4eeddbb4cdadb812a7251aea871f7fb5f50576615fd3af22a3"],
				["onnx/vision_encoder_q4f16.onnx_data", 99189440, "0835071d2c79c105f8e1b549b7f8dd8c9af07fa95f01ead2e7add280602d3c6d"],
				["onnx/audio_encoder_q4f16.onnx", 260446, "5e0deb22791685c792d4b8e089deef9670fa4a4cecde434213d6a742e58fc3fa"],
				["onnx/audio_encoder_q4f16.onnx_data", 171258112, "df58e61a00bafa9449ee5fd52895ce952f158bbdd1fe38df8a68f48f36842e62"]
			]
		},
		{
			...gemma4VisionWebGPU,
			id: "gemma-4-e4b-instruct-webgpu", modelId: "gemma-4-e4b-instruct", label: "Gemma 4 E4B Instruct", selectable: false,
			detail: "Vision · Q4F16 · 5.2 GB download",
			repo: "onnx-community/gemma-4-E4B-it-ONNX", revision: "2b6d2e26a962f70a33da8f7cd81e1afdd8d9cfb2",
			files: [
				["config.json", 5741, "3251c77df50bccec2037f7e06a023105aeacbc89b784d990b1d279fc83ff9b1f"],
				...gemma4VisionMetadata,
				["onnx/embed_tokens_q4f16.onnx", 5619, "aa48aa1806eda0ea42b79cd8eea355aebaf3b6ae3b04190bfee7ceef308603a4"],
				["onnx/embed_tokens_q4f16.onnx_data", 2017460224, "fd0f39c08f7e20a31145c2351a76a408b6c4ab60d15cc33f40e29cf30c0b2451"],
				["onnx/decoder_model_merged_q4f16.onnx", 850610, "43aa27452be3dd7fbb9524257dd66af957add748ddab20ea63ae71923e59aa08"],
				["onnx/decoder_model_merged_q4f16.onnx_data", 2074847232, "b6aa13eab3ecdf4721293e93c806c279ca0516956187f7aec63ee90ec7216e73"],
				["onnx/decoder_model_merged_q4f16.onnx_data_1", 812318720, "84e1c5f09ba88a5351959e4f73f62bce46f92dc19a7d7c82376ef36771c26a30"],
				["onnx/vision_encoder_q4f16.onnx", 189126, "7475ce3d5d98d74003410367cc53f23ddb38891e1847cce0a4535fb6d953c540"],
				["onnx/vision_encoder_q4f16.onnx_data", 100762304, "6cada2b035aed2284ef3a379fb6523906b95da1c1a24af7182161342d1269a52"],
				["onnx/audio_encoder_q4f16.onnx", 260446, "abf9f3db89b336579c786704e147747085ccca23f28ecdf33f6736a93e3fbc47"],
				["onnx/audio_encoder_q4f16.onnx_data", 172167424, "814635b03d618d2513d377e051d491d0a5448f1407864fb2535e4b8182f9eced"]
			]
		},
		{
			...gemma4WebGPU,
			id: "gemma-4-12b-instruct-webgpu", modelId: "gemma-4-12b-instruct", label: "Gemma 4 12B Instruct",
			detail: "Text chat · Q4F16 · 7.5 GB download",
			dtype: { embed_tokens: "q4f16", decoder_model_merged: "q4f16" },
			repo: "AMINOXDEV/gemma-4-12B-it-ONNX", revision: "90e0a27bf539717b6055d7e434b9faa1f0dbd9ff",
			files: [
				["LICENSE", 11358, "cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30"],
				["NOTICE", 544, "cd5731ec4b3701691ab30b22cb1ed0cb27d9014c9b1a37e56cb7939bb36634b8"],
				["config.json", 3555, "ec35955f4813fdde96408996fa6e871ffa4cc26b0245827a3745076be3563439"],
				["generation_config.json", 260, "a8349d9bd64cc5841297fcb5002f0fdc4749c473c8f1b10ea337f9ce4ee7014e"],
				["chat_template.jinja", 18683, "ae53464bf3be25802b3a5b37def7fd89667067d7577049b3b2d74c4d8de4c6d4"],
				["tokenizer.json", 32157161, "9788bdb6a021b3170357cd3587b5d622b1177561ad3c5bf43d73728fd71aeacb"],
				["tokenizer_config.json", 22222, "589767afaacec6504fef7cc584b8ec703ed7d92b19c86fc2df459d476fc78e8c"],
				["onnx/embed_tokens_q4f16.onnx", 856, "8aa8a9d328ff4f19b8193e92f29f465071916a454846c12f869df8eb483828f9"],
				["onnx/embed_tokens_q4f16.onnx_data", 581959680, "cf31a4a6627da052c5eab97afac938b0e55805fee8c592b9e682e549d429b47d"],
				["onnx/decoder_model_merged_q4f16.onnx", 477584, "993baa505c25912ebb4f3f76556650319b3accf0ee85def97fd06be6e2d626f5"],
				["onnx/decoder_model_merged_q4f16.onnx_data", 1873099776, "6436d7d19cd2233f0ba3590f5c6a1c61e0b92e1dcd347ef14b2c9678561f1935"],
				["onnx/decoder_model_merged_q4f16.onnx_data_1", 1845312512, "2afb1a213ad66d11b1ad07e8c684f2a61fd3b58f62a3d809286b9c6905f1f3f8"],
				["onnx/decoder_model_merged_q4f16.onnx_data_2", 1855536128, "c50324ba7e1271ab523af72936f19b981f167699f55f0558916a7978816dcfd9"],
				["onnx/decoder_model_merged_q4f16.onnx_data_3", 1346568192, "72e7bcf56b88b4d4d43cf40d6ded356a26f200b521afa0be66d93a323895f58b"]
			]
		},
		{
			...lfm350, id: "lfm2.5-350m-wasm", device: "wasm", dtype: "q4", cpuRuntime: true,
			files: [
				...lfm350Metadata,
				["onnx/model_q4.onnx", 183442, "d1a705712e93aafaba1346b32245fa59e7857a46e2272003c0e8c524977e0de8"],
				["onnx/model_q4.onnx_data", 293629952, "71ec6ad38a4c463dcb3dba671d06a1d9861be3a23e51290d818b95c0b7d2a5db"]
			]
		},
		{
			...qwen35Small, id: "qwen3.5-0.8b-wasm", device: "wasm", dtype: "q4", cpuRuntime: true,
			files: [
				...qwen35SmallMetadata,
				["onnx/embed_tokens_q4.onnx", 857, "8773dcf4858f855bfce13def4356ca17e0bc516a477154496b6ffb6dd6d084dc"],
				["onnx/embed_tokens_q4.onnx_data", 162897920, "9210b1d26eb14136d3522584d17da14cc5f4b82b6f5607e6d80d59424a8cbe99"],
				["onnx/decoder_model_merged_q4.onnx", 576621, "7390858c80a67275d8cb81fb70f66a24d3b86fe333057c1312de09c184a2d41b"],
				["onnx/decoder_model_merged_q4.onnx_data", 483655680, "1a9165072dd51a9b6a917b6357a3686372b7429313022802cd4c9a730e8c9749"]
			]
		},
		{
			id: "qwen3-0.6b-wasm", modelId: "qwen3-0.6b", label: "Qwen3 0.6B", selectable: false,
			device: "wasm", dtype: "q4", cpuRuntime: true,
			repo: "onnx-community/Qwen3-0.6B-ONNX-OPT", revision: "4799e655597b49210adb5c1ebe5b9d3bd04005a0",
			files: [
				["config.json", 1770, "86c544072c56874ad015eb70647bba4a2df163f66968dfced8ea0ca387fcae16"],
				["generation_config.json", 249, "7dfbda99ac3e2efae82d814cedf73f4a5f63eb46298d486b4ff779bab7ee496d"],
				["tokenizer.json", 9117036, "40ae5d1ee027b985684a3bbeef4ee16b2b5697d1d90658bec5bc5d2a73018bd7"],
				["tokenizer_config.json", 5051, "04984a9d62f1a94b929fca5670c1ab4f66aa330877816038fa88a41a158bd4b6"],
				["chat_template.jinja", 4168, "a55ee1b1660128b7098723e0abcd92caa0788061051c62d51cbe87d9cf1974d8"],
				["onnx/model_q4.onnx", 369635, "be5f0d8d03ac387bdd2d2582e4e114ca3c23a44b70bf03be609844542107745c"],
				["onnx/model_q4.onnx_data", 403007488, "22f7763f31c1be426affc5b14cc37aa9c1c48e29d8ff043551a20606bd105e0f"]
			],
			// Reuse a complete older WASM download when the smaller build is absent.
			cachedBuild: {
				...qwenSmallOriginal, dtype: "q8",
				files: [
					...qwenSmallMetadata,
					["onnx/model_quantized.onnx", 617687575, "ccf8734e59fdf7475b2dc0c117005e267a3a08342c1d951e0a79f0bce57bf62a"]
				]
			}
		}
	];
	// Both GPU implementations consume the same pinned model files and cache keys.
	for (const modelId of ["lfm2.5-350m", "qwen3.5-0.8b", "llama-3.2-1b-instruct", "lfm3-1.7b"]) {
		const primary = models.find(model => model.id === modelId + "-webgpu");
		// The Qwen decoder's tied LM head also supplies its input embeddings.
		const files = primary.files.filter(([name]) => !name.startsWith("onnx/embed_tokens_"));
		models.push({ ...primary, files, id: modelId + "-webgl2", device: "webgl2", shaderF16: false });
	}
	let engine;
	let operation;
	const concurrentBackends = new Set();
	let preparation;
	let activePairKey;
	let modelChannel;
	let retryPending = false;

	function assets(model, build) {
		const { repo, revision, files } = build;
		const modelPath = `${root}${model.modelId ?? model.id}/${revision}/`;
		// The CPU-only build includes quantized embedding kernels omitted from the WebGPU build.
		const runtime = model.device === "webgl2" ? [] : build.cpuRuntime ? transformerModelAssets.cpuRuntime : [transformerModelAssets.runtime];
		return [...runtime, ...files
			.map(([name, size, digest]) => ({
				name, size, digest, path: modelPath + name,
				url: `https://huggingface.co/${repo}/resolve/${revision}/${name}`
			}))];
	}

	const modelPaths = new Set(models.flatMap(model => {
		const builds = model.cachedBuild ? [model, model.cachedBuild] : [model];
		return builds.flatMap(build => assets(model, build).map(asset => asset.path.slice(1)));
	}));
	// Keep cached QAT Mobile builds out of workspace backups after switching to Q4F16.
	const gemma4QatMobileFiles = [
		"config.json", "generation_config.json", "processor_config.json", "preprocessor_config.json",
		"chat_template.jinja", "tokenizer.json", "tokenizer_config.json",
		"onnx/embed_tokens_q2f16.onnx", "onnx/embed_tokens_q2f16.onnx_data",
		"onnx/decoder_model_merged_q2f16.onnx", "onnx/decoder_model_merged_q2f16.onnx_data",
		"onnx/vision_encoder_fp16.onnx", "onnx/vision_encoder_fp16.onnx_data",
		"onnx/audio_encoder_q2f16.onnx", "onnx/audio_encoder_q2f16.onnx_data"
	];
	for (const [path, files] of [
		["gemma-4-e2b-instruct/a7f19b0ab28252b77cea830f52b8290b2479c87d", gemma4QatMobileFiles],
		["gemma-4-e4b-instruct/8bd93f348b091ba6976d502da00350b4ce133f36",
			[...gemma4QatMobileFiles, "onnx/decoder_model_merged_q2f16.onnx_data_1"]]
	]) {
		for (const name of files) modelPaths.add(root.slice(1) + path + "/" + name);
	}

	function modelPair(primaryId, fallbackId, webgl2Id = defaultConfig.chatLocalWebGL2) {
		const webgl2 = models.find(model => model.id === webgl2Id && model.device === "webgl2");
		const primary = models.find(model => model.id === primaryId && model.device === "webgpu");
		const fallback = models.find(model => model.id === fallbackId && model.device === "wasm");
		if (!primary || !webgl2 || !fallback) throw new Error("Select a WebGPU, WebGL2, and WASM model in Chat Models.");
		const candidates = [primary, webgl2, fallback];
		return { primary, fallback, candidates, key: JSON.stringify(candidates.map(model => [model.id, model.revision])) };
	}

	function modelForDevice(id, device) {
		if (!id) return;
		return models.find(model => model.device === device && (model.id === id || model.modelId === id));
	}

	function localConfig(config) {
		const { chatLocalModel, chatLocalPrimary, chatLocalFallback } = config;
		return {
			chatLocalPrimary: config[primaryConfigKey] ?? chatLocalPrimary ??
				modelForDevice(chatLocalModel, "webgpu")?.id ?? defaultConfig.chatLocalPrimary,
			chatLocalWebGL2: config.chatLocalWebGL2 ?? defaultConfig.chatLocalWebGL2,
			chatLocalFallback: chatLocalFallback ?? modelForDevice(chatLocalModel, "wasm")?.id ?? defaultConfig.chatLocalFallback
		};
	}

	function requestSelection(id, fallbackId, device, webgl2Id) {
		if (device === undefined || fallbackId !== undefined) return modelPair(id, fallbackId, webgl2Id);
		// Standalone callers can still pass a model ID and an explicit device.
		if (device === "auto") return modelPair(modelForDevice(id, "webgpu")?.id, modelForDevice(id, "wasm")?.id, webgl2Id);
		const primary = modelForDevice(id, device);
		if (!primary) throw new Error("Select a supported browser model and device.");
		return { primary, candidates: [primary], key: primary.id };
	}

	function supportsImages({ model, device, fallbackModel }) {
		const primaryDevice = device && device !== "auto" && fallbackModel === undefined ? device : "webgpu";
		return modelForDevice(model, primaryDevice)?.vision === true;
	}

	const deviceLabels = { webgpu: "WebGPU", webgl2: "WebGL2", wasm: "WASM" };
	const modelLabel = model => `${model.label} · ${deviceLabels[model.device]}`;

	function readyState({ model, fallbackReason }) {
		return {
			ready: true, device: model.device, label: modelLabel(model) + (fallbackReason ? " (fallback)" : ""),
			message: "", fallbackReason
		};
	}

	async function checkDevice(model, signal) {
		if (model.device === "webgl2") {
			modelWebGLContext().getExtension("WEBGL_lose_context")?.loseContext();
			return;
		}
		if (model.device !== "webgpu") return;
		const adapter = await untilAborted(Promise.resolve(navigator.gpu?.requestAdapter()).catch(() => undefined), signal);
		if (!adapter) throw new Error("WebGPU is unavailable in this browser.");
		if (model.shaderF16 && !adapter.features.has("shader-f16")) {
			throw new Error("The selected model requires WebGPU shader-f16 support.");
		}
		return Math.min(adapter.limits.maxBufferSize, adapter.limits.maxStorageBufferBindingSize);
	}

	async function status({ model, webgl2Model, fallbackModel, device, timeoutMs }, { onProgress, signal, prepare = false } = {}) {
		try {
			signal?.throwIfAborted();
			const pair = requestSelection(model, fallbackModel, device, webgl2Model);
			const occupied = operation && activePairKey !== pair.key;
			if (!occupied) usePair(pair);
			if (!prepare || occupied) {
				if (!occupied && engine?.ready) return readyState(engine);
				return { ready: false, pending: true,
					label: pair.fallback ? "Browser model · loads on send" : modelLabel(pair.primary),
					modelOrder: pair.candidates.map(modelLabel).join(" → ") };
			}
			const session = await preparePair(pair, { onProgress, signal, timeoutMs, allowRetry: !operation });
			return readyState(session);
		} catch (error) {
			signal?.throwIfAborted();
			return { ready: false, label: "", message: error.message || String(error) };
		}
	}

	async function download(vfs, id, device, report = () => {}, signal) {
		const model = modelForDevice(id, device);
		if (!model) throw new Error("Select a supported browser model and device.");
		await checkDevice(model, signal);
		await prepareAssets(vfs, model, report, signal);
	}

	async function prepareAssets(vfs, model, report, signal, timeoutMs) {
		const downloadMissing = () => withIdleDeadline(signal, timeoutMs, async (request, touch) => {
			const files = await transformerModelAssets.missing(vfs, assets(model, model));
			if (!files.length) return model;
			if (model.cachedBuild && !(await transformerModelAssets.missing(vfs, assets(model, model.cachedBuild))).length) {
				return model.cachedBuild;
			}
			if (!report) throw new Error("Model files are missing. Download the model before starting inference.");
			const estimate = await navigator.storage?.estimate?.().catch(() => undefined);
			if (estimate?.quota && files.reduce((bytes, file) => bytes + file.size, 0) > estimate.quota - (estimate.usage ?? 0)) {
				throw new Error("There is not enough browser storage for this model. Free up space in Workspace.");
			}
			await transformerModelAssets.download(vfs, files, (name, loaded, total) => {
				touch();
				report(name, loaded, total);
			}, request);
			return model;
		});
		if (navigator.locks) {
			let acquired = false;
			try {
				// Start the download deadline once this tab owns the download.
				return await navigator.locks.request("webstation.chat-model.download", { signal }, async () => {
					acquired = true;
					return downloadMissing();
				});
			} catch (error) {
				// Some file origins cannot use Web Locks. The pinned assets are safe to write more than once.
				if (acquired || error.name !== "SecurityError") throw error;
			}
		}
		return downloadMissing();
	}

	function lfmToolFormat() {
		const open = "<|tool_call_start|>";
		const close = "<|tool_call_end|>";
		const identifier = /^[A-Za-z_][\w-]{0,127}$/;

		// LFM emits Python-style calls. Parse only calls with literal data arguments.
		function parse(source) {
			let json;
			try { json = JSON.parse(source); }
			catch { return parseCalls(source.trim()); }
			return Array.isArray(json) ? json : [json];
		}

		function parseCalls(source) {
			const tokens = [];
			const pattern = /\s*("(?:[^"\\]|\\[\s\S])*"|'(?:[^'\\]|\\[\s\S])*'|[A-Za-z_][\w-]*|[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?|\*\*|[\[\]{}(),:=])/y;
			const invalid = () => { throw new SyntaxError("Invalid LFM tool call."); };
			while (pattern.lastIndex < source.length) {
				const match = pattern.exec(source);
				if (!match) invalid();
				tokens.push(match[1]);
			}
			let index = 0;

			function accept(token) {
				if (tokens[index] !== token) return false;
				index++;
				return true;
			}
			function expect(token) {
				if (!accept(token)) invalid();
			}
			function name() {
				const token = tokens[index++];
				if (!token || !identifier.test(token)) invalid();
				return token;
			}
			function string(token) {
				if (!token || !/^['"]/.test(token)) invalid();
				const escapes = { n: "\n", r: "\r", t: "\t", b: "\b", f: "\f", a: "\x07", v: "\v" };
				return token.slice(1, -1).replace(/\\(u[\da-fA-F]{4}|U[\da-fA-F]{8}|x[\da-fA-F]{2}|[\s\S])/g, (match, code) => {
					if (code.length > 1) return String.fromCodePoint(Number.parseInt(code.slice(1), 16));
					if ("\\\"'/".includes(code)) return code;
					return escapes[code] ?? match;
				});
			}
			function list(end, readItem) {
				const result = [];
				while (tokens[index] !== end) {
					result.push(readItem());
					if (!accept(",")) break;
				}
				expect(end);
				return result;
			}
			function record(end, separator, readKey, depth) {
				const entries = list(end, () => {
					const key = readKey();
					expect(separator);
					return [key, value(depth)];
				});
				const result = Object.fromEntries(entries);
				if (Object.keys(result).length !== entries.length) invalid();
				return result;
			}
			function value(depth) {
				if (depth > 64) invalid();
				if (accept("[")) return list("]", () => value(depth + 1));
				if (accept("{")) return record("}", ":", () => string(tokens[index++]), depth + 1);
				const token = tokens[index++];
				if (!token) invalid();
				if (/^['"]/.test(token)) return string(token);
				if (token === "None" || token === "null") return null;
				if (token === "True" || token === "true") return true;
				if (token === "False" || token === "false") return false;
				const number = Number(token);
				if (!/^[+-]?[\d.]/.test(token) || !Number.isFinite(number)) invalid();
				return number;
			}

			expect("[");
			const calls = list("]", () => {
				const tool = name();
				expect("(");
				if (accept("**")) {
					expect("{");
					const args = record("}", ":", () => string(tokens[index++]), 0);
					expect(")");
					return { name: tool, arguments: args };
				}
				return { name: tool, arguments: record(")", "=", name, 0) };
			});
			if (index !== tokens.length) invalid();
			return calls;
		}

		function prepareMessages(messages) {
			const jsonLiteral = value => JSON.stringify(value).replaceAll("<", "\\u003c");
			function literal(value) {
				if (value == null) return "None";
				if (typeof value === "boolean") return value ? "True" : "False";
				return jsonLiteral(value);
			}
			return messages.map(message => {
				if (message.role !== "assistant" || !Array.isArray(message.tool_calls) || !message.tool_calls.length) return message;
				// The ONNX chat template renders message content and does not interpolate tool_calls.
				const calls = [];
				for (const call of message.tool_calls) {
					const fn = call?.function;
					if (typeof fn?.name !== "string" || !identifier.test(fn.name)) continue;
					let args;
					try { args = typeof fn.arguments === "string" ? JSON.parse(fn.arguments) : fn.arguments ?? {}; }
					catch { continue; }
					if (!args || typeof args !== "object" || Array.isArray(args)) continue;
					const entries = Object.entries(args);
					const parameters = entries.every(([key]) => identifier.test(key))
						? entries.map(([key, value]) => key + "=" + literal(value)).join(", ")
						: "**" + jsonLiteral(args);
					calls.push(fn.name + "(" + parameters + ")");
				}
				return calls.length ? { ...message, content: message.content + open + "[" + calls.join(", ") + "]" + close } : message;
			});
		}
		return { open, close, parse, prepareMessages, prepareTools: tools => tools.map(tool => tool.function ?? tool),
			endMarkers: ["<|startoftext|>", "<|pad|>"] };
	}

	function xmlToolFormat() {
		const invalid = () => new SyntaxError("Invalid tool call markup.");

		function parseArgument(value, schema) {
			const types = [schema?.type, ...(schema?.anyOf ?? schema?.oneOf ?? []).map(option => option.type)].flat().filter(Boolean);
			if (!types.length || (types.length === 1 && types[0] === "string")) return value;
			try {
				const parsed = JSON.parse(value);
				const type = parsed === null ? "null" : Array.isArray(parsed) ? "array" : typeof parsed;
				if (type === "number" && !Number.isFinite(parsed)) throw invalid();
				if (types.includes(type) || (types.includes("integer") && Number.isInteger(parsed))) return parsed;
			} catch { /* A union can also allow the original string. */ }
			if (types.includes("string")) return value;
			throw invalid();
		}

		function parse(source, tools) {
			const match = /^<function=([\w-]{1,128})>([\s\S]*)<\/function>$/.exec(source.trim());
			if (!match) throw invalid();
			const [, name, body] = match;
			// Multiline calls close on their own line. An inline closing tag can be part of the argument text.
			if (/^\r?\n/.test(body) && !/\r?\n[\t ]*$/.test(body)) throw invalid();
			const definition = tools.find(tool => (tool.function ?? tool).name === name);
			const properties = (definition?.function ?? definition)?.parameters?.properties ?? {};
			const args = Object.create(null);
			const start = /\s*<parameter=([^<>\r\n]{1,128})>/y;
			const end = /<\/parameter>(?=\s*(?:<parameter=|$))/g;
			while (body.slice(start.lastIndex).trim()) {
				const parameter = start.exec(body);
				if (!parameter || Object.hasOwn(args, parameter[1])) throw invalid();
				end.lastIndex = start.lastIndex;
				const closing = end.exec(body);
				if (!closing) throw invalid();
				// Keep whitespace in code and plain text, removing only the delimiter's framing line breaks.
				const value = body.slice(start.lastIndex, closing.index).replace(/^\r?\n|\r?\n$/g, "");
				const key = parameter[1];
				args[key] = parseArgument(value, Object.hasOwn(properties, key) ? properties[key] : undefined);
				start.lastIndex = end.lastIndex;
			}
			return [{ name, arguments: args }];
		}

		function prepareMessages(messages) {
			return messages.map(message => {
				if (message.role !== "assistant" || !Array.isArray(message.tool_calls)) return message;
				const tool_calls = message.tool_calls.map(call => {
					const fn = call.function;
					if (typeof fn?.arguments !== "string") return call;
					let args;
					try { args = JSON.parse(fn.arguments); }
					catch { /* Skip malformed parameters in saved chat history. */ }
					return { ...call, function: { ...fn, arguments: args && typeof args === "object" && !Array.isArray(args) ? args : {} } };
				});
				return { ...message, tool_calls };
			});
		}
		return { open: "<tool_call>", close: "</tool_call>", parse, prepareMessages, prefillsThinking: true,
			endMarkers: ["<|startoftext|>", "<|pad|>"] };
	}

	// Tool calls and reasoning are interleaved with visible text in the model's token stream.
	function createReply(publish, allowTools, stopTokens, toolFormat, tools = [], thinking = false, publishReasoning) {
		const endMarkers = ["<|im_end|>", "<|endoftext|>", "<|im_start|>", ...(toolFormat?.endMarkers ?? []), ...stopTokens];
		const openTool = toolFormat?.open ?? "<tool_call>";
		const closeTool = toolFormat?.close ?? "</tool_call>";
		const parseCalls = toolFormat?.parse ? text => toolFormat.parse(text, tools) : text => [JSON.parse(text)];
		const openThinking = toolFormat?.openThinking ?? "<think>";
		const closeThinking = toolFormat?.closeThinking ?? "</think>";
		const textMarkers = [...endMarkers, openThinking, closeThinking, ...(allowTools ? [openTool] : [])];
		const thinkingMarkers = [closeThinking, ...endMarkers];
		let buffer = "";
		let content = "";
		let leading = "";
		let reasoningText = "";
		let mode = toolFormat?.prefillsThinking && thinking ? "thinking" : "text";
		let stopped = false;
		const calls = [];

		function emit(text) {
			if (!content) {
				leading += text;
				if (!leading.trim()) return;
				text = leading;
				leading = "";
			}
			if (!text) return;
			content += text;
			publish(text);
		}

		function emitSegment(text) {
			if (mode === "text") emit(text);
			else if (mode === "thinking" && text) {
				reasoningText += text;
				publishReasoning?.(text);
			}
		}

		function push(text) {
			if (stopped || !text) return;
			buffer += text;
			while (buffer) {
				if (mode === "tool") {
					let parsed;
					let end = buffer.indexOf(closeTool);
					while (end !== -1) {
						try { parsed = parseCalls(buffer.slice(0, end)); break; }
						catch { end = buffer.indexOf(closeTool, end + closeTool.length); }
					}
					if (end === -1) return;
					if (calls.length + parsed.length > 256) throw new Error("The browser model returned too many tool calls.");
					for (const call of parsed) {
						const { name, arguments: args } = call?.function ?? call ?? {};
						if (typeof name !== "string" || !/^[\w-]{1,128}$/.test(name) ||
							!args || typeof args !== "object" || Array.isArray(args)) {
							throw new Error("The browser model returned an invalid tool call.");
						}
						calls.push({ id: "call_" + crypto.randomUUID().replaceAll("-", ""), type: "function",
							function: { name, arguments: JSON.stringify(args) } });
					}
					buffer = buffer.slice(end + closeTool.length);
					mode = "text";
					continue;
				}

				const markers = mode === "thinking" ? thinkingMarkers : textMarkers;
				let next = buffer.length;
				let marker;
				for (const tag of markers) {
					const index = buffer.indexOf(tag);
					if (index !== -1 && index < next) { next = index; marker = tag; }
				}
				if (!marker) {
					// Keep any unfinished delimiter for the next streamed chunk.
					let end = buffer.length;
					for (const tag of markers) {
						for (let size = Math.min(buffer.length, tag.length - 1); size > buffer.length - end; size--) {
							if (buffer.endsWith(tag.slice(0, size))) { end = buffer.length - size; break; }
						}
					}
					emitSegment(buffer.slice(0, end));
					buffer = buffer.slice(end);
					return;
				}

				emitSegment(buffer.slice(0, next));
				buffer = buffer.slice(next + marker.length);
				if (marker === openTool) { mode = "tool"; leading = ""; }
				else if (marker === openThinking) { mode = "thinking"; leading = ""; }
				else if (marker === closeThinking) mode = "text";
				else { buffer = ""; stopped = true; }
			}
		}

		function finish() {
			if (mode === "tool") throw new Error("The browser model returned an incomplete or invalid tool call.");
			emitSegment(buffer);
			const message = { role: "assistant", content };
			if (reasoningText.trim()) message.reasoningText = reasoningText;
			if (calls.length) message.tool_calls = calls;
			return message;
		}
		return { push, finish, get stopped() { return stopped; } };
	}

	// Run in a Blob worker so the same bundle also starts from file://.
	function runWorker(createReply, lfmToolFormat, xmlToolFormat, compileScoreFormat) {
		let cachedFormat, startForm;
		let tokenizer, model, processor, RawImage, TextStreamer, InterruptableStoppingCriteria, toolFormat;
		let chunkSize = 256, generateWebGL;
		let canCacheConversation = false, promptCache, replyCache;
		let supportsTools = true, modelStopTokens = [];
		// Generation updates a DynamicCache in place and disposes superseded tensors.
		// The checkpoint owns its tensors. The decoder borrows them for its first
		// forward pass, then owns the new tensors produced by subsequent passes.
		let BorrowedTensor;
		function checkpoint(cache, ids, length, images) {
			if (!cache || length < 1 || Object.values(cache).some(tensor => tensor instanceof BorrowedTensor)) return;
			try {
				if (cache.get_seq_length() === length) return { cache, ids: ids.slice(0, length), images };
			} catch { /* A decoder must report the sequence length to accept an external cache. */ }
		}
		function keepPrompt(cache, ids, length, images) {
			const saved = checkpoint(cache, ids, length, images);
			if (!saved) throw new Error("The decoder did not return a complete prompt cache.");
			const borrowed = new cache.constructor(Object.fromEntries(Object.entries(cache).map(([name, tensor]) =>
				[name, new BorrowedTensor(tensor.ort_tensor)])));
			promptCache = saved;
			return borrowed;
		}
		function matches(saved, ids, images) {
			return saved && saved.images.length === images.length && saved.images.every((url, i) => url === images[i])
				&& saved.ids.length < ids.length && saved.ids.every((id, i) => id === ids[i]);
		}
		async function clearCheckpoints(keep) {
			for (const saved of [promptCache, replyCache]) {
				if (saved && saved !== keep) await saved.cache.dispose();
			}
			promptCache = replyCache = undefined;
		}
		// Compare actual token IDs at the boundary, including tokenizer merges.
		// Vision processors expand image placeholders earlier in the prompt.
		function promptBoundary(conversation, options, ids, images) {
			const formatter = processor ?? tokenizer;
			const tokenize = add_generation_prompt => tokenizer(formatter.apply_chat_template(conversation,
				{ ...options, add_generation_prompt, tokenize: false }), { add_special_tokens: false }).input_ids.data;
			const history = tokenize(false);
			const raw = images.length ? tokenize(true) : ids;
			let end = 0;
			while (end < history.length && end < raw.length - 1 && history[end] === raw[end]) end++;
			const tail = raw.subarray(end);
			const boundary = ids.length - tail.length;
			return boundary > 0 && tail.every((id, i) => id === ids[boundary + i]) ? boundary : 0;
		}
		self.onmessage = ({ data }) => respond(data);
		async function respond(data) {
			const { setup, messages, tools, thinking, temperature, stopTokens, maxTokens, stream, contextLimit } = data;
			let cache, retryWithoutCache = false, publishedText = false;
			try {
				if (setup) {
					const { modules, wasm, files, id, root, device, dtype, vision, bufferBytes, prefillChunkSize = 768 } = setup;
					supportsTools = setup.supportsTools !== false;
					modelStopTokens = setup.stopTokens ?? [];
					if (setup.toolFormat === "lfm2") toolFormat = lfmToolFormat();
					if (setup.toolFormat === "xml") toolFormat = xmlToolFormat();
					if (setup.toolFormat === "gemma") toolFormat = {
						prepareMessages: xmlToolFormat().prepareMessages,
						openThinking: "<|channel>thought\n", closeThinking: "<channel|>"
					};
					const moduleURL = URL.createObjectURL(modules.transformers);
					const factoryURL = URL.createObjectURL(modules.factory);
					try {
						const transformers = await import(moduleURL);
						const { env, AutoTokenizer, AutoProcessor, Gemma4Processor, Gemma4ForCausalLM,
							AutoModelForCausalLM, AutoModelForImageTextToText } = transformers;
						({ RawImage, TextStreamer, InterruptableStoppingCriteria } = transformers);
						const path = root + id + "/";
						Object.assign(env, { localModelPath: root, allowLocalModels: true, allowRemoteModels: false,
							useBrowserCache: false, useWasmCache: false,
							fetch: async resource => {
								const url = String(resource);
								const file = url.startsWith(path) && files[url.slice(path.length)];
								return file instanceof Blob
									? new Response(file, { headers: { "Content-Length": String(file.size) } })
									: new Response(null, { status: 404 });
							}
						});
						if (wasm) Object.assign(env.backends.onnx.wasm, {
							numThreads: setup.wasmThreads, proxy: false, wasmPaths: { mjs: factoryURL }, wasmBinary: await wasm.arrayBuffer()
						});
						if (vision) {
							// AutoProcessor can pick Gemma QAT Mobile's standalone audio preprocessor.
							const processorClass = setup.toolFormat === "gemma" ? Gemma4Processor : AutoProcessor;
							processor = await processorClass.from_pretrained(id, { local_files_only: true });
							tokenizer = processor.tokenizer;
						} else tokenizer = await AutoTokenizer.from_pretrained(id, { local_files_only: true });
						const textModelClass = setup.toolFormat === "gemma" ? Gemma4ForCausalLM : AutoModelForCausalLM;
						const modelClass = vision ? AutoModelForImageTextToText : textModelClass;
						if (device === "webgl2") generateWebGL = await createWebGLTextModel(files, setup.contextLimit);
						else model = await modelClass.from_pretrained(id, {
							device, dtype, local_files_only: true,
							// WebGPU sessions routinely assign some operations to the CPU. Log errors and fatal messages.
							...(device === "webgpu" ? { session_options: { logSeverityLevel: 3 } } : {})
						});
						if (model?.config.model_type === "qwen3_5") {
							// Keep the full image grid for rotary positions. A cached text
							// suffix has no pixels to send to the vision encoder.
							const prepare = model.prepare_inputs_for_generation.bind(model);
							model.prepare_inputs_for_generation = (...args) => {
								const prepared = prepare(...args);
								if (prepared.pixel_values == null) delete prepared.pixel_values;
								return prepared;
							};
						}
						if (device === "webgpu" || device === "wasm") {
							canCacheConversation = !model.config.is_encoder_decoder;
							BorrowedTensor = class extends transformers.Tensor {
								dispose() { /* The saved checkpoint owns the underlying ONNX tensor. */ }
							};
						}
						if (device === "webgpu") {
							const { vocab_size: vocabularySize } = model.config.text_config ?? model.config;
							const tokensPerBuffer = Math.floor(bufferBytes / (vocabularySize * Float32Array.BYTES_PER_ELEMENT));
							chunkSize = Math.max(1, Math.min(prefillChunkSize, tokensPerBuffer));
						}
						env.fetch = async () => new Response(null, { status: 404 });
					} finally {
						URL.revokeObjectURL(moduleURL);
						URL.revokeObjectURL(factoryURL);
					}
					self.postMessage({ result: true });
					return;
				}

				let form;
				if (data.responseFormat && data.responseFormat.type !== "text") {
					const key = JSON.stringify(data.responseFormat);
					if (key !== cachedFormat) {
						startForm = compileScoreFormat(data.responseFormat, tokenizer);
						cachedFormat = key;
					}
					form = startForm();
				}

				// Keep prior tool results readable even when this model cannot start new tool calls.
				let inputMessages = messages;
				if (toolFormat) inputMessages = toolFormat.prepareMessages(messages);
				else if (!supportsTools) inputMessages = messages.map(({ tool_calls, ...message }) => message);
				const definitions = supportsTools ? toolFormat?.prepareTools?.(tools) ?? tools : null;
				const templateOptions = {
					tools: definitions, add_generation_prompt: true, enable_thinking: thinking
				};
				let inputs, conversation = inputMessages;
				const imageURLs = [];
				if (processor) {
					conversation = inputMessages.map(message => {
						if (!Array.isArray(message.content)) return message;
						return { ...message, content: message.content.map(part => {
							if (part.type !== "image_url") return part;
							imageURLs.push(part.image_url.url);
							return { type: "image" };
						}) };
					});
					const images = await Promise.all(imageURLs.map(url => {
						const separator = url.indexOf(",");
						const bytes = Uint8Array.from(atob(url.slice(separator + 1)), char => char.charCodeAt(0));
						return RawImage.fromBlob(new Blob([bytes], { type: url.slice(5, url.indexOf(";")) }));
					}));
					const prompt = processor.apply_chat_template(conversation, templateOptions);
					const imageInputs = images.length ? images : null;
					const processorOptions = { add_special_tokens: false };
					switch (model.config.model_type) {
						case "qwen3_5": inputs = await processor(prompt, imageInputs, processorOptions); break;
						case "gemma4": inputs = await processor(prompt, imageInputs, null, processorOptions); break;
						default: inputs = await processor(imageInputs, prompt, processorOptions);
					}
				} else inputs = tokenizer.apply_chat_template(inputMessages, templateOptions);
				const promptTokens = inputs.input_ids.dims.at(-1);
				const limit = Math.min(maxTokens, contextLimit - promptTokens);
				if (limit < 1) {
					throw Object.assign(
						new Error(`This request needs ${promptTokens} input tokens. The browser model has a ${contextLimit}-token budget. Use a shorter prompt or a new chat.`),
						{ code: "context-limit" }
					);
				}
				const remember = canCacheConversation && data.cacheConversation !== false;
				let cachedTokens = 0;
				const ids = inputs.input_ids.data;
				if (remember) {
					retryWithoutCache = true;
					const saved = [replyCache, promptCache].find(entry => matches(entry, ids, imageURLs));
					await clearCheckpoints(saved);
					if (saved) {
						cache = saved.cache;
						cachedTokens = saved.ids.length;
						self.postMessage({ status: `Reusing ${cachedTokens} conversation tokens locally…` });
					}
				} else {
					// Leave room for an independent request such as the background title.
					const available = contextLimit - promptTokens - limit;
					if (replyCache && replyCache.ids.length + (promptCache?.ids.length ?? 0) > available) {
						await replyCache.cache.dispose();
						replyCache = undefined;
					}
					if (promptCache && promptCache.ids.length > available) await clearCheckpoints();
				}
				let boundary = 0;
				if (cachedTokens && promptTokens - cachedTokens <= Math.min(chunkSize, cachedTokens)) {
					// For a short follow-up the existing checkpoint covers most of the
					// history. Read the entire suffix in one pass and keep that checkpoint.
					cache = keepPrompt(cache, ids, cachedTokens, imageURLs);
				} else if (remember) {
					boundary = promptBoundary(conversation, templateOptions, ids, imageURLs);
					if (imageURLs.length) {
						const imageToken = model.config.image_token_id ?? model.config.image_token_index;
						// A checkpoint for these images must include every expanded image token.
						const lastImage = imageToken == null ? -1 : ids.lastIndexOf(BigInt(imageToken));
						if (lastImage < 0 || lastImage >= boundary) boundary = 0;
					}
				}
				// Images must be encoded together. Once the cached prefix includes them,
				// keep only the grid metadata needed to position the remaining text.
				function dropCachedPixels() {
					delete inputs.pixel_values;
					delete inputs.image_position_ids;
				}
				if (cachedTokens) dropCachedPixels();
				const step = processor ? promptTokens : chunkSize;
				let end = cachedTokens;
				if (!generateWebGL && (promptTokens - end > step || boundary > end)) {
					self.postMessage({ status: "Reading the prompt locally…" });
					while (end < promptTokens) {
						end = Math.min(end + step, boundary > end ? boundary : promptTokens);
						if (end === promptTokens) break;
						const prefix = await model.generate({
							...inputs,
							input_ids: inputs.input_ids.slice(null, [0, end]),
							attention_mask: inputs.attention_mask.slice(null, [0, end]),
							...(cache ? { past_key_values: cache } : {}),
							max_new_tokens: 1, do_sample: false, return_dict_in_generate: true
						});
						// The cache contains the input tokens only. The sampled token is discarded.
						cache = prefix.past_key_values;
						if (end === boundary) {
							cache = keepPrompt(cache, ids, end, imageURLs);
							dropCachedPixels();
						}
						self.postMessage({ status: `Reading the prompt locally… ${Math.floor(end / promptTokens * 100)}%` });
					}
				}
				if (!generateWebGL) self.postMessage({ status: "Generating locally…" });
				let lastActivity = performance.now();
				let completionTokens = 0;
				const stopping = new InterruptableStoppingCriteria();
				function publish(chunk) {
					if (!stream) return;
					publishedText = true;
					self.postMessage(chunk);
				}
				const reply = createReply(text => publish({ text }), supportsTools && tools.length > 0,
					[...modelStopTokens, ...stopTokens], toolFormat, tools, thinking, reasoning => publish({ reasoning }));
				const streamer = new TextStreamer(tokenizer, {
					skip_prompt: true, skip_special_tokens: false, clean_up_tokenization_spaces: false,
					callback_function(text) {
						reply.push(text);
						if (reply.stopped) stopping.interrupt();
					},
					token_callback_function(tokens) {
						completionTokens += tokens.length;
						if (form) {
							for (const token of tokens) form.advance(token);
							if (form.complete) stopping.interrupt();
						}
						const now = performance.now();
						if (now - lastActivity >= 500) {
							self.postMessage({ active: true });
							lastActivity = now;
						}
					}
				});
				let sequences;
				if (generateWebGL) await generateWebGL(inputs.input_ids, limit, temperature, streamer, () => reply.stopped || form?.complete, form?.mask);
				else {
					retryWithoutCache = remember;
					const result = await model.generate({ ...inputs, ...(cache ? { past_key_values: cache } : {}),
						max_new_tokens: limit, streamer, stopping_criteria: stopping,
						...(form && { logits_processor: [(_ids, scores) => { form.mask(scores.data); return scores; }] }),
						do_sample: temperature > 0, ...(temperature > 0 ? { temperature } : {}),
						...(remember ? { return_dict_in_generate: true } : {}) });
					retryWithoutCache = false;
					if (remember) {
						cache = result.past_key_values;
						sequences = result.sequences;
					}
				}
				const message = reply.finish();
				const finishReason = message.tool_calls?.length ? "tool_calls" :
					!form?.complete && !reply.stopped && completionTokens >= limit ? "length" : "stop";
				if (!message.content && !message.tool_calls?.length && finishReason === "length") {
					throw Object.assign(new Error("The browser model reached its output limit before answering. " +
						(thinking ? "Try turning off Allow thinking." : "Try a shorter prompt or start a new chat.")), { code: "EOUTPUTLIMIT" });
				}
				if (sequences && sequences.data.length - 1 + (promptCache?.ids.length ?? 0) <= contextLimit) {
					// The last sampled token has not been fed into the decoder.
					replyCache = checkpoint(cache, sequences.data, sequences.data.length - 1, imageURLs);
					if (replyCache) cache = undefined;
				}
				await cache?.dispose();
				cache = undefined;
				self.postMessage({ result: { message, finishReason, promptTokens, completionTokens, cachedPromptTokens: cachedTokens } });
			} catch (error) {
				await cache?.dispose().catch(() => {});
				if (retryWithoutCache && !publishedText) {
					// Retry a rejected checkpoint on the same backend with a fresh prefill.
					await clearCheckpoints();
					return respond({ ...data, cacheConversation: false });
				}
				self.postMessage({ error: error?.message || String(error), code: error?.code });
			}
		}
	}

	function release() {
		if (!engine) return;
		engine.worker.terminate();
		URL.revokeObjectURL(engine.url);
		engine = undefined;
	}

	function close() {
		const reason = new DOMException("Browser inference interrupted.", "AbortError");
		preparation?.controller.abort(reason);
		preparation = undefined;
		operation?.abort(reason);
		release();
		activePairKey = undefined;
		retryPending = false;
	}

	function usePair(pair) {
		if (activePairKey === pair.key) return;
		close();
		activePairKey = pair.key;
		if (pair.fallback) getModelChannel();
	}

	// A fallback belongs to a page's worker. A settings change or successful primary test can ask
	// another page to retry at its next preparation without interrupting an active inference request.
	function queuePrimaryRetry(key) {
		if (key === activePairKey && (engine?.fallbackReason || (preparation?.model && preparation.model.device !== "webgpu"))) retryPending = true;
	}

	function onModelStatusChange(listener) {
		window.addEventListener("susi-primary-model-retry", listener);
		return () => window.removeEventListener("susi-primary-model-retry", listener);
	}

	function getModelChannel() {
		if (temporary) return null;
		if (modelChannel === undefined) {
			try {
				modelChannel = new BroadcastChannel("webstation.chat-model.v1");
				modelChannel.onmessage = ({ data }) => {
					if (typeof data?.retryPrimary !== "string") return;
					queuePrimaryRetry(data.retryPrimary);
					window.dispatchEvent(new Event("susi-primary-model-retry"));
				};
			} catch { modelChannel = null; }
		}
		return modelChannel;
	}

	function requestPrimaryRetry(primaryId, fallbackId, { share = false, webgl2Model } = {}) {
		const { key } = modelPair(primaryId, fallbackId, webgl2Model);
		queuePrimaryRetry(key);
		if (share) {
			try { getModelChannel()?.postMessage({ retryPrimary: key }); }
			catch { /* Each new page starts with the primary model even without cross-tab messaging. */ }
		}
	}

	// Each caller can leave a shared preparation independently.
	async function untilAborted(promise, signal) {
		if (!signal) return promise;
		let abort;
		try {
			return await new Promise((resolve, reject) => {
				abort = () => reject(signal.reason);
				promise.then(resolve, reject);
				if (signal.aborted) abort();
				else signal.addEventListener("abort", abort, { once: true });
			});
		} finally { signal.removeEventListener("abort", abort); }
	}

	async function withIdleDeadline(signal, timeoutMs = 120000, run) {
		if (!Number.isFinite(timeoutMs) || timeoutMs < 1 || timeoutMs > 600000) throw new Error("Invalid request timeout.");
		signal?.throwIfAborted();
		const controller = new AbortController();
		const request = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
		let timer;
		const touch = () => {
			clearTimeout(timer);
			timer = setTimeout(() => controller.abort(new DOMException("The browser model stopped responding.", "TimeoutError")), timeoutMs);
		};
		try {
			touch();
			const result = await run(request, touch);
			request.throwIfAborted();
			return result;
		} finally { clearTimeout(timer); }
	}

	async function exchange(worker, payload, { signal, onStatus, onToken, onReasoning, onActivity }) {
		let abort;
		try {
			return await new Promise((resolve, reject) => {
				abort = () => reject(signal.reason);
				signal.throwIfAborted();
				signal.addEventListener("abort", abort, { once: true });
				worker.onerror = event => {
					event.preventDefault();
					reject(new Error(event.message || "The browser model worker could not start."));
				};
				worker.onmessageerror = () => reject(new Error("The browser model response could not be read."));
				worker.onmessage = ({ data }) => {
					if (signal.aborted) return;
					try {
						onActivity?.();
						if (data.error) reject(Object.assign(new Error(data.error), { code: data.code }));
						else if (data.result) resolve(data.result);
						else if (data.status) onStatus?.(data.status);
						else if (data.text) onToken?.(data.text);
						else if (data.reasoning) onReasoning?.(data.reasoning);
					} catch (error) { reject(error); }
				};
				worker.postMessage(payload);
			});
		} finally {
			worker.onmessage = worker.onmessageerror = worker.onerror = null;
			signal.removeEventListener("abort", abort);
		}
	}

	async function loadEngine(vfs, model, build, bufferBytes, signal, touch) {
		release();
		const manifest = assets(model, build);
		const [modules, blobs] = await untilAborted(Promise.all([
			transformerModelAssets.loadModules(), transformerModelAssets.read(vfs, manifest)
		]), signal);
		signal.throwIfAborted();
		if (blobs.some(blob => !blob)) throw new Error("Model files are missing. Download the model again in Chat Models.");
		const files = blobs;
		const webgl = model.device === "webgl2";
		const wasm = webgl ? null : files.shift();
		const cpuOnly = build.cpuRuntime;
		const factory = cpuOnly ? new Blob([files.shift()], { type: "text/javascript" }) : modules.factory;
		const setup = { modules: { ...modules, factory }, wasm, contextLimit, id: model.modelId ?? model.id, root,
			device: model.device, bufferBytes, dtype: build.dtype, vision: model.vision,
			toolFormat: model.toolFormat, prefillChunkSize: model.prefillChunkSize, supportsTools: model.supportsTools,
			stopTokens: model.stopTokens,
			files: Object.fromEntries(manifest.slice(manifest.length - files.length).map(({ name }, index) => [name, files[index]])) };
		const source = new Blob([webgl ? modelWebGLContext.toString() + "\n" + createWebGLTextModel.toString() + "\n" : "", `(${runWorker})(${createReply}, ${lfmToolFormat}, ${xmlToolFormat}, ${compileScoreFormat});`],
			{ type: "text/javascript" });
		// Retry the same cached build in a fresh worker if the full CPU pool cannot start.
		for (const wasmThreads of transformerModelAssets.wasmThreadCounts(model.device)) {
			const url = URL.createObjectURL(source);
			let session;
			try {
				session = engine = { model, url, worker: new Worker(url) };
				await exchange(session.worker, { setup: { ...setup, wasmThreads } }, { signal, onActivity: touch });
				signal.throwIfAborted();
				session.ready = true;
				return session;
			} catch (error) {
				if (!session) URL.revokeObjectURL(url);
				else if (engine === session) release();
				signal.throwIfAborted();
				if (wasmThreads === 1) throw error;
			}
		}
	}

	async function preparePair(pair, { onProgress, signal, timeoutMs, failedSession, failureMessage, allowRetry = true, requiresVision = false } = {}) {
		signal?.throwIfAborted();
		const { primary, fallback } = pair;
		if (requiresVision) {
			if (preparation?.model && !preparation.model.vision) {
				preparation.controller.abort(new DOMException("Preparing the vision model.", "AbortError"));
				preparation = undefined;
			}
			if (preparation) preparation.requiresVision = true;
			if (engine && !engine.model.vision) release();
		}
		if (allowRetry && retryPending && fallback && !failedSession) {
			retryPending = false;
			if (preparation?.model && preparation.model !== primary) {
				preparation.controller.abort(new DOMException("Retrying the primary browser model.", "AbortError"));
				preparation = undefined;
			}
			if (engine && engine.model !== primary) release();
		}
		let task = preparation;
		if (!task) {
			if (engine?.ready && !failedSession) {
				const session = engine;
				onProgress?.(readyState(session));
				return session;
			}
			task = preparation = { controller: new AbortController(), listeners: new Set(), requiresVision };
			const preparing = task;
			const publish = state => {
				preparing.state = state;
				for (const listener of preparing.listeners) listener(state);
			};
			const install = async (model, failure) => {
				preparing.model = model;
				const signal = preparing.controller.signal;
				const label = modelLabel(model);
				publish({ label, message: failure
					? `${failure} Switching to ${label}…` : `Checking ${label}…` });
				const { vfs, bufferBytes } = await withIdleDeadline(signal, timeoutMs, async request => {
					const vfs = await untilAborted(Promise.resolve(globalThis.vfsReady), request);
					if (!vfs) throw new Error("The browser model needs access to the virtual file system.");
					return { vfs, bufferBytes: await checkDevice(model, request) };
				});
				const report = (_name, loaded, total) =>
					publish({ label, message: `Downloading ${label}…`, loaded, total });
				const build = await prepareAssets(vfs, model, report, signal, timeoutMs);
				publish({ label, message: `Loading ${label}…` });
				const session = await withIdleDeadline(signal, timeoutMs, (request, touch) =>
					loadEngine(vfs, model, build, bufferBytes, request, touch));
				if (failure) session.fallbackReason = failure;
				publish(readyState(session));
				return session;
			};
			task.promise = (async () => {
				const failures = failureMessage ? [failureMessage] : [];
				const start = failedSession ? pair.candidates.indexOf(failedSession.model) + 1 : 0;
				for (const candidate of pair.candidates.slice(start)) {
					if (preparing.requiresVision && !candidate.vision) continue;
					try { return await install(candidate, failures.join(" ")); }
					catch (error) {
						preparing.controller.signal.throwIfAborted();
						failures.push(`${modelLabel(candidate)} failed: ${error.message || error}`);
					}
				}
				throw new Error(failures.join(" "));
			})().finally(() => {
				if (preparation === preparing) preparation = undefined;
			});
		}
		const listener = state => onProgress?.(state);
		task.listeners.add(listener);
		try {
			if (task.state) onProgress?.(task.state);
			return await untilAborted(task.promise, signal);
		} finally {
			task.listeners.delete(listener);
			if (preparation === task && !task.listeners.size) {
				preparation = undefined;
				task.controller.abort();
			}
		}
	}

	function prepareChatMessages(messages) {
		if (!Array.isArray(messages)) throw new Error("Supply chat messages as an array.");
		const escapeMarkers = text => (text ?? "").replace(
			/<\|[\w-]+\|>|<\/?(?:tool_response|tool_call|think)>/g, marker => "＜" + marker.slice(1));
		let requiresVision = false;
		const normalized = messages.map(message => {
			if (!message || !["system", "user", "assistant", "tool"].includes(message.role)) {
				throw new Error("The browser model received an unsupported message role.");
			}
			const { content } = message;
			if (content == null || typeof content === "string") return { ...message, content: escapeMarkers(content) };
			if (message.role !== "user" || !Array.isArray(content)) throw new Error("The browser model received invalid message content.");
			const parts = content.map(part => {
				if (part?.type === "text" && typeof part.text === "string") {
					return { type: "text", text: escapeMarkers(part.text) };
				}
				const url = part?.image_url?.url;
				if (part?.type === "image_url" && typeof url === "string" && url.length <= 2 * 1024 * 1024 &&
					/^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/.test(url)) {
					requiresVision = true;
					return { type: "image_url", image_url: { url } };
				}
				throw new Error("Browser chat accepts text parts and base64 PNG, JPEG, WebP, or GIF image URLs.");
			});
			return { ...message, content: parts.some(part => part.type === "image_url") ? parts :
				parts.map(part => part.text).join("\n") };
		});
		return { normalized, requiresVision };
	}

	async function generate(options) {
		// Concurrent local entries need separate decoders, attention caches and abort controllers.
		if (operation && !temporary) {
			const backend = createBrowserBackend(true);
			concurrentBackends.add(backend);
			try { return await backend.generate(options); }
			finally {
				backend.close();
				concurrentBackends.delete(backend);
			}
		}
		return generateReply(options);
	}

	async function generateReply({ model, webgl2Model, fallbackModel, device, messages, tools, thinking, maxTokens, temperature, stopTokens,
		toolChoice, responseFormat, stream, signal, timeoutMs, onToken, onReasoning, onStatus, onProgress, onRestart, cacheConversation }) {
		const pair = requestSelection(model, fallbackModel, device, webgl2Model);
		if (toolChoice && !["auto", "none"].includes(toolChoice)) {
			throw new Error("Browser chat models support automatic tool selection.");
		}
		const { normalized, requiresVision } = prepareChatMessages(messages);
		if (requiresVision && !pair.primary.vision) {
			throw new Error("Select a vision-capable WebGPU or API model to send images.");
		}
		signal?.throwIfAborted();
		if (operation) throw new Error("A browser model is already generating on this page.");
		usePair(pair);
		const controller = operation = new AbortController();
		const request = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
		const payload = { stream, contextLimit, cacheConversation, responseFormat, thinking: thinking === true,
			messages: normalized,
			tools: toolChoice === "none" || !Array.isArray(tools) ? [] : tools,
			maxTokens: Number.isSafeInteger(maxTokens) && maxTokens > 0 ? Math.min(maxTokens, 4096) : 1024,
			temperature: Number.isFinite(temperature) && temperature >= 0 ? temperature : thinking ? 0.6 : 0,
			stopTokens: Array.isArray(stopTokens) ? stopTokens.filter(token => typeof token === "string" && token) : []
		};
		// Streaming clients that can replace a draft get live tokens during both attempts.
		// Other streaming callers receive the completed text.
		const live = !pair.fallback || Boolean(onRestart);
		const attempt = session => withIdleDeadline(request, timeoutMs, async (attemptSignal, touch) => {
			try {
				return await exchange(session.worker, payload, { signal: attemptSignal, onActivity: touch, onStatus,
					onReasoning: live ? onReasoning : undefined,
					onToken: live && onToken ? text => onToken(text, session.model.id) : undefined });
			} catch (error) {
				if (engine === session && error.code !== "context-limit" && error.code !== "EOUTPUTLIMIT" && error.code !== "EFORM") release();
				throw error;
			}
		});
		try {
			let lastStatus;
			const report = state => {
				onProgress?.(state);
				const message = state.total > 0
					? `${state.message} ${Math.floor(100 * state.loaded / state.total)}% of ${Math.ceil(state.total / 1048576)} MiB`
					: state.ready ? "Generating a reply…" : state.message;
				if (message && message !== lastStatus) onStatus?.(message);
				lastStatus = message;
			};
			const options = { signal: request, timeoutMs, onProgress: report, requiresVision };
			let session = await preparePair(pair, options);
			let reply;
			for (;;) {
				try { reply = await attempt(session); break; }
				catch (error) {
					request.throwIfAborted();
					if (session.model === pair.candidates.at(-1) || requiresVision || error.code === "context-limit" || error.code === "EOUTPUTLIMIT" || error.code === "EFORM") throw error;
					onRestart?.();
					const failureMessage = [session.fallbackReason, `${modelLabel(session.model)} failed: ${error.message || error}`]
						.filter(Boolean).join(" ");
					session = await preparePair(pair, { ...options, failedSession: session, failureMessage });
				}
			}
			if (!live && stream) {
				if (reply.message.reasoningText) onReasoning?.(reply.message.reasoningText);
				if (reply.message.content) onToken?.(reply.message.content, session.model.id);
			}
			// Legacy callers with an explicit device receive their requested ID at the top level.
			return { ...reply, message: { ...reply.message, model: session.model.id },
				model: device !== undefined && fallbackModel === undefined ? model : session.model.id };
		} catch (error) {
			request.throwIfAborted();
			throw error;
		} finally { if (operation === controller) operation = undefined; }
	}

	const preview = window.susi?.localModel;
	if (preview) {
		// The preview is sandboxed. Its host runs the same worker against the host's model cache.
		const closePreview = () => { void preview("close", []).catch(() => {}); };
		window.addEventListener("pagehide", closePreview);
		return { models, modelPaths, defaultConfig, primaryConfigKey, localConfig, modelPair, modelLabel, supportsImages, onModelStatusChange,
			status: (options, { signal, onProgress, prepare = false } = {}) => prepare
				? preview("status", [options], signal, (name, value) => { if (name === "progress") onProgress?.(value); })
				: status(options, { signal, prepare }),
			generate: ({ signal, onToken, onReasoning, onStatus, onProgress, onRestart, ...options }) => {
				let model;
				const handlers = { model: id => { model = id; }, token: text => onToken?.(text, model),
					reasoning: onReasoning, status: onStatus, progress: onProgress, restart: onRestart };
				return preview("generate", [options, Boolean(onRestart)], signal, (name, value) => handlers[name]?.(value));
			},
			close: closePreview,
			requestPrimaryRetry: (primary, fallback, { webgl2Model } = {}) => { void preview("retry", [primary, fallback, webgl2Model]).catch(() => {}); }
		};
	}

	if (temporary) return { generate, close };

	function closeAll() {
		for (const backend of concurrentBackends) backend.close();
		close();
	}
	window.addEventListener("pagehide", () => {
		closeAll();
		modelChannel?.close();
		modelChannel = undefined;
	});
	window.addEventListener("vfs-reset", closeAll);

	function previewRequest(method, args, signal, emit) {
		switch (method) {
			case "status":
				return status(args[0], { signal, prepare: true, onProgress: state => emit("progress", state) });
			case "generate": {
				let lastModel;
				return generate({
					...args[0], signal,
					onToken(text, model) {
						if (model !== lastModel) { lastModel = model; emit("model", model); }
						emit("token", text);
					},
					onReasoning: text => emit("reasoning", text),
					onStatus: text => emit("status", text),
					onProgress: state => emit("progress", state),
					onRestart: args[1] ? () => emit("restart") : undefined
				});
			}
			case "retry":
				return requestPrimaryRetry(args[0], args[1], { webgl2Model: args[2] });
			case "close":
				return close();
			default:
				throw new Error("Unknown browser model operation.");
		}
	}

	return { models, modelPaths, defaultConfig, primaryConfigKey, localConfig, modelPair, modelLabel, supportsImages, onModelStatusChange,
		status, download, generate, close: closeAll, closeIdle: () => { if (!operation) close(); }, requestPrimaryRetry, previewRequest };
})();
