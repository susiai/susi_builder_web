"use strict";

async function renderStudioEditorShortcuts(table) {
	await loadBuilderScript("vendor/ace-1.45.2/ace.js");
	const { CommandManager } = ace.require("ace/commands/command_manager");
	const { commands } = ace.require("ace/commands/default_commands");
	const { defaultCommands, multiSelectCommands } = ace.require("ace/commands/multi_select_commands");
	const bindings = [...commands, ...defaultCommands, ...multiSelectCommands];
	const labels = {
		fold: "Fold at cursor",
		unfold: "Unfold at cursor",
		openlink: "Open link at cursor",
		overwrite: "Toggle overwrite mode",
		singleSelection: "Exit multiple selection",
		togglerecording: "Start or stop macro recording",
		jumptomatching: "Jump to matching bracket",
		selecttomatching: "Select to matching bracket",
		expandToMatching: "Expand selection to matching bracket",
		openCommandPalette: "Open command palette (extension unavailable)",
		gotoline: "Go to line (extension unavailable)",
		showSettingsMenu: "Show editor settings (extension unavailable)",
		goToNextError: "Go to next diagnostic (when available)",
		goToPreviousError: "Go to previous diagnostic (when available)"
	};
	const rows = new Map([
		["Copy", [["ctrl-c"], ["cmd-c"]]],
		["Cut", [["ctrl-x"], ["cmd-x"]]],
		["Paste", [["ctrl-v"], ["cmd-v"]]],
		["Insert a new line", [["enter"], ["enter"]]]
	]);
	for (const [column, platform] of ["win", "mac"].entries()) {
		const manager = new CommandManager(platform, bindings);
		for (const [key, command] of Object.entries(manager.commandKeyBinding)) {
			// Ace tries the last command first when two commands share a key.
			const action = Array.isArray(command) ? command.at(-1) : command;
			const label = labels[action.name] ?? action.description ?? action.name;
			if (!rows.has(label)) rows.set(label, [[], []]);
			rows.get(label)[column].push(key);
		}
	}

	const names = {
		ctrl: "Ctrl", cmd: "⌘", alt: "Alt", shift: "Shift", left: "←", right: "→", up: "↑", down: "↓",
		pageup: "Page Up", pagedown: "Page Down", esc: "Esc", escape: "Esc",
		return: "Enter", enter: "Enter", home: "Home", end: "End",
		tab: "Tab", insert: "Insert", delete: "Delete", backspace: "Backspace"
	};
	const macModifiers = { cmd: "⌘", alt: "⌥", shift: "⇧" };
	const body = table.tBodies[0];
	for (const [label, columns] of [...rows].sort(([first], [second]) => first.localeCompare(second))) {
		const row = body.insertRow();
		const heading = document.createElement("th");
		heading.scope = "row";
		heading.textContent = label;
		row.append(heading);
		for (const [column, keys] of columns.entries()) {
			const cell = row.insertCell();
			if (!keys.length) cell.textContent = "—";
			for (const [index, key] of keys.entries()) {
				if (index) cell.append(" / ");
				const parts = key.split("-");
				const kbd = document.createElement("kbd");
				kbd.textContent = parts.map(part => (column === 1 ? macModifiers[part] : undefined) ?? names[part] ?? part.toUpperCase()).join("+");
				cell.append(kbd);
			}
		}
	}
	table.hidden = false;
}

// Both editor pages use this shell, including when Builder runs from disk.
(async () => {
	document.body.insertAdjacentHTML("beforeend", `
		<main id="code-studio" aria-labelledby="studio-title" data-explorer-open="true">
			<aside id="studio-explorer" aria-label="Explorer">
				<header></header>
				<div id="studio-tree-scroll" role="region" aria-label="VFS files and folders" tabindex="0" aria-haspopup="menu">
					<p id="studio-tree-empty">Loading files…</p>
					<ul id="studio-tree" aria-label="VFS files"></ul>
				</div>
			</aside>
			<div id="studio-workbench">
				<header id="studio-tabbar">
					<button id="studio-toggle" type="button" aria-expanded="true" aria-controls="studio-explorer">Explorer</button>
					<div id="studio-tabs" role="tablist" aria-label="Open files"></div>
					<div id="studio-save-group" hidden>
						<span id="studio-save-status" role="status"></span>
						<button type="button" id="studio-save" aria-label="Save file" title="Save (Ctrl+S / Command+S)" aria-keyshortcuts="Control+S Meta+S">
							<img src="icons/action-document-save.svg" alt="" />
						</button>
						<button type="button" id="studio-chat-toggle" class="prompt-chat-toggle" aria-controls="studio-chat" aria-expanded="false"
							aria-keyshortcuts="Control+I Meta+I" title="File chat (Ctrl+I / Command+I)" disabled>
							<span aria-hidden="true">✦</span> Chat
						</button>
					</div>
					<div id="studio-dictation-controls" hidden>
						<button id="studio-record" type="button" aria-label="Record audio"
							title="Record audio in the active editor" hidden disabled>
							<img src="icons/device-audio-input-microphone.svg" alt="" />
						</button>
						<button id="studio-stop-recording" type="button" aria-label="Stop recording" title="Stop recording and transcribe" hidden>
							<span aria-hidden="true"></span>
						</button>
					</div>
					<button type="button" class="info-button" popovertarget="studio-shortcuts"
						aria-label="Keyboard shortcuts" title="Keyboard shortcuts"><span aria-hidden="true">ⓘ</span></button>
					<section id="studio-shortcuts" class="info-panel" popover="auto" aria-labelledby="studio-shortcuts-title" tabindex="0">
						<header>
							<h2 id="studio-shortcuts-title">Keyboard shortcuts</h2>
							<button type="button" class="info-button" popovertarget="studio-shortcuts"
								popovertargetaction="hide" aria-label="Close keyboard shortcuts"><span aria-hidden="true">×</span></button>
						</header>
						<h3>File chat</h3>
						<dl>
							<dt>Open or toggle File chat for a saved text file</dt>
							<dd><kbd>Ctrl+I</kbd> or <kbd>Command+I</kbd></dd>
							<dt>Send a prompt / insert a new line in the prompt</dt>
							<dd><kbd>Enter</kbd> / <kbd>Shift+Enter</kbd></dd>
							<dt>Close File chat or cancel a running request</dt>
							<dd><kbd>Esc</kbd></dd>
							<dt>Return to the editor from the reply dialog</dt>
							<dd><kbd>Enter</kbd> on <b>Continue to editor</b>, or <kbd>Esc</kbd></dd>
						</dl>
						<h3>Files, tabs, and Explorer</h3>
						<dl>
							<dt>Save the active file</dt>
							<dd><kbd>Ctrl+S</kbd> or <kbd>Command+S</kbd></dd>
							<dt>Switch tabs when a file tab has focus</dt>
							<dd><kbd>←</kbd> / <kbd>→</kbd> · <kbd>Home</kbd> / <kbd>End</kbd> for first / last</dd>
							<dt>Close the focused tab</dt>
							<dd><kbd>Delete</kbd></dd>
							<dt>Open the Explorer context menu</dt>
							<dd><kbd>Shift+F10</kbd> or the <kbd>Menu</kbd> key</dd>
							<dt>Move, choose, or dismiss in the context menu</dt>
							<dd><kbd>↑</kbd> / <kbd>↓</kbd>, <kbd>Enter</kbd>, or <kbd>Esc</kbd> / <kbd>Tab</kbd></dd>
							<dt>Open a focused file or toggle a folder</dt>
							<dd><kbd>Enter</kbd> or <kbd>Space</kbd> (<kbd>Enter</kbd> for file links)</dd>
							<dt class="studio-library-shortcut">Toggle a focused Library publishing checkbox</dt>
							<dd class="studio-library-shortcut"><kbd>Space</kbd></dd>
						</dl>
						<h3>Text editor</h3>
						<p>On Mac, ⌘ is Command, ⌥ is Option, and ⇧ is Shift. Some shortcuts depend on the file type or what is selected. Your browser or system may reserve a key combination.</p>
						<p id="studio-shortcut-status" role="status"></p>
						<table id="studio-editor-shortcuts" aria-label="Text editor shortcuts by platform" hidden>
							<thead><tr><th scope="col">Action</th><th scope="col">Windows / Linux</th><th scope="col">macOS</th></tr></thead>
							<tbody></tbody>
						</table>
						<h3>While the Find or Replace box has focus</h3>
						<table aria-label="Find and Replace box shortcuts by platform">
							<thead><tr><th scope="col">Action</th><th scope="col">Windows / Linux</th><th scope="col">macOS</th></tr></thead>
							<tbody>
								<tr><th scope="row">Show or hide Replace</th><td><kbd>Ctrl+F</kbd></td><td><kbd>⌘F</kbd> or <kbd>Ctrl+F</kbd></td></tr>
								<tr><th scope="row">Focus the Replace field</th><td><kbd>Ctrl+H</kbd></td><td><kbd>⌘⌥F</kbd> or <kbd>Ctrl+H</kbd></td></tr>
								<tr><th scope="row">Find next / previous</th><td><kbd>Ctrl+G</kbd> / <kbd>Ctrl+Shift+G</kbd></td><td><kbd>⌘G</kbd> / <kbd>⌘⇧G</kbd> or <kbd>Ctrl+G</kbd> / <kbd>Ctrl+⇧G</kbd></td></tr>
								<tr><th scope="row">Next / previous match. In Replace, replace the current match first.</th><td colspan="2"><kbd>Enter</kbd> / <kbd>Shift+Enter</kbd></td></tr>
								<tr><th scope="row">Select all matches in Find or replace all in Replace</th><td><kbd>Alt+Enter</kbd></td><td><kbd>⌥Enter</kbd></td></tr>
								<tr><th scope="row">Switch between Find and Replace fields</th><td colspan="2"><kbd>Tab</kbd> or <kbd>Shift+Tab</kbd></td></tr>
								<tr><th scope="row">Match case</th><td><kbd>Alt+C</kbd> or <kbd>Alt+I</kbd></td><td><kbd>Ctrl+⌥I</kbd></td></tr>
								<tr><th scope="row">Match whole words</th><td><kbd>Alt+B</kbd> or <kbd>Alt+W</kbd></td><td><kbd>Ctrl+⌥B</kbd> or <kbd>Ctrl+⌥W</kbd></td></tr>
								<tr><th scope="row">Use regular expressions</th><td><kbd>Alt+R</kbd> or <kbd>Alt+/</kbd></td><td><kbd>Ctrl+⌥/</kbd></td></tr>
								<tr><th scope="row">Close Find or Replace</th><td colspan="2"><kbd>Esc</kbd></td></tr>
							</tbody>
						</table>
					</section>
				</header>
				<div id="studio-panel" role="tabpanel" hidden>
					<header>
						<div id="studio-filebar">
							<span id="studio-path"></span>
							<button type="button" id="studio-chat-undo" title="Restore the file to its state before the last AI edit" hidden>
								<img src="icons/action-edit-undo.svg" alt="" /> Undo AI edit
							</button>
							<span id="studio-language"></span>
						</div>
						<div id="studio-microphone" class="dictation-microphone" hidden>
							<label hidden>Microphone level <meter min="-60" max="0" value="-60"></meter></label>
							<button type="button" hidden>Release microphone</button>
						</div>
						<div id="studio-dictation-feedback" hidden>
							<p id="studio-dictation-status" role="status"></p>
							<div id="studio-dictation-progress" hidden>
								<progress aria-label="Audio transcription progress"></progress>
								<button id="studio-dictation-cancel" type="button">Cancel</button>
							</div>
						</div>
					</header>
					<div id="studio-editor"></div>
					<div id="studio-image-preview" role="region" aria-label="Image preview" tabindex="-1" hidden>
						<img class="vfs-image-preview" alt="" />
					</div>
					<form id="studio-chat" class="prompt-chat" aria-label="File chat" hidden>
						<div class="with-info">
							<label for="studio-chat-prompt"><span aria-hidden="true">✦</span> File chat
								<small class="prompt-chat-profile">Builder</small>
								<small id="studio-chat-selection" hidden>Selection included</small>
							</label>
							<button type="button" class="info-button" interestfor="studio-chat-guide" aria-label="How File chat works"><span aria-hidden="true">ⓘ</span></button>
						</div>
						<button type="button" id="studio-chat-close" class="prompt-chat-close" aria-label="Close file chat" title="Close (Esc)">×</button>
						<div id="studio-chat-guide" class="info-panel" popover="hint" role="region" aria-labelledby="studio-chat-guide-title">
							<strong id="studio-chat-guide-title">How File chat works</strong>
							<p>File chat uses the <b>Builder</b> profile’s tools for the open file. Change their availability in <a href="configuration_tools.html">Tool Definitions</a>.</p>
							<p>Ask about the saved file you have open, or describe a change. To focus on one passage, select it in the editor first. Try “Explain this function” or “Shorten this paragraph.”</p>
							<p>File chat saves edits directly to the file. Choose <b>Undo AI edit</b> to reverse its last edit.</p>
						</div>
						<textarea id="studio-chat-prompt" class="prompt-chat-input" rows="2" required placeholder="Describe a change to this file…"></textarea>
						<div id="studio-chat-actions" class="prompt-chat-actions">
							<span id="studio-chat-status" class="prompt-chat-status" role="status"></span>
							<button type="submit" id="studio-chat-submit" class="prompt-chat-send" disabled>Send <span aria-hidden="true">↑</span></button>
						</div>
					</form>
				</div>
				<div id="studio-empty">
					<img src="icons/mime-text-x-generic.svg" alt="" />
				</div>
				<p id="studio-message" data-vfs-open-status role="status" hidden></p>
			</div>
		</main>
		<dialog id="studio-chat-result" class="prompt-chat-result" aria-labelledby="studio-chat-result-title">
			<h2 id="studio-chat-result-title">File chat</h2>
			<p id="studio-chat-result-path"></p>
			<div id="studio-chat-output" class="prompt-chat-output"></div>
			<form method="dialog"><button autofocus>Continue to editor</button></form>
		</dialog>
		<div id="studio-context" role="menu" aria-label="File actions" hidden>
			<button type="button" role="menuitem" data-command="new-file" hidden>
				<img src="icons/mime-text-x-generic.svg" alt="" /> New file
			</button>
			<button type="button" role="menuitem" data-command="new-folder" hidden>
				<img src="icons/action-folder-new.svg" alt="" /> New folder
			</button>
			<button type="button" role="menuitem" data-command="open-table" title="Open the saved file in Table editor" hidden>
				<img src="icons/mime-x-office-spreadsheet.svg" alt="" /> Open in Table editor
			</button>
			<button type="button" role="menuitem" data-command="download">
				<img src="icons/action-document-save-as.svg" alt="" /> Download
			</button>
			<button type="button" role="menuitem" data-command="rename">
				<img src="icons/application-accessories-text-editor.svg" alt="" /> Rename
			</button>
			<button type="button" role="menuitem" data-command="delete">
				<img src="icons/action-edit-delete.svg" alt="" /> Delete
			</button>
		</div>
	`);
	const intro = document.getElementById("studio-intro");
	document.querySelector("#studio-explorer > header").append(document.getElementById("studio-title"));
	document.getElementById("studio-empty").append(...intro.children);
	intro.remove();
	const shortcutPanel = document.getElementById("studio-shortcuts");
	const shortcutTable = document.getElementById("studio-editor-shortcuts");
	const shortcutStatus = document.getElementById("studio-shortcut-status");
	let loadingShortcuts = false;
	shortcutPanel.addEventListener("toggle", async event => {
		if (event.newState !== "open" || !shortcutTable.hidden || loadingShortcuts) return;
		loadingShortcuts = true;
		shortcutStatus.textContent = "Loading text editor shortcuts…";
		try {
			await renderStudioEditorShortcuts(shortcutTable);
			shortcutStatus.textContent = "";
		} catch {
			shortcutStatus.textContent = "Text editor shortcuts could not load. Reopen this panel to try again.";
		} finally {
			loadingShortcuts = false;
		}
	});
	const explorerHelp = document.getElementById("studio-explorer-help");
	if (explorerHelp) document.querySelector("#studio-explorer > header").append(explorerHelp.content.cloneNode(true));
	try {
		const workspace = new StudioWorkspace(document.body.dataset);
		await Promise.all([
			loadBuilderScript("vfs-browser.js"), loadBuilderScript("vfs-editor.js"),
			loadBuilderScript("workspace-config-store.js"), loadBuilderScript("studio-state.js"),
			loadBuilderScript("page-settings.js"), loadBuilderScript("context-help.js"), loadBuilderScript("select-picker.js"),
			workspace.features.librarySwitches && loadBuilderScript("library-switch.js"),
			workspace.features.dictation && loadBuilderScripts("transformer-model-assets.js", "stt.js"),
			loadBuilderScript("code-studio.js")
		]);
		await mountStudio(workspace);
	} catch (error) {
		document.getElementById("studio-tree-empty").textContent = "Could not open the editor. " + error.message;
	}
})();
