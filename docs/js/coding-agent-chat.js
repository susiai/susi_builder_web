"use strict";

// Coding Agent and exported Workbench Chat supply project services to the shared UI.
function mountCodingAgent({ readApiKey, allowBrowser = true, showProjectPreview = true, projectsRoot,
	fixedBuilder = false, ...options } = {}) {
	return mountChatWorkbench({ ...options, projectsRoot, showProjectPreview, fixedProfile: fixedBuilder ? "builder" : undefined,
		workspace: options.demo ? undefined : createCodingAgentWorkspace({ projectsRoot, allowBrowser, showProjectPreview, readApiKey }) });
}
