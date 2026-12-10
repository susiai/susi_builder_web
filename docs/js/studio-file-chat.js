"use strict";

globalThis.StudioFileChat = class StudioFileChat {
	static messages(definition, path, selection, instruction) {
		const { systemPrompt: template, selectedTextInstructions: markedTemplate } = definition;
		if (typeof template !== "string" || !template.includes("<file>")) {
			throw new Error("Include <file> in the file chat prompt in Robot Profiles.");
		}
		const base = template.replaceAll("<file>", () => path);
		const messages = [{ role: "system", content: base }, { role: "user", content: instruction }];
		if (!selection?.text) return messages;
		if (typeof markedTemplate !== "string" || !markedTemplate.includes("<marked>")) {
			throw new Error("Include <marked> in the selected text prompt in Robot Profiles.");
		}
		const { text, start, end } = selection;
		let fenceLength = 3;
		for (const match of text.matchAll(/`{3,}/g)) fenceLength = Math.max(fenceLength, match[0].length + 1);
		// Accept a fenced slot or a bare placeholder. Substitute once so quoted source and paths stay literal.
		const slots = /^(`{3,})([^\r\n`]*)\r?\n[ \t]*<marked>[ \t]*\r?\n\1[ \t]*\r?$|<marked>|<file>/gm;
		const part = markedTemplate.replace(slots, (slot, openingFence = "", language = "") => {
			if (slot === "<file>") return path;
			const fence = "`".repeat(Math.max(fenceLength, openingFence.length));
			const quote = fence + language + "\n" + text + "\n" + fence;
			return slot === "<marked>" ? "\n" + quote + "\n" : quote;
		});
		const location = `Selected range: line ${start.row + 1}, column ${start.column + 1} to line ${end.row + 1}, column ${end.column + 1} (end exclusive).`;
		messages[1].content += "\n\n" + location + "\n" + part;
		return messages;
	}

	static async run({ client, config, path, source, instruction, definition, selection,
		profile = resolveAgentProfile(), toolSettings, signal, onStatus, onReasoning, onToken, onRestart, onRound }) {
		// All rounds see their own writes. The editor alone commits the final text against the saved version.
		let text = source;
		const enabledTools = agentEnabledTools(profile, "file");
		const registry = WorkstationToolRegistry.forFile(path, {
			getasync: () => text,
			put: (_, content) => { text = content; },
			editFile: (_, edits) => { text = VirtualFileSystem.applyTextEdits(text, edits); }
		}, enabledTools);
		const output = [];
		await runAgent({
			client, registry, config, profile, maxToolCalls: toolSettings.maxToolCalls, signal, allowEmptyReply: true, onStatus, onReasoning, onToken, onRestart, onRound,
			tools: registry.listTools(toolSettings.toolDescriptions),
			messages: this.messages(definition, path, selection, instruction),
			onMessage(message) {
				if (message.content?.trim()) output.push(message.content.trim());
			}
		});
		return { text, reply: output.join("\n\n") };
	}

	// Return Ace coordinates (rows and UTF-16 columns), independent of the file's line ending.
	static addedRanges(before, after) {
		before = before.replace(/\r\n?/g, "\n");
		after = after.replace(/\r\n?/g, "\n");
		if (before === after) return [];
		const ranges = [];
		let row = 0, column = 0;
		function advance(text, added) {
			const startRow = row, startColumn = column;
			let newline = -1;
			for (let next = text.indexOf("\n"); next !== -1; next = text.indexOf("\n", next + 1)) {
				row++;
				newline = next;
			}
			column = newline === -1 ? column + text.length : text.length - newline - 1;
			if (added && text.length) ranges.push([startRow, startColumn, row, column]);
		}

		function compareReplacement(original, replacement) {
			// Trim equal code points first so a long paste in a single line costs only a linear scan.
			const oldChars = Array.from(original), newChars = Array.from(replacement);
			let start = 0, oldEnd = oldChars.length, newEnd = newChars.length;
			while (start < oldEnd && start < newEnd && oldChars[start] === newChars[start]) start++;
			while (oldEnd > start && newEnd > start && oldChars[oldEnd - 1] === newChars[newEnd - 1]) {
				oldEnd--;
				newEnd--;
			}
			advance(newChars.slice(0, start).join(""));
			const removed = oldChars.slice(start, oldEnd).join("");
			const inserted = newChars.slice(start, newEnd).join("");
			if (removed && inserted) {
				const parts = Diff.diffChars(removed, inserted, { timeout: 100, maxEditLength: 1024 })
					?? Diff.diffWordsWithSpace(removed, inserted, { timeout: 100, maxEditLength: 1024 });
				if (parts) {
					for (const part of parts) if (!part.removed) advance(part.value, part.added);
				} else advance(inserted, true);
			} else advance(inserted, true);
			advance(newChars.slice(newEnd).join(""));
		}

		// Anchor unchanged lines first. For exceptionally large rewrites fall back to changed blocks.
		const lines = Diff.diffLines(before, after, { timeout: 150, maxEditLength: 2048 });
		const blocks = lines ?? [{ removed: true, value: before }, { added: true, value: after }];
		for (let index = 0; index < blocks.length; index++) {
			const block = blocks[index];
			if (block.removed && blocks[index + 1]?.added) {
				compareReplacement(block.value, blocks[++index].value);
			} else if (!block.removed) advance(block.value, block.added);
		}
		return ranges;
	}

	// A transient display check prevents applying marker coordinates to a different revision after reload.
	static textStamp(text) {
		let hash = 2166136261;
		for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
		return [text.length, hash].join("/");
	}
};
