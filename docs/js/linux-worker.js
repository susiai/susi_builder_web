"use strict";

// A connected Builder page can hold the host alive through navigation. Connecting
// alone opens no database, fetches no release and starts no kernel.
const connections = new Map();
async function database(name) {
    if (!connections.has(name)) {
        const opening = VirtualFileSystem.open({ databaseName: name, existingOnly: true }).then(vfs => {
            if (!vfs) throw new Error("Open the Builder workspace before starting Linux.");
            vfs.addEventListener("reset", () => {
                connections.delete(name);
                vfs.close();
            }, { once: true });
            return vfs;
        }).catch(error => { connections.delete(name); throw error; });
        connections.set(name, opening);
    }
    return connections.get(name);
}

onconnect = ({ ports: [client] }) => {
    client.onmessage = ({ data, ports: [port] }) => {
        if (data === "initialize") {
            try {
                if (typeof serveLinuxRequest === "undefined") {
                    const dependencies = ["vfs.js", "vfs-projects.js", "workspace-config-store.js", "unkernel-relay.js", "susi-unkernel-fs.js", "linux-runtime.js", "linux-host.js"];
                    importScripts(...dependencies.map(path => path + self.location.search));
                }
                client.postMessage("ready");
            } catch { client.postMessage("unavailable"); }
        } else if (port) {
            void serveLinuxRequest(port, data, database);
        }
    };
};
