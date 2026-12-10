"use strict";

(() => {
    const output = document.getElementById("console-output");
    const terminal = openConsoleTerminal(output);
    const reset = document.getElementById("linux-reset");
    const reopen = document.getElementById("linux-open-shell");
    const guide = document.getElementById("linux-guide");
    const historyStatus = document.getElementById("console-history-status");
    function reportHistory(message) {
        historyStatus.textContent = message;
        historyStatus.hidden = !message;
    }
    const statusLine = document.getElementById("console-status");
    const status = message => { statusLine.textContent = message; };
    const chat = mountConsoleChat({ terminal, output, runBash: (command, { signal }) => {
        if (!session?.send || session.controller.signal.aborted) throw new Error("Debian is no longer running.");
        return susiLinuxClient.execute(workspace, command, { signal: AbortSignal.any([signal, session.controller.signal]) });
    } });
    let workspace;
    let session;
    let maintenance = false;
    let leaving = false;

    function updateControls() {
        const unavailable = !workspace || workspace.wasReset || maintenance || leaving;
        reset.disabled = unavailable || Boolean(session && !session.send);
        reopen.hidden = Boolean(session) || unavailable;
    }
    if (location.protocol !== "file:" && navigator.serviceWorker) {
        navigator.serviceWorker.register("linux-offline.js", { scope: "./app_build_unkernel-linux-bash.html" })
            .catch(error => console.warn("Linux page offline cache:", error));
    }
    // Subframe navigations have their own worker scope. Reuse the cached menu on an offline reload.
    if (!navigator.onLine && navigator.serviceWorker?.controller) {
        fetch("navigation.html").then(response => response.text()).then(html => {
            document.getElementById("site-menu").srcdoc = html;
        }).catch(error => console.warn("Offline navigation:", error));
    }

    updateControls();
    Promise.resolve(window.vfsReady).then(vfs => {
        if (!vfs) throw new Error("Workspace storage is unavailable.");
        workspace = vfs;
        vfs.addEventListener("reset", () => {
            session?.controller.abort();
            updateControls();
            status("The workspace was reset. Reload this page to open a new session.");
        }, { once: true });
        launch();
    }).catch(error => status(error.message));

    document.getElementById("linux-help").onclick = () => guide.showModal();
    reopen.onclick = launch;
    terminal.onData(text => session?.send?.("write", { text }));
    terminal.onResize(({ cols, rows }) => session?.send?.("resize", { cols, rows }));

    function showRelayStatus(relay, signal) {
        const network = document.createElement("span");
        const settings = document.createElement("a");
        settings.href = "configuration_unkernel.html";
        settings.textContent = "Configure Unkernel Relay";
        statusLine.append(" · ", network);

        function unavailable() {
            if (!network.contains(settings)) network.replaceChildren(
                "No internet available through your host until the Wisp relay is running and enabled. ", settings);
        }
        if (!relay) {
            unavailable();
            return;
        }
        const host = new URL(relay).host;
        network.textContent = "Checking relay " + host + "…";
        let checking = false;
        async function check() {
            if (checking || document.hidden || signal.aborted) return;
            checking = true;
            try {
                await testUnkernelRelay(relay, signal);
                const connected = "Relay " + host;
                if (!signal.aborted && network.textContent !== connected) network.textContent = connected;
            } catch {
                if (!signal.aborted) unavailable();
            } finally {
                checking = false;
            }
        }
        void check();
        const timer = setInterval(check, 30000);
        document.addEventListener("visibilitychange", check, { signal });
        signal.addEventListener("abort", () => clearInterval(timer), { once: true });
    }

    async function run(active) {
        const { signal } = active.controller;
        try {
            try {
                active.history = await openLinuxScrollback(workspace, terminal, reportHistory);
            } catch (error) {
                reportHistory("Could not open Linux terminal history. " + error.message);
            }
            await susiLinuxClient.shell(workspace, terminal.cols, terminal.rows, {
                signal, status, onOpen({ output, kernelRelease, relay, notice }, send) {
                    active.send = send;
                    active.lines = terminal.onLineFeed(() => {
                        const quest = globalThis.questJournal?.state.active;
                        if (quest !== "worlds" && quest !== "control") return;
                        const buffer = terminal.buffer.active;
                        const line = buffer.getLine(buffer.baseY + buffer.cursorY - 1);
                        globalThis.questJournal.terminalLine?.(line?.translateToString(true), relay);
                    });
                    const linux = kernelRelease ? "Linux " + kernelRelease : "Linux";
                    status(linux + " is running · SUSI workspace mounted at ~/susi");
                    showRelayStatus(relay, signal);
                    if (notice) statusLine.append(" · ", notice);
                    updateControls();
                    chat.setReady(true);
                    terminal.focus();
                    active.output = output.pipeTo(new WritableStream({
                        write: chunk => new Promise(resolve => terminal.write(chunk, () => {
                            active.history?.changed();
                            resolve();
                        }))
                    }), { signal }).catch(error => {
                        if (!signal.aborted) active.controller.abort(error);
                    });
                }
            });
            if (!signal.aborted) status("Bash exited. Open another shell to continue.");
        } catch (error) {
            active.controller.abort(error);
            if (!leaving && !maintenance && !workspace.wasReset) status(error.message || String(error));
        } finally {
            await active.output;
            active.lines?.dispose();
            active.controller.abort();
            await active.history?.close();
            session = undefined;
            chat.setReady(false);
            updateControls();
        }
    }

    function launch() {
        if (session || !workspace || workspace.wasReset || leaving || maintenance) return;
        session = { controller: new AbortController() };
        terminal.reset();
        reportHistory("");
        chat.setReady(false);
        updateControls();
        status("Opening a Bash session…");
        session.done = run(session);
    }

    reset.onclick = async () => {
        if (reset.disabled || !window.confirm("Erase installed Linux packages, settings and native files? Files in the shared SUSI workspace are kept.")) return;
        maintenance = true;
        updateControls();
        guide.close();
        status("Resetting the Linux system disk…");
        try {
            if (session) {
                const active = session;
                active.controller.abort();
                await active.done;
            }
            await susiLinuxClient.reset(workspace, { status });
        } catch (error) {
            status(error.message);
            return;
        } finally {
            maintenance = false;
            updateControls();
        }
        launch();
    };

    document.addEventListener("visibilitychange", () => {
        if (document.hidden) {
            session?.history?.flush();
            session?.send?.("sync");
        }
    });
    window.addEventListener("pagehide", () => {
        leaving = true;
        session?.history?.flush();
        session?.controller.abort();
    });
    window.addEventListener("pageshow", event => {
        if (event.persisted) location.reload();
    });
})();
