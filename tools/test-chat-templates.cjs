"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const { pathToFileURL, fileURLToPath } = require("node:url");
const vm = require("node:vm");

const docs = path.resolve(__dirname, "../docs");

async function build(protocol, options) {
	const source = protocol === "file:" ? pathToFileURL(path.join(docs, "js/template-engine.js"))
		: new URL("https://susi.ai/js/template-engine.js");
	const context = vm.createContext({
		document: { currentScript: { src: source.href } }, options, URL, TextDecoder, TextEncoder, atob, structuredClone,
		newVfsGeneration: () => "a".repeat(32),
		async readInstalledResource(url) {
			let resource;
			const currentScript = { susiSource: value => { resource = value; } };
			vm.runInNewContext(fs.readFileSync(fileURLToPath(url), "utf8"), { document: { currentScript } });
			return resource;
		},
		async fetch(url) { return new Response(fs.readFileSync(path.join(docs, decodeURIComponent(url.pathname)))); }
	});
	for (const file of ["templates/catalog.js", "js/template-engine.js"]) {
		vm.runInContext(fs.readFileSync(path.join(docs, file), "utf8"), context, { filename: file });
	}
	const { entries } = await vm.runInContext("templateEngine.build(options)", context);
	return new Map(entries.map(({ path, value }) => [path, value]));
}

function assertChatPage(files, page, entry) {
	const html = files.get(page);
	const scripts = [...html.matchAll(/<script defer src="([^"]+)"/g)].map(match => match[1]);
	for (const script of ["js/chat-session.js", "js/chat-renderer.js", "js/conversation-store.js",
		"js/vendor/markdown-it-15.0.3.min.js", "js/vendor/highlight-11.9.0.min.js"]) {
		assert.ok(files.has(script), script);
		assert.equal(scripts.filter(value => value === script).length, 1, page + " " + script);
		assert.ok(scripts.includes(entry) && scripts.indexOf(script) < scripts.indexOf(entry), page + " script order");
	}
	assert.match(html, /href="css\/chat-renderer.css"/);
	assert.ok(files.has("js/vendor/mermaid-12.4.0.min.js"));
	assert.ok(files.has("js/vendor/mermaid-LICENSE.txt"));
}

test("Basic and Workbench Chat share one copy of the renderer and session in an export", async () => {
	const options = { name: "Shared Chat", purpose: "chat", libraries: ["chat", "chat-workbench"],
		toolAvailability: { chat: { calculator: true }, builder: { run_python: false } } };
	const [local, hosted] = await Promise.all([build("file:", options), build("https:", options)]);
	assert.equal(local.size, hosted.size);
	for (const [name, value] of local) {
		assert.ok(typeof value === "string" ? value === hosted.get(name) : Buffer.from(value).equals(Buffer.from(hosted.get(name))), name);
	}
	assertChatPage(local, "index.html", "js/chat.js");
	assertChatPage(local, "agent-chat.html", "js/chat-timeline.js");
	assert.doesNotMatch(local.get("index.html"), /src="js\/chat-timeline.js"/);
	assert.doesNotMatch(local.get("js/chat-timeline.js"), /class ChatSession|const ChatRenderer =/);
	for (const name of ["chat-timeline", "chat-services", "chat-workbench", "chat-app"]) {
		const file = "js/" + name + ".js";
		assert.equal(local.get(file), fs.readFileSync(path.join(docs, file), "utf8"));
	}
	assert.ok(!local.has("Projects/") && !local.has("js/coding-agent-chat.js"));
	assert.match(local.get("index.html"), /Profile · Chat/);
	assert.match(local.get("tools.html"), /data-tool-profile="chat"/);
	assert.match(local.get("agent-tools.html"), /data-tool-profile="chat"/);
	for (const page of ["tools.html", "agent-tools.html"]) {
		const html = local.get(page);
		assert.match(html, /href="css\/context-help.css"/);
		assert.match(html, /src="js\/context-help.js"/);
		for (const guide of ["agent-call-limit-guide", "agent-tool-definitions-guide"]) {
			assert.ok(html.includes(`interestfor="${guide}"`) && html.includes(`id="${guide}"`), page + " " + guide);
		}
	}
	assert.match(local.get("js/chat-tool-defaults.js"), /"chat":\{"calculator":true\}\}/);
	for (const page of ["config.html", "agent-chat-config.html"]) {
		assert.match(local.get(page), /src="js\/chat-model-settings.js"/);
		assert.doesNotMatch(local.get(page), /src="js\/chat-renderer.js"/);
		const html = local.get(page);
		const modelForm = html.match(/<form id="llm-config-form">([\s\S]*?)<\/form>/)[1];
		assert.doesNotMatch(modelForm, /id="systemprompt"/);
		assert.match(modelForm, /id="chat-api-settings"[\s\S]*?id="api-engine"[\s\S]*?value="ollama" selected>Ollama \(recommended\)/);
		assert.match(modelForm, /<div id="model-panels">\s*<details id="ollama-setup" data-engine-setup="ollama" hidden>\s*<summary>Set up Ollama<\/summary>/);
		assert.match(modelForm, /<select id="api-engine" name="api-engine" data-reselect>/);
		assert.match(modelForm, /id="ollama-pull-model" form="ollama-pull-form" list="ollama-model-suggestions"/);
		assert.match(html, /<\/form>\s*<form id="ollama-pull-form"><\/form>/);
		assert.ok(local.has("icons/action-edit-delete.svg"));
		assert.ok(local.has("icons/action-edit-delete-active.svg"));
		assert.match(local.get("css/base.css"), /content: url\("\.\.\/icons\/action-edit-delete-active\.svg"\)/);
		assert.match(modelForm, /<\/section>\s*<section id="model-list"[\s\S]*?<\/section>\s*<\/div>\s*<\/div>\s*<div class="model-actions" id="chat-model-actions">/);
		for (const engine of ["lm-studio", "llama-cpp", "vllm", "jan"]) {
			assert.ok(modelForm.includes(`<option value="${engine}">`) && modelForm.includes(`id="${engine}-engine-guide"`));
		}
		for (const engine of ["ollama", "lm-studio", "llama-cpp", "vllm", "jan"]) {
			const tag = engine === "ollama" ? "details" : "section";
			const setup = modelForm.match(new RegExp(`<${tag} id="${engine}-setup" data-engine-setup="${engine}"[^>]*>([\\s\\S]*?)</${tag}>`))[1];
			if (engine !== "ollama") assert.match(setup, /^\s*<h3\b[^>]*>Set up /);
			assert.match(setup, /<summary>Install with Docker<\/summary>/);
		}
		for (const guide of ["browser-provider-guide", "api-provider-guide"]) {
			assert.ok(modelForm.includes(`interestfor="${guide}"`) && modelForm.includes(`id="${guide}"`));
		}
		assert.match(html, /<form data-system-prompt-form>[\s\S]*?data-system-prompt="chat"/);
		assert.ok(local.has("js/system-prompt-settings.js") && local.has("js/system-prompt-form.js"));
	}
});

test("Basic Chat ships no timeline and an embedded workbench loads the same core", async () => {
	const [basic, workbench] = await Promise.all([
		build("file:", { name: "Basic Chat", purpose: "chat" }),
		build("file:", { name: "Embedded Workbench", purpose: "kanban", libraries: ["chat-workbench"] })
	]);
	assertChatPage(basic, "index.html", "js/chat.js");
	assert.ok(!basic.has("js/chat-timeline.js"));
	assertChatPage(workbench, "index.html", "js/chat-timeline.js");
	assert.match(workbench.get("index.html"), /id="workbench-panel"/);
});

test("Workbench Chat is a standalone starter and supports optional page content", async () => {
	const options = { name: "Project Chat", purpose: "chat-workbench" };
	const [starter, withTable] = await Promise.all([
		build("file:", options),
		build("file:", { ...options, blocks: ["table"] })
	]);
	assertChatPage(starter, "index.html", "js/chat-timeline.js");
	assert.match(starter.get("index.html"), /<body id="chat-page"/);
	assert.match(starter.get("index.html"), /id="timeline-guide"/);
	assert.match(starter.get("index.html"), /href="agent-chat-config.html">Models/);
	assert.match(starter.get("js/chat-app.js"), /mountTimelineChat\(/);
	assert.doesNotMatch(starter.get("index.html"), /build_explorer\.html|configuration_models\.html/);
	for (const { 1: icon } of starter.get("js/chat-workbench.js").matchAll(/"(icons\/[\w-]+\.svg)"/g)) {
		assert.ok(starter.has(icon), icon);
	}
	assert.match(starter.get("agent-tools.html"), /data-tool-profile="chat"/);
	assert.match(starter.get("agent-chat-config.html"), /href="index.html">Back to chat/);
	assert.ok(!starter.has("config.html"));
	const manifest = JSON.parse(starter.get("app.json"));
	assert.equal(manifest.purpose, "chat-workbench");
	assert.deepEqual(manifest.libraries.map(library => library.id), ["chat-workbench"]);
	assertChatPage(withTable, "index.html", "js/chat-timeline.js");
	assert.match(withTable.get("index.html"), /id="workbench-panel".+id="table-filter"/s);
});

test("sharing a timeline app omits the preview conversations and settings", async () => {
	const runtime = vm.createContext({ TextEncoder, TextDecoder, URL, EventTarget, location: new URL("https://susi.ai/") });
	vm.runInContext(fs.readFileSync(path.join(docs, "js/vfs.js"), "utf8"), runtime);
	const publishable = ["index.html", "js/chat-app.js", "js/chat-timeline.js"].map(path => ({ path }));
	const privateFiles = [".chat-workspace/", ".chat-workspace/Chat/example.json", ".chat-workspace/config.json"].map(path => ({ path }));
	const entries = [...publishable, ...privateFiles];
	const vfs = { readFolderTree: async () => entries };
	const exportFiles = () => runtime.VirtualFileSystem.prototype.readFolderForExport.call(vfs, "/Apps/Example/");
	assert.deepEqual(await exportFiles(), publishable);
	assert.equal((await vfs.readFolderTree()).length, 6);
});
