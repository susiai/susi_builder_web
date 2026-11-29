"use strict";

const susiLinux = (() => {
    // A disk installation uses the same public HTTPS artifacts as the hosted terminal.
    const releaseURL = "https://susi.ai/linux-runtime/release.json";
    const assets = ["terminal-sdk.js", "unkernel.wasm", "debian.erofs"];
    const workspace = "/home/user/susi";
    const disk = "susi-unkernel-debian";
    const diskName = vfs => vfs.databaseName === "vfs" ? disk : disk + "-" + vfs.databaseName;
    const imageCachePrefix = "susi-linux-images-";
    const cacheName = imageCachePrefix + "releases-v1";
    let loadedSDK;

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
        const blob = await (await fetchReleaseFile(key, signal)).blob();
        if (!await verified(blob, spec)) throw new Error(name + " failed verification for " + release.tag + ".");
        await cache.put(key, new Response(blob));
        return blob;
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
            if (!support.ok) throw new Error("This browser cannot start Unkernel. " + support.problems.join(". "));
            const images = await Promise.allSettled(["unkernel.wasm", "debian.erofs"].map(name => asset(cache, release, name, signal)));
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
            // Switch the offline release only after all three files pass verification.
            await cache.put(releaseURL, Response.json(release));
            const keep = new Set([releaseURL, ...assets.map(name => assetKey(release, name))]);
            for (const request of await cache.keys()) {
                if (!keep.has(request.url)) await cache.delete(request);
            }
            return ready;
        } catch (error) {
            signal?.throwIfAborted();
            if (previous && (!release || assets.some(name => previous.files[name].sha256 !== release.files[name].sha256)
                || previous.tag !== release.tag)) return load(previous);
            throw new Error("Could not load Debian. Check the connection and reload Linux Terminal. " + error.message, { cause: error });
        }
    }

    async function sdk(script, digest) {
        if (loadedSDK?.digest !== digest) {
            const url = URL.createObjectURL(new Blob([script], { type: "text/javascript" }));
            try {
                await loadBuilderScript(url);
                loadedSDK = { digest, kernel: SusiUnkernelSDK };
            } finally {
                URL.revokeObjectURL(url);
            }
        }
        return loadedSDK.kernel;
    }

    function withDisk(operation, { wait = false, signal } = {}) {
        if (!navigator.locks) throw new Error("Persistent Linux storage requires Web Locks. Open Builder on HTTPS or localhost.");
        return navigator.locks.request(disk, wait ? { signal } : { ifAvailable: true }, lock => {
            if (!lock) throw new Error("Debian is in use. Wait for the Linux command to finish or exit the other terminal, then reload.");
            return operation();
        });
    }

    async function boot(vfs, { project, guard, signal, status = () => {} } = {}) {
        if (!globalThis.caches) throw new Error("Linux image storage requires a secure browser context (HTTPS or localhost).");
        if (project && (!project.startsWith("/") || project === "/" || vfs.fileSystem.resolvePath("/", project) !== project.replace(/\/$/, ""))) {
            throw new Error("Choose a project folder to run Linux.");
        }
        await vfs.checkRun(guard);
        if (vfs.wasReset || globalThis.isWorkspaceRecovering?.()) throw new Error("The workspace was reset. Reload Linux Terminal.");
        status("Checking the current Linux release…");
        const { release, kernel, wasm, distro } = await prepare(signal, status);
        signal?.throwIfAborted();
        await vfs.checkRun(guard);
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
                worker: true, cpus: 1, kernel: await wasm.arrayBuffer(), mounts, signal,
                distro: { kind: "blob", image: distro, identity: release.files["debian.erofs"].sha256 },
                disks: [systemDisk],
                // Agent sessions can fetch Debian packages. General-purpose proxy access belongs to the interactive shell.
                net: {
                    kind: "net",
                    backend: {
                        kind: "wisp",
                        servers: project ? [] : "wss://wisp.unkernel.dev:6680/",
                        routes: { "deb.debian.org": { fullResponseFrom: "https://mirrors.sdu.edu.cn" } }
                    }
                },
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

    async function run(vfs, project, command, { guard, signal, status = () => {} } = {}) {
        if (!project || !isVfsPreviewFolder(project) || project === "/" || project.startsWith("/.webstation/")) {
            throw new Error("Choose a project folder to run Linux.");
        }
        const deadline = AbortSignal.timeout(120000);
        const lifetime = signal ? AbortSignal.any([signal, deadline]) : deadline;
        status("Waiting for the Debian system disk. If Linux Terminal is open, type exit there to release it.");
        return withDisk(async () => {
            const vm = await boot(vfs, { project, guard: guard && { ...guard, signal: lifetime }, signal: lifetime, status });
            try {
                await vfs.checkRun(guard);
                status("Running Linux command…");
                return await execute(vm, command, lifetime);
            } finally {
                await vm.stop();
            }
        }, { wait: true, signal: lifetime });
    }

    function reset(vfs) {
        // Builder keeps the v1 IndexedDB backend across runtime upgrades.
        return new Promise((resolve, reject) => {
            const request = indexedDB.deleteDatabase("kwdisk:" + diskName(vfs) + "-v1");
            request.onsuccess = resolve;
            request.onerror = () => reject(request.error);
        });
    }

    return { workspace, boot, run, execute, withDisk, clearStorage, reset };
})();
