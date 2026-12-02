"use strict";

const unkernelRelay = (() => {
    const localhost = "ws://127.0.0.1:6680/";
    const publicRelay = "wss://wisp.unkernel.dev:6680/";

    function address(value) {
        let url;
        try { url = new URL(value); } catch { /* Report the expected format below. */ }
        if (!url || !["ws:", "wss:"].includes(url.protocol) || !url.hostname || url.username || url.password || url.href.includes("#")) {
            throw new Error("Enter a ws:// or wss:// address with a host and optional port or path.");
        }
        return url.href;
    }

    async function read(vfs) {
        const { unkernelRelay: saved } = await new WorkspaceConfigStore(vfs).read();
        const url = saved?.url ?? localhost;
        // Earlier bundled relays printed one of these two token formats on loopback.
        const previousLocalAddress = /^(wss?:\/\/127\.0\.0\.1(?::\d+)?\/)file\/(?:[a-f0-9]{32}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})\/$/;
        return { enabled: saved?.enabled === true, url: typeof url === "string" ? url.replace(previousLocalAddress, "$1") : url };
    }

    async function save(vfs, changes) {
        await new WorkspaceConfigStore(vfs).update(config => ({
            ...config, unkernelRelay: { ...config.unkernelRelay, ...changes }
        }));
    }

    async function configuredServer(vfs) {
        const settings = await read(vfs);
        return settings.enabled ? address(settings.url) : null;
    }

    function backend(project, relay) {
        if (!project && relay) return { kind: "wisp", servers: relay };
        return {
            kind: "wisp",
            servers: project ? [] : publicRelay,
            routes: { "deb.debian.org": { fullResponseFrom: "https://mirrors.sdu.edu.cn" } }
        };
    }

    return { localhost, address, read, save, configuredServer, backend };
})();
