"use strict";

// Generated apps supply their own storage and settings links to the same timeline mounted by chat.html.
globalThis.susiChatApp = (() => {
	let workspace;

	function open(appId = document.body.dataset.appId) {
		if (!/^[a-f0-9]{32}$/.test(appId)) throw new Error("Missing or invalid Chat app ID.");
		if (workspace) {
			if (workspace.appId !== appId) throw new Error("Only one Chat workspace can be opened in this page.");
			return workspace;
		}
		const bridge = window.susi?.workspace;
		const original = window.vfsReady;
		const scoped = bridge ? Promise.resolve(createChatWorkspace(bridge)) : Promise.resolve(original).then(vfs => {
			if (!vfs) throw new Error("The app's workspace storage is unavailable.");
			return createChatWorkspace(createChatWorkspaceAccess(vfs, "/.webstation/apps/" + appId + "/chat/"));
		});
		const ready = scoped.then(async vfs => {
			await seedChatToolSettings(new WorkspaceConfigStore(vfs), "chat");
			return vfs;
		});
		window.vfsReady = ready;
		const apiKey = bridge ? (host, value) => value === undefined
			? bridge("readApiKey", [host]) : bridge("writeApiKey", [host, value])
			: llmClient.createSessionKeyStore(appId);
		return workspace = { appId, ready, apiKey, readConfig: readLLMConfig, writeConfig: writeLLMConfig };
	}

	async function mount({ appId, modelHref = "agent-chat-config.html", toolsHref = "agent-tools.html", container = document.body } = {}) {
		const demo = document.body.hasAttribute("data-chat-demo");
		const app = demo ? undefined : open(appId);
		return mountTimelineChat({ storage: app?.ready, readApiKey: app?.apiKey, modelHref, toolsHref, container, demo, libraryLinks: false });
	}

	return { open, mount };
})();
