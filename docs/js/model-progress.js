"use strict";

function bindChatDownloadHelp(status) {
    const button = document.getElementById("chat-download-info");
    if (!button) return () => {}; // Custom workbench hosts can omit the shared Chat intro.
    status.after(button);
    return state => {
        // Only file downloads report a byte total. Cached models still report loading progress.
        const hidden = !(state?.total > 0);
        if (button.hidden === hidden) return;
        if (hidden) document.getElementById("chat-download-guide")?.hidePopover?.();
        button.hidden = hidden;
    };
}

function renderModelProgress(container, state) {
    const message = state?.message;
    container.hidden = !message;
    if (!message) return;
    const status = container.querySelector("[role=status]");
    if (status.textContent !== message) status.textContent = message;
    const progress = container.querySelector("progress");
    if (state.total > 0) {
        progress.max = state.total;
        progress.value = state.loaded;
    } else progress.removeAttribute("value");
}
