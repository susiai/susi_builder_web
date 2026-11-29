"use strict";

(() => {
    const output = document.getElementById("console-output");
    const terminal = openConsoleTerminal(output, { convertEol: false });
    const reset = document.getElementById("linux-reset");
    const guide = document.getElementById("linux-guide");
    const historyStatus = document.getElementById("console-history-status");
    function reportHistory(message) {
        historyStatus.textContent = message;
        historyStatus.hidden = !message;
    }
    const status = message => { document.getElementById("console-status").textContent = message; };
    const chat = mountConsoleChat({ terminal, output, linux: true, runLinux: (command, { signal }) => {
        if (!session?.pty || session.controller.signal.aborted) throw new Error("Debian is no longer running.");
        return susiLinux.execute(session.vm, command, AbortSignal.any([
            signal, session.controller.signal, AbortSignal.timeout(120000)
        ]));
    } });
    let workspace;
    let session;
    let maintenance = false;
    let leaving = false;

    function updateControls() {
        const unavailable = !workspace || workspace.wasReset || maintenance || leaving;
        reset.disabled = unavailable || Boolean(session && !session.pty);
    }
    if (location.protocol !== "file:" && navigator.serviceWorker) {
        navigator.serviceWorker.register("linux-offline.js", { scope: "./linux.html" })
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
    terminal.onData(data => session?.pty?.write(data).catch(error => status(error.message)));
    terminal.onResize(({ cols, rows }) => session?.pty?.resize(cols, rows));

    async function run(active) {
        const { signal } = active.controller;
        try {
            await susiLinux.withDisk(async () => {
                try {
                    const vm = active.vm = await susiLinux.boot(workspace, { signal, status });
                    try {
                        active.history = await openLinuxScrollback(workspace, terminal, reportHistory);
                    } catch (error) {
                        reportHistory("Could not open Linux terminal history. " + error.message);
                    }
                    signal.throwIfAborted();
                    const pty = active.pty = await vm.spawn("/bin/bash", ["-i"], {
                        cwd: susiLinux.workspace, cols: terminal.cols, rows: terminal.rows, signal
                    });
                    const notice = vm.disks.find(disk => disk.notice)?.notice;
                    status(notice || "Linux is running · SUSI workspace mounted");
                    updateControls();
                    chat.setReady(true);
                    terminal.focus();
                    await pty.output.pipeTo(new WritableStream({
                        write: chunk => new Promise(resolve => terminal.write(chunk, () => {
                            active.history?.changed();
                            resolve();
                        }))
                    }));
                    const end = await pty.ended;
                    if (!signal.aborted) {
                        if (end.type === "lost") throw new Error("Linux terminal connection lost.");
                        if (!await vm.sync()) throw new Error("Bash exited. The Linux system disk could not finish syncing.");
                        status("Bash exited. Reload this page to open a new session.");
                    }
                } finally {
                    await active.history?.flush();
                    await active.vm?.stop();
                }
            }, { wait: true, signal });
        } catch (error) {
            if (!signal.aborted) {
                status(error.message || String(error));
            }
        } finally {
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
        status("Waiting for the Debian system disk. If another Linux Terminal is open, type exit there to release it.");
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
                await active.vm?.stop();
                await active.done;
            }
            await susiLinux.withDisk(() => susiLinux.reset(workspace));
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
            session?.vm?.sync().catch(error => console.warn("Linux sync:", error));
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
