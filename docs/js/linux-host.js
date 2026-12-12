"use strict";

// Each shell or command has a private port and an independent cancellation signal.
async function serveLinuxRequest(port, request, getVfs) {
    const controller = new AbortController();
    const { signal } = controller;
    const status = message => port.postMessage({ type: "status", message });
    let pty;
    let vm;
    port.onmessage = ({ data }) => {
        if (data.type === "cancel") controller.abort();
        if (data.type === "write") pty?.write(data.text).catch(error => status(error.message));
        if (data.type === "resize") pty?.resize(data.cols, data.rows);
        if (data.type === "sync") vm?.sync().catch(error => status(error.message));
    };
    // The browser releases the caller's lock even if its tab crashes without pagehide.
    if (request.clientLock) {
        navigator.locks.request(request.clientLock, { signal }, () => controller.abort())
            .catch(error => { if (!signal.aborted) controller.abort(error); });
    }
    const hangup = () => { pty?.close().catch(() => {}); };
    signal.addEventListener("abort", hangup, { once: true });
    try {
        const vfs = await getVfs(request.databaseName);
        if (!vfs || vfs.wasReset) throw new Error("The workspace was reset. Reload Builder.");
        signal.throwIfAborted();
        let result;
        if (request.type === "reset") {
            status("Waiting for the Debian disk to reset. Exit any other open Linux shells.");
            await susiLinux.resetDisk(vfs, signal);
        } else if (request.type === "finish") {
            await susiLinux.finishRun(vfs, request.project, request.guard);
        } else {
            const { project, guard } = request;
            if (request.type === "shell" && project !== null) throw new Error("Invalid terminal scope.");
            if (request.type !== "shell" && request.type !== "exec") throw new Error("Unknown Linux request.");
            const permission = guard && { ...guard, signal };
            if (guard?.robotId && guard.reviewId) {
                permission.onFileChanges = batch => port.postMessage({ type: "fileChanges", batch });
            }
            result = await susiLinux.use(vfs, project, permission, signal, status, async (kernel, relay) => {
                vm = kernel;
                if (request.type === "exec") {
                    status("Running Linux command…");
                    return susiLinux.execute(kernel, request.command, signal);
                }
                let kernelRelease;
                try {
                    const version = await kernel.exec("/usr/bin/uname", ["-r"], { signal, maxBuffer: 256 });
                    if (version.exitCode === 0) kernelRelease = version.stdout.trim();
                } catch {
                    // The interactive shell can still open if uname is unavailable.
                    signal.throwIfAborted();
                }
                pty = await kernel.spawn("/bin/bash", ["-i"], {
                    cwd: susiLinux.workspace, cols: request.cols, rows: request.rows, signal
                });
                try {
                    signal.throwIfAborted();
                    const output = pty.output;
                    const disks = kernel.disks ?? kernel.kernel.block.disks;
                    port.postMessage({ type: "open", kernelRelease, relay, notice: disks.find(d => d.notice)?.notice, output }, [output]);
                    const end = await pty.ended;
                    if (end.type === "lost") throw new Error("Linux terminal connection lost.");
                    if (!await kernel.sync()) throw new Error("The Linux system disk could not finish syncing.");
                } finally {
                    await pty.close();
                }
            }, request.type === "exec" && project === null);
        }
        port.postMessage({ type: "done", result });
    } catch (error) {
        port.postMessage({ type: "error", message: error.message || String(error) });
    } finally {
        signal.removeEventListener("abort", hangup);
        controller.abort();
        port.close();
    }
}
