"use strict";

// Keep VFS addresses absolute in storage and actions. Only labels are relative to the editor root.
class StudioWorkspace {
	constructor({ studioRoot, studioDisabledFeatures = "", studioLibrarySwitches }) {
		if (!StudioWorkspace.canonical(studioRoot) || !studioRoot.endsWith("/")) {
			throw new Error("The editor needs an absolute root directory ending in /.");
		}
		this.root = studioRoot;
		const disabled = new Set(studioDisabledFeatures.split(/\s+/));
		this.features = Object.freeze({
			librarySwitches: studioLibrarySwitches !== undefined,
			fileChat: !disabled.has("file-chat"),
			dictation: !disabled.has("dictation"),
			projectPreview: !disabled.has("project-preview"),
			tableEditor: !disabled.has("table-editor")
		});
	}

	static canonical(path) {
		return typeof path === "string" && path.startsWith("/") &&
			!/[\\\x00-\x1f\x7f]|\/\/|\/\.{1,2}(?:\/|$)/.test(path);
	}

	contains(path) {
		return StudioWorkspace.canonical(path) && path.startsWith(this.root);
	}

	label(path) {
		return "/" + path.slice(this.root.length);
	}
}
