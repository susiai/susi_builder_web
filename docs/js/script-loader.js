"use strict";

const loadBuilderScript = (() => {
	const base = document.currentScript.src;
	const requests = new Map();
	return (path, attributes = {}) => {
		const { href, pathname } = new URL(path, base);
		if (!requests.has(href)) {
			const script = document.createElement("script");
			script.src = href;
			for (const [name, value] of Object.entries(attributes)) script.setAttribute(name, value);
			requests.set(href, new Promise((resolve, reject) => {
				script.onload = resolve;
				script.onerror = () => {
					requests.delete(href);
					script.remove();
					reject(new Error(`Unable to load ${pathname.split("/").at(-1)}. Try again.`));
				};
				document.head.append(script);
			}));
		}
		return requests.get(href);
	};
})();

async function loadBuilderScripts(...paths) {
	for (const path of paths) await loadBuilderScript(path);
}

async function loadBuilderBrowserModel() {
	if (typeof transformerModelAssets === "undefined") await loadBuilderScript("transformer-model-assets.js");
	await loadBuilderScripts("lfm3-webgl2.js", "llm-local.js");
}

async function readBuilderModelConfig() {
	if (typeof WorkspaceConfigStore === "undefined") await loadBuilderScript("workspace-config-store.js");
	await loadBuilderScripts("llm-client.js", "llm.js");
	if (typeof llmLocal === "undefined") {
		// Inspect the saved provider before the normalizing read can migrate a legacy configuration.
		const saved = await new WorkspaceConfigStore(await window.vfsReady).read();
		if (!saved.workers || saved.workers[saved.defaultWorker]?.models.some(model => model.chatProvider === "browser") ||
			saved.chatProvider !== "api" || llmClient.isRetiredEndpoint(saved.apihost)) await loadBuilderBrowserModel();
	}
	const config = await readLLMConfig();
	if (config.chatProvider !== "browser" || typeof llmLocal !== "undefined") return config;
	await loadBuilderBrowserModel(); // The provider changed between reads.
	return readLLMConfig();
}

async function readBuilderSystemPrompts() {
	if (typeof WorkspaceConfigStore === "undefined") await loadBuilderScript("workspace-config-store.js");
	if (typeof systemPromptSettings === "undefined") await loadBuilderScript("system-prompt-settings.js");
	return systemPromptSettings.resolve(await new WorkspaceConfigStore(await window.vfsReady).read());
}
