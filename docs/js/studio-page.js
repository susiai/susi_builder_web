"use strict";

// Both editor pages use this shell, including when Builder runs from disk.
(async () => {
	document.body.insertAdjacentHTML("beforeend", `
		<main id="code-studio" aria-labelledby="studio-title" data-explorer-open="true">
			<aside id="studio-explorer" aria-label="Explorer">
				<header>
					<h1 id="studio-title"></h1>
				</header>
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
					<p>Open a file from the Explorer.</p>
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
	document.getElementById("studio-title").textContent = document.title;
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
