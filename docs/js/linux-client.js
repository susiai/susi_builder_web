"use strict";

const susiLinuxClient = (() => {
    // Pages stamps the same worker revision into this client and navigation-frame.js.
    const workerURL = new URL("linux-worker.js?host=relay-v1", document.currentScript.src);
    let host;
    let lifetime = new AbortController();

    function connect() {
        return host ??= new Promise(resolve => {
            let worker;
            try { worker = new SharedWorker(workerURL, { extendedLifetime: true }); }
            catch { resolve(null); return; }
            // A missing or blocked worker (including opaque file origins) can
            // fall back before any command or disk operation has been submitted.
            const fallback = () => { clearTimeout(timer); worker.port.close(); resolve(null); };
            const timer = setTimeout(fallback, 15000);
            worker.onerror = fallback;
            worker.port.onmessage = ({ data }) => {
                if (data !== "ready") { fallback(); return; }
                clearTimeout(timer);
                worker.onerror = () => {
                    lifetime.abort(new Error("The Linux host stopped. Try again."));
                    lifetime = new AbortController();
                    host = undefined;
                };
                resolve(worker);
            };
            worker.port.postMessage("initialize");
        });
    }

    window.addEventListener("pagehide", () => {
        lifetime.abort();
        if (typeof susiLinux !== "undefined") susiLinux.closeHost();
        host?.then(worker => worker?.port.close());
        lifetime = new AbortController();
        host = undefined;
    });

    async function request(vfs, data, { signal, status = () => {}, onOpen, onFileChanges } = {}) {
        const signals = [lifetime.signal];
        if (signal) signals.push(signal);
        if (data.type === "exec") signals.push(AbortSignal.timeout(120000));
        const reset = new AbortController();
        const cancel = () => reset.abort(new Error("The workspace was reset. Reload Builder."));
        vfs.addEventListener("reset", cancel, { once: true });
        const active = AbortSignal.any([...signals, reset.signal]);
        try {
            active.throwIfAborted();
            if (vfs.wasReset || globalThis.isWorkspaceRecovering?.()) throw new Error("The workspace was reset. Reload Builder.");
            if (data.type !== "finish") await vfs.checkRun(data.guard, data.project);
            const worker = await connect();
            if (!worker) await loadBuilderScripts("workspace-config-store.js", "unkernel-relay.js", "susi-unkernel-fs.js", "linux-runtime.js", "linux-host.js");
            active.throwIfAborted();
            const { guard } = data;
            const packet = { ...data, databaseName: vfs.databaseName,
                guard: guard && { path: guard.path, owner: guard.owner, runId: guard.runId, robotId: guard.robotId,
                    stopVersion: guard.stopVersion, reviewId: guard.reviewId } };
            const dispatch = () => new Promise((resolve, reject) => {
                active.throwIfAborted();
                const { port1: client, port2: server } = new MessageChannel();
                const send = (type, fields) => client.postMessage({ type, ...fields });
                let abortTimer;
                function finish() {
                    clearTimeout(abortTimer);
                    active.removeEventListener("abort", abort);
                    client.close();
                }
                function abort() {
                    send("cancel");
                    // Let the host release the PTY/command lease before reset or a retry.
                    abortTimer = setTimeout(() => { finish(); reject(active.reason); }, 3000);
                }
                function fail(error) {
                    send("cancel");
                    finish();
                    reject(error);
                }
                active.addEventListener("abort", abort, { once: true });
                client.onmessageerror = () => fail(new Error("Could not read the Linux host response."));
                client.onmessage = ({ data: reply }) => {
                    switch (reply.type) {
                        case "status": if (!active.aborted) status(reply.message); break;
                        case "fileChanges": onFileChanges?.(reply.batch); break;
                        case "open":
                            if (active.aborted) void reply.output.cancel();
                            else {
                                try { onOpen(reply, send); }
                                catch (error) { fail(error); }
                            }
                            break;
                        case "done": finish(); active.aborted ? reject(active.reason) : resolve(reply.result); break;
                        case "error": finish(); reject(active.aborted ? active.reason : new Error(reply.message)); break;
                    }
                };
                try {
                    if (worker) worker.port.postMessage(packet, [server]);
                    else void serveLinuxRequest(server, packet, () => vfs);
                } catch (error) {
                    server.close();
                    finish();
                    reject(error);
                }
            });
            if (!worker || !navigator.locks) return await dispatch();
            packet.clientLock = "susi-linux-client-" + crypto.randomUUID();
            return await navigator.locks.request(packet.clientLock, { signal: active }, dispatch);
        } finally {
            vfs.removeEventListener("reset", cancel);
        }
    }

    return {
        shell: (vfs, cols, rows, options) => request(vfs, { type: "shell", project: null, cols, rows }, options),
        execute: (vfs, command, options) => request(vfs, { type: "exec", project: null, command }, options),
        run(vfs, project, command, { guard, ...options } = {}) {
            if (!isVfsPreviewFolder(project) || project === "/" || project.startsWith("/.webstation/")) {
                throw new Error("Choose a project folder to run Linux.");
            }
            return request(vfs, { type: "exec", project, guard, command }, options);
        },
        finishRun: (vfs, project, guard) => request(vfs, { type: "finish", project, guard }),
        reset: (vfs, options) => request(vfs, { type: "reset" }, options)
    };
})();
