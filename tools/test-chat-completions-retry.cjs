"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");

const source = fs.readFileSync(path.join(__dirname, "../docs/js/llm-client.js"), "utf8");
const configSource = fs.readFileSync(path.join(__dirname, "../docs/js/workspace-config-store.js"), "utf8");
const guidance = "Function tools with reasoning_effort are not supported for gpt-6.2-sol in /v1/chat/completions. To use function tools, use /v1/responses or set reasoning_effort to 'none'.";
const unsupported = "Unsupported value: 'reasoning_effort' does not support 'none' with this model. Supported values are: 'low', 'medium', 'high', and 'xhigh'.";
const options = {
	baseUrl: "https://api.openai.com", model: "gpt-6.2-sol",
	messages: [{ role: "user", content: "What time is it?" }],
	tools: [{ type: "function", function: { name: "clock", parameters: { type: "object", properties: {} } } }]
};
const rejected = (message, status = 400) => Response.json({ error: { message } }, { status });
const success = () => Response.json({ choices: [{ message: { role: "assistant", content: "OK" }, finish_reason: "stop" }] });

function endpoint(...responses) {
	const requests = [];
	const context = vm.createContext({ setTimeout, clearTimeout, AbortController, DOMException, performance, TextDecoder, URL, TypeError,
		async fetch(url, { body }) {
			requests.push({ url, payload: body === undefined ? undefined : JSON.parse(body) });
			assert.ok(responses.length, "unexpected retry");
			const response = responses.shift();
			if (response instanceof Error) throw response;
			return response;
		}
	});
	vm.runInContext(configSource + "\n" + source, context);
	return { client: context.llmClient.create(), llmClient: context.llmClient, requests };
}

function configStorage(config) {
	let source = JSON.stringify(config);
	return {
		getasync: async () => source,
		async update(_path, transform) {
			source = transform(source);
			return source;
		}
	};
}

test("names the unreachable local endpoint and suggests Browser model", async () => {
	const baseUrl = "http://127.0.0.1:8042";
	const error = new TypeError("Failed to fetch");
	const { client, requests } = endpoint(error, error);
	const explainsConnection = /Could not reach the model endpoint at 127\.0\.0\.1:8042.*Browser model/;
	await assert.rejects(client.streamChat({ ...options, baseUrl, model: "smart" }), explainsConnection);
	await assert.rejects(client.listModels({ baseUrl }), explainsConnection);
	assert.deepEqual(requests.map(({ url }) => url), [baseUrl + "/v1/chat/completions", baseUrl + "/v1/models"]);
});

test("retries validation on the same Chat Completions endpoint and preserves messages and tools", async () => {
	for (const error of [rejected(guidance), rejected("Missing required parameter: 'reasoning_effort'."),
		Response.json({ detail: [{ loc: ["body", "reasoning_effort"], type: "missing" }] }, { status: 422 })]) {
		const { client, requests } = endpoint(error, success());
		assert.equal((await client.streamChat(options)).message.content, "OK");
		const [first, second] = requests;
		assert.equal(first.url, options.baseUrl + "/v1/chat/completions");
		assert.equal(second.url, first.url);
		assert.equal(first.payload.reasoning_effort, undefined);
		assert.deepEqual(second.payload, { ...first.payload, reasoning_effort: "none" });
	}
});

test("surfaces the retry error and leaves subsequent conversations at their defaults", async () => {
	const { client, requests } = endpoint(rejected(guidance), rejected("This model rejects none."), success());
	await assert.rejects(client.completeChat(options), /This model rejects none/);
	await client.completeChat(options);
	assert.deepEqual(requests.map(r => r.payload.reasoning_effort), [undefined, "none", undefined]);
});

test("tries the lowest advertised effort after none and keeps the Chat Completions tools", async () => {
	for (const first of ["low", "medium"]) {
		const { client, requests } = endpoint(rejected(guidance), rejected(unsupported.replace("'low'", "'" + first + "'")), success());
		assert.equal((await client.streamChat(options)).message.content, "OK");
		assert.deepEqual(requests.map(r => r.payload.reasoning_effort), [undefined, "none", first]);
		assert.equal(requests[2].url, requests[0].url);
		assert.deepEqual(requests[2].payload, { ...requests[0].payload, reasoning_effort: first });
	}
});

test("a successful fallback saves the effort for the endpoint and model that requested it", async () => {
	const { client, llmClient, requests } = endpoint(rejected(unsupported.replace("'low', 'medium'", "'medium', 'low'")), success(), success());
	const storage = configStorage({ chatProvider: "api", apihost: options.baseUrl, model: "other-model", thinking: false });
	const config = llmClient.createConfigStore(storage);
	const target = { ...await config.read(), model: options.model };
	const off = llmClient.reasoningSetting(target, "none");
	await config.write(off);
	const selected = { ...await config.read(), model: options.model };
	const inference = llmClient.requestOptions(selected);
	await client.streamChat({ ...inference, messages: options.messages });
	assert.equal(inference.apiReasoning.effort, "low");
	const saved = await config.read();
	assert.equal(saved.model, "other-model");
	assert.equal(llmClient.modelReasoning(saved), undefined);
	assert.equal(llmClient.modelReasoning({ ...saved, apihost: "https://another.example", model: options.model }), undefined);
	const reloaded = llmClient.requestOptions({ ...saved, model: options.model });
	await client.streamChat({ ...reloaded, messages: options.messages });
	assert.deepEqual(requests.map(r => r.payload.reasoning_effort), ["none", "low", "low"]);
});

test("a failed fallback leaves the saved setting off", async () => {
	const { client, llmClient } = endpoint(rejected(unsupported), rejected(guidance));
	const target = { chatProvider: "api", apihost: options.baseUrl, model: options.model };
	const store = llmClient.createConfigStore(configStorage({ ...target, ...llmClient.reasoningSetting(target, "none") }));
	await assert.rejects(client.streamChat(llmClient.requestOptions(await store.read())), { message: guidance });
	assert.equal(llmClient.modelReasoning(await store.read()), "none");
});

test("an explicit effort uses each provider's request format", () => {
	const { client, llmClient } = endpoint();
	for (const apihost of ["https://api.openai.com", "https://openrouter.ai/api", "http://localhost:11434"]) {
		const target = { chatProvider: "api", apihost, model: options.model };
		const request = llmClient.requestOptions({ ...target, ...llmClient.reasoningSetting(target, "high") });
		const payload = client.buildChatPayload(request);
		if (apihost === "https://openrouter.ai/api") assert.equal(payload.reasoning.effort, "high");
		else assert.equal(payload.reasoning_effort, "high");
	}
});

test("stops if the advertised effort also fails tool validation", async () => {
	const { client, requests } = endpoint(rejected(guidance), rejected(unsupported), rejected(guidance));
	await assert.rejects(client.completeChat(options), { message: guidance });
	assert.deepEqual(requests.map(r => r.payload.reasoning_effort), [undefined, "none", "low"]);
});

test("does not retry unrelated failures or a request already using none", async () => {
	for (const [response, overrides] of [
		[rejected("Unsupported parameter: reasoning_effort"), {}],
		[rejected("Do not set reasoning_effort to 'none' for this model."), {}],
		[rejected(guidance, 429), {}],
		[rejected(unsupported.replace("reasoning_effort", "tool_choice")), { baseUrl: "http://localhost:11434", thinking: false }],
		[rejected(guidance), { baseUrl: "http://localhost:11434", thinking: false }]
	]) {
		const { client, requests } = endpoint(response);
		await assert.rejects(client.streamChat({ ...options, ...overrides }), /reasoning_effort|tool_choice/);
		assert.equal(requests.length, 1);
	}
});
