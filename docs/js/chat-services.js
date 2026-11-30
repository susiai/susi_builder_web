"use strict";

function createChatServices(getVfs) {
	const inferenceClient = llmClient.create();
	function supportsImages(config) {
		return Boolean(config && inferenceClient.supportsImages(llmClient.requestOptions(config)));
	}

	function watchWorkspace({ onReset, onRecovery }) {
		const lifetime = new AbortController();
		const { signal } = lifetime;
		window.addEventListener("vfs-reset", ({ detail }) => onReset(detail?.cleared), { signal });
		window.addEventListener("storage", event => {
			if (event.key === "webstation.recovery.active" && isWorkspaceRecovering()) onRecovery();
		}, { signal });
		return () => lifetime.abort();
	}

	return {
		supportsImages, watchWorkspace,
		get ready() { return Boolean(getVfs()); },
		get wasReset() { return Boolean(getVfs()?.wasReset); },
		recovering: isWorkspaceRecovering,
		readModelConfig: () => llmClient.createConfigStore(getVfs()).read(),
		selectModel: config => inferenceClient.selectModel(config),
		onModelStatusChange: listener => inferenceClient.onModelStatusChange(listener),
		readSpeechSettings: () => stt.activeSettings(getVfs()),
		readVoiceSettings: () => tts.activeSettings(getVfs()),
		transcribe: (settings, audio, signal, progress) => stt.transcribeWithProgress(getVfs(), settings, audio, signal, progress),
		playSpeech: (settings, text, signal, status) => tts.play(getVfs(), settings, text, signal, status)
	};
}

async function seedChatAttachments(textAttachments, enabledTools, registry, signal, onMessage) {
	if (textAttachments?.length && enabledTools.has("read_attachments")) {
		// Seed the tool exchange before the loop sends its first model request.
		const call = { id: "call_" + crypto.randomUUID().replaceAll("-", ""), type: "function",
			function: { name: "read_attachments", arguments: "{}" } };
		const files = await registry.runTool(call, { signal });
		signal.throwIfAborted();
		const result = { role: "tool", tool_call_id: call.id, content: JSON.stringify(files) };
		await onMessage({ role: "assistant", content: "", tool_calls: [call] }, [result]);
	}
}
