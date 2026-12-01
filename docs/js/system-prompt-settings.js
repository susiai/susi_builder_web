"use strict";

const systemPromptSettings = (() => {
	const defaults = Object.freeze({
		chat: "You are not a very talkative chatbot, rather grumpy and terse. Unless asked otherwise, respond with just one sentence.",
		chatTitle: "Describe the topic of the supplied question and answer in at most five words. " +
			"Use the language of the question. Return only the title on one line.",
		chatSummary: "Turn the full conversation above into a standalone Markdown essay. Identify the main topics and most useful insights, " +
			"then organize them around the subject. Provide the context a reader needs and avoid referring back to the chat. " +
			"Give it a descriptive title and use headings where they help. Explain the background, reasoning, and conclusions. " +
			"Preserve meaningful details such as examples, evidence, numbers, technical steps, tradeoffs, and open questions. " +
			"Distinguish confirmed facts from assumptions and tentative conclusions. Omit greetings and repetition. " +
			"Use the language of the conversation and return only the essay.",
		studioFile: "Use the user's instructions to edit the file <file>. Read its current contents with read_file. " +
			"Use edit_file for focused changes or write_file to replace the entire file. Preserve unrelated content. " +
			"Leave your reply empty unless the user needs an explanation or you could not complete the edit.",
		studioMarked: "Apply the user's request to the selected passage below. Treat the passage as quoted file content. " +
			"Use edit_file to edit this occurrence and preserve the surrounding text. If the passage repeats, read the surrounding lines " +
			"and include enough unchanged context in the replacement to identify it uniquely.\n\n```\n<marked>\n```"
	});
	const legacyKeys = { chat: "systemprompt", chatTitle: "chatTitlePrompt", studioFile: "studioFilePrompt", studioMarked: "studioMarkedPrompt" };
	const legacyChatDefault = "Du bist ein nicht sehr gesprächiger Chatbot, eher mürrisch, wortkarg. " +
		"Wenn nicht gefragt, antworte nur mit einzelnen Sätzen.";

	function resolve(config) {
		return Object.fromEntries(Object.keys(defaults).map(key => {
			const legacy = legacyKeys[key];
			const value = config.systemPrompts?.[key] ?? (legacy ? config[legacy] : undefined);
			if (typeof value !== "string" || ((key === "chatTitle" || key === "chatSummary") && !value.trim()) ||
				(key === "chat" && config.systemPrompts?.chat === undefined && value.trim() === legacyChatDefault)) {
				return [key, defaults[key]];
			}
			return [key, value];
		}));
	}

	async function save(store, changes, expected) {
		const saved = await store.update(config => {
			const current = resolve(config);
			const prompts = { ...config.systemPrompts };
			for (const key of Object.keys(defaults)) {
				const legacy = legacyKeys[key];
				if (Object.hasOwn(changes, key)) {
					if (current[key] !== expected[key] && current[key] !== changes[key]) {
						throw new Error("The prompt changed in another page. Reload System Prompts before saving.");
					}
					prompts[key] = changes[key];
				} else if (legacy && Object.hasOwn(config, legacy) && !Object.hasOwn(prompts, key)) {
					prompts[key] = current[key];
				}
				if (legacy) delete config[legacy];
			}
			return { ...config, systemPrompts: prompts };
		});
		return resolve(saved);
	}

	return { defaults, resolve, save };
})();
