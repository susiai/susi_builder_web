"use strict";

// The page owns its list and status messages. Both browsers use the same keyboard-accessible control.
function createLibrarySwitch(path, checked, disabled = false) {
	const input = document.createElement("input");
	input.type = "checkbox";
	const folder = path.endsWith("/");
	if (folder) input.dataset.libraryFolder = path;
	else input.dataset.libraryFile = path;
	input.checked = checked;
	input.disabled = disabled;
	const name = path.slice("/Library/".length).replace(/\/$/, "");
	input.title = folder ? `Enable all files in ${name} for Library tools` : `Enable ${name} for Library tools`;
	input.setAttribute("aria-label", input.title);
	return input;
}
