"use strict";

const susiLinux = (() => {
    // A disk installation uses the same public HTTPS artifacts as the hosted terminal.
    const releaseURL = "https://susi.ai/linux-runtime/release.json";
    const compatKernel = "unkernel-asyncify.wasm";
    const assets = ["terminal-sdk.js", "unkernel.wasm", compatKernel, "debian.erofs"];
    const workspace = "/home/user/susi";
    const disk = "susi-unkernel-debian";
    const diskName = vfs => vfs.databaseName === "vfs" ? disk : disk + "-" + vfs.databaseName;
    const imageCachePrefix = "susi-linux-images-";
    const cacheName = imageCachePrefix + "releases-v1";
    let loadedSDK;
    class BrowserSupportError extends Error {}

    // Workspace has invalidated the VFS. Wait for the terminal worker's final writes
    // under the same lock it holds for its session, then remove the databases themselves.
    async function clearStorage(deleteDatabase) {
        const remove = async () => {
            const prefix = "kwdisk:" + disk + "-";
            const disks = new Set([prefix + "v1"]);
            if (indexedDB.databases) {
                for (const { name } of await indexedDB.databases()) {
                    if (name?.startsWith(prefix)) disks.add(name);
                }
            }
            for (const name of disks) await deleteDatabase(name);
            if (globalThis.caches) {
                for (const name of await caches.keys()) {
                    if (name.startsWith(imageCachePrefix)) await caches.delete(name);
                }
            }
        };
        yieldDisk();
        if (!navigator.locks) return remove();
        let entered = false;
        try {
            return await navigator.locks.request(disk, () => {
                entered = true;
                return remove();
            });
        } catch (error) {
            // A browser that denies Web Locks cannot have an interactive Linux disk in use.
            if (entered || error.name !== "SecurityError") throw error;
            return remove();
        }
    }

    async function fetchReleaseFile(url, signal) {
        const response = await fetch(url, { mode: "cors", credentials: "omit", cache: "no-store", signal });
        if (!response.ok) throw new Error("HTTP " + response.status + " for " + url);
        return response;
    }

    function checkRelease(release) {
        if (!/^v[\w.-]+$/.test(release?.tag) || !assets.every(name => {
            const spec = release.files?.[name];
            if (name === compatKernel && spec === undefined) return true; // Releases cached before Asyncify.
            return Number.isSafeInteger(spec?.size) && spec.size > 0 && /^[a-f0-9]{64}$/.test(spec.sha256);
        })) throw new Error("Invalid Linux release information.");
        return release;
    }

    async function verified(blob, spec) {
        if (blob.size !== spec.size) return false;
        const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", await blob.arrayBuffer()));
        return Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("") === spec.sha256;
    }

    function assetKey(release, name) {
        const url = new URL(release.tag + "/" + name, releaseURL);
        // Include the digest in the cache key so a rebuilt SDK for the same upstream tag is distinct.
        return url.href + "?sha256=" + release.files[name].sha256;
    }

    async function asset(cache, release, name, signal) {
        const spec = release.files[name];
        const key = assetKey(release, name);
        const cached = await cache.match(key);
        if (cached) {
            const blob = await cached.blob();
            if (await verified(blob, spec)) return blob;
            await cache.delete(key);
        }
        const local = globalThis.susiLinuxFileRelease;
        let blob;
        if (local?.release.files[name]?.sha256 === spec.sha256 && local.gzip[name]) {
            const raw = atob(local.gzip[name]);
            const packed = new Uint8Array(raw.length);
            for (let i = 0; i < raw.length; i++) packed[i] = raw.charCodeAt(i);
            blob = await new Response(new Blob([packed]).stream().pipeThrough(new DecompressionStream("gzip"))).blob();
        } else {
            blob = await (await fetchReleaseFile(key, signal)).blob();
        }
        if (!await verified(blob, spec)) throw new Error(name + " failed verification for " + release.tag + ".");
        await cache.put(key, new Response(blob));
        return blob;
    }

    async function fileCompatibilityRelease() {
        // A local build can run before its matching Pages release is published.
        if (location.protocol !== "file:") return;
        const path = "../linux-runtime/compatibility.js";
        try {
            if (typeof document === "undefined") importScripts(path);
            else await loadBuilderScript(path);
        } catch { return; } // Plain checkouts normally use the published release.
        const release = globalThis.susiLinuxFileRelease?.release;
        if (release?.files[compatKernel]) return checkRelease(release);
    }

    async function prepare(signal, status) {
        const cache = await caches.open(cacheName);
        const saved = await cache.match(releaseURL);
        let previous;
        if (saved) {
            try { previous = checkRelease(await saved.json()); }
            catch { await cache.delete(releaseURL); }
        }
        async function load(release) {
            status("Loading Unkernel " + release.tag + " and Debian…");
            const script = await asset(cache, release, "terminal-sdk.js", signal);
            const kernel = await sdk(script, release.files["terminal-sdk.js"].sha256);
            const support = await kernel.checkSupport();
            let name = "unkernel.wasm";
            if (!support.ok) {
                // A module with two memories. The compatibility kernel keeps its task stacks outside guest RAM.
                const multiMemory = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 5, 5, 2, 0, 0, 0, 0]);
                if (!support.wasm || !support.bigint || support.jspi) {
                    throw new BrowserSupportError("This browser cannot start Debian. " + support.problems.join(". "));
                }
                if (!WebAssembly.validate(multiMemory)) {
                    throw new BrowserSupportError("Debian needs a browser with WebAssembly JSPI or multi-memory.");
                }
                if (!release.files[compatKernel]) {
                    const alternate = previous?.files[compatKernel] ? previous : await fileCompatibilityRelease();
                    if (alternate) return load(alternate);
                    throw new BrowserSupportError("This Debian release has no compatibility kernel for browsers without JSPI.");
                }
                name = compatKernel;
                status("Loading the Debian compatibility kernel for this browser…");
            }
            const images = await Promise.allSettled([name, "debian.erofs"].map(name => asset(cache, release, name, signal)));
            signal?.throwIfAborted();
            const failure = images.find(result => result.status === "rejected");
            if (failure) throw failure.reason;
            return { release, kernel, wasm: images[0].value, distro: images[1].value };
        }
        let release;
        try {
            const timeout = AbortSignal.timeout(15000);
            const lookup = signal ? AbortSignal.any([signal, timeout]) : timeout;
            release = checkRelease(await (await fetchReleaseFile(releaseURL, lookup)).json());
            const ready = await load(release);
            release = ready.release;
            // Keep either kernel if it has already been verified for this release.
            await cache.put(releaseURL, Response.json(release));
            const keep = new Set([releaseURL, ...assets.filter(name => release.files[name]).map(name => assetKey(release, name))]);
            for (const request of await cache.keys()) {
                if (!keep.has(request.url)) await cache.delete(request);
            }
            return ready;
        } catch (error) {
            signal?.throwIfAborted();
            if (previous && (!release || assets.some(name => previous.files[name]?.sha256 !== release.files[name]?.sha256)
                || previous.tag !== release.tag)) return load(previous);
            if (error instanceof BrowserSupportError) throw error;
            throw new Error("Could not load Debian. Check the connection and try again. " + error.message, { cause: error });
        }
    }

    async function sdk(script, digest) {
        if (loadedSDK?.digest !== digest) {
            const url = URL.createObjectURL(new Blob([script], { type: "text/javascript" }));
            try {
                if (typeof document === "undefined") importScripts(url);
                else await loadBuilderScript(url);
                loadedSDK = { digest, kernel: SusiUnkernelSDK };
            } finally {
                URL.revokeObjectURL(url);
            }
        }
        return loadedSDK.kernel;
    }

    function withDisk(operation, signal) {
        if (!navigator.locks) throw new Error("Persistent Linux storage requires Web Locks. Open Builder on HTTPS or localhost.");
        return navigator.locks.request(disk, { signal }, operation);
    }

    async function boot(vfs, { project, guard, signal, relay, status = () => {} } = {}) {
        if (!globalThis.caches) throw new Error("Linux image storage requires a secure browser context (HTTPS or localhost).");
        if (project && (!project.startsWith("/") || project === "/" || vfs.fileSystem.resolvePath("/", project) !== project.replace(/\/$/, ""))) {
            throw new Error("Choose a project folder to run Linux.");
        }
        await vfs.checkRun(guard, project);
        if (vfs.wasReset || globalThis.isWorkspaceRecovering?.()) throw new Error("The workspace was reset. Reload Linux Terminal.");
        status("Checking the current Linux release…");
        const { release, kernel, wasm, distro } = await prepare(signal, status);
        signal?.throwIfAborted();
        await vfs.checkRun(guard, project);
        let changes;
        try { changes = new BroadcastChannel("susi-linux-files:" + vfs.databaseName); }
        catch { /* Explorer also refreshes on focus when cross-tab messages are unavailable. */ }
        const options = { guard, signal, changed() {
            // A committed append must still succeed if the tab closes its notification channel.
            try { changes?.postMessage("change"); }
            catch (error) { console.warn("Linux file notification:", error); }
        } };
        const mounts = { [workspace]: createSusiFs(vfs, project || "/", options) };
        const systemDisk = { kind: "data", template: "bundled", backend: "idb", name: diskName(vfs) };
        let vm;
        let persistenceError;
        try {
            if (!project) {
                await vfs.fileSystem.mkdir("/bin", { recursive: true });
                mounts["/home/user/.local/bin"] = createSusiFs(vfs, "/bin", options);
            }
            status("Starting Linux and mounting the workspace…");
            vm = await kernel.createKernel({
                worker: typeof document !== "undefined", cpus: 1, kernel: await wasm.arrayBuffer(), mounts, signal,
                distro: { kind: "blob", image: distro, identity: release.files["debian.erofs"].sha256 },
                disks: [systemDisk],
                net: { kind: "net", backend: unkernelRelay.backend(project, relay) },
                log: message => {
                    console.info("[Unkernel]", message);
                    if (message.includes("not attached persistently")) persistenceError = message;
                },
                onDiskError: (_index, error) => status("Linux disk error: " + error)
            });
            if (persistenceError) throw new Error(persistenceError);
            // Every spawn/exec waits for the mount table. The guest supplies HOME and PATH.
            const stopOnReset = () => { void vm.stop({ reason: "The SUSI workspace was reset" }); };
            vfs.addEventListener("reset", stopOnReset, { once: true });
            vm.exited.finally(() => {
                changes?.close();
                vfs.removeEventListener("reset", stopOnReset);
            });
            if (vfs.wasReset) {
                stopOnReset();
                throw new Error("The SUSI workspace was reset. Reload this page.");
            }
            return vm;
        } catch (error) {
            if (vm) await vm.stop();
            changes?.close();
            throw error;
        }
    }

    async function execute(vm, command, signal) {
        const result = await vm.exec("/bin/bash", ["-c", command], {
            cwd: workspace, signal, maxBuffer: 65536
        });
        if (!await vm.sync()) throw new Error("The Linux command finished, but the system disk could not be synced.");
        return { stdout: result.stdout, stderr: result.stderr, exit_code: result.exitCode, signal: result.signal };
    }

    // One writer owns the persistent disk. The host keeps that lock from boot through
    // the final sync. A different mount or agent write fence must get a fresh guest.
    let current;
    let handoff;

    function yieldDisk() {
        try {
            if (!handoff) {
                handoff = new BroadcastChannel(disk + "-handoff");
                handoff.onmessage = () => retire(current);
            }
            handoff.postMessage("waiting");
        } catch { /* Some local-file contexts only share Web Locks. */ }
    }

    function retire(entry, force = false) {
        if (!entry) return;
        entry.retiring = true;
        if (force || !entry.users) {
            entry.stopping = true;
            entry.stop.resolve();
            if (!entry.vm) entry.controller.abort();
        }
    }

    function start(vfs, project, guard, key, relay) {
        const entry = { key, relay, users: 0, waiters: 0, ready: Promise.withResolvers(), stop: Promise.withResolvers(),
            controller: new AbortController(), listeners: new Set() };
        current = entry;
        const signal = entry.controller.signal;
        const permission = guard && { ...guard, signal };
        // The kernel survives multiple commands, each with a different reply port.
        // A committed write belongs to one review, even for overlapping commands.
        if (permission?.onFileChanges) {
            entry.reports = new Set();
            permission.onFileChanges = batch => entry.reports.values().next().value?.(batch);
        }
        const status = message => {
            entry.message = message;
            for (const listener of entry.listeners) listener(message);
        };
        const reset = () => retire(entry, true);
        vfs.addEventListener("reset", reset, { once: true });
        yieldDisk();
        status("Waiting for the Debian disk. Exit any active shell using a different workspace or permission scope.");
        entry.done = withDisk(async () => {
            const vm = entry.vm = await boot(vfs, { project, guard: permission, signal, status, relay });
            try {
                signal.throwIfAborted();
                entry.ready.resolve(vm);
                const stopping = await Promise.race([vm.exited.then(() => false), entry.stop.promise.then(() => true)]);
                entry.stopping = true;
                if (stopping && !vfs.wasReset) await vm.sync();
            } finally {
                await vm.stop();
            }
        }, signal).catch(error => {
            entry.stopping = true;
            entry.ready.reject(error);
            if (entry.vm && !signal.aborted) console.warn("Linux shutdown:", error);
        }).finally(() => {
            clearInterval(entry.poll);
            vfs.removeEventListener("reset", reset);
            if (current === entry) current = undefined;
        });
        // A legacy tab or an opaque file origin may queue for the lock without
        // delivering a broadcast. Give it the disk as soon as our last shell exits.
        if (permission || navigator.locks.query) {
            entry.poll = setInterval(async () => {
                if (entry.users || !entry.vm || entry.retiring) return;
                // A tab may disappear between tool calls, before it can finish its run.
                if (permission) {
                    try { await vfs.checkRun(permission, project); }
                    catch { retire(entry); return; }
                }
                try {
                    const locks = await navigator.locks.query?.();
                    if (locks?.pending.some(lock => lock.name === disk)) retire(entry);
                } catch { /* The broadcast still handles normal handoffs. */ }
            }, 2000);
        }
        return entry;
    }

    function untilAborted(promise, signal) {
        signal.throwIfAborted();
        return new Promise((resolve, reject) => {
            const cancel = () => reject(signal.reason);
            signal.addEventListener("abort", cancel, { once: true });
            promise.then(resolve, reject).finally(() => signal.removeEventListener("abort", cancel));
        });
    }

    function scopeKey(vfs, project, guard) {
        return JSON.stringify([vfs.databaseName, project, guard?.path, guard?.owner, guard?.runId, guard?.robotId, guard?.stopVersion, guard?.reviewId]);
    }

    async function finishRun(vfs, project, guard) {
        if (!project || !guard || current?.key !== scopeKey(vfs, project, guard)) return;
        const entry = current;
        retire(entry);
        await entry.done;
    }

    async function use(vfs, project, guard, signal, status, operation, joinShell = false) {
        if (!navigator.locks) throw new Error("Linux requires Web Locks in this browser.");
        if (project !== null && (!isVfsPreviewFolder(project) || project === "/" || project.startsWith("/.webstation/"))) {
            throw new Error("Choose a project folder to run Linux.");
        }
        await vfs.checkRun(guard, project);
        const key = scopeKey(vfs, project, guard);
        // Console chat belongs to the open shell even after the preference changes.
        let relay = null;
        if (!project) {
            relay = joinShell && current?.key === key && current.users
                ? current.relay : await unkernelRelay.configuredServer(vfs);
        }
        signal.throwIfAborted();
        while (current && (current.key !== key || current.relay !== relay || current.stopping)) {
            const old = current;
            status("Waiting for the Debian disk. Exit other active shells to switch the project, permissions, or relay.");
            signal.throwIfAborted();
            old.waiters++;
            try {
                if (!old.users) retire(old);
                await untilAborted(old.done, signal);
            } finally { old.waiters--; }
        }
        if (vfs.wasReset) throw new Error("The workspace was reset. Reload Builder.");
        const entry = current || start(vfs, project, guard, key, relay);
        entry.users++;
        entry.listeners.add(status);
        entry.reports?.add(guard.onFileChanges);
        try {
            if (entry.message && !entry.vm) status(entry.message);
            const vm = await untilAborted(entry.ready.promise, signal);
            await vfs.checkRun(guard, project);
            signal.throwIfAborted();
            return await operation(vm, entry.relay);
        } finally {
            entry.listeners.delete(status);
            entry.reports?.delete(guard.onFileChanges);
            entry.users--;
            if (!entry.users && (!entry.vm || entry.retiring || entry.waiters)) retire(entry);
        }
    }

    async function resetDisk(vfs, signal) {
        if (current?.users) throw new Error("Exit the other Linux shell or finish the running command before resetting Debian.");
        const previous = current;
        retire(previous);
        await previous?.done;
        yieldDisk();
        return withDisk(() => reset(vfs), signal);
    }

    function closeHost() { retire(current, true); }

    function reset(vfs) {
        // Builder keeps the v1 IndexedDB backend across runtime upgrades.
        return new Promise((resolve, reject) => {
            const request = indexedDB.deleteDatabase("kwdisk:" + diskName(vfs) + "-v1");
            request.onsuccess = resolve;
            request.onerror = () => reject(request.error);
        });
    }

    return { workspace, use, execute, clearStorage, resetDisk, finishRun, closeHost };
})();
