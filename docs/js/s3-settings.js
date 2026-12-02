"use strict";

(async () => {
    const byId = id => document.getElementById("s3-" + id);
    const form = byId("form"), fields = form.elements;
    let api, mounts = [], editing, busy = false;

    function paths() {
        const root = "/mnt/" + (fields.bucket.value.trim() || "<bucket>") + "/";
        byId("path").textContent = root;
        byId("linux").textContent = "~/susi" + root;
    }
    function edit(row) {
        editing = row;
        form.reset();
        if (row) for (const key of ["bucket", "endpoint", "region", "accessKey", "secret"]) fields[key].value = row[key];
        byId("cancel").hidden = !row;
        document.getElementById("mount-title").textContent = row ? "Edit mount" : "Add a mount";
        paths();
    }
    function render() {
        const list = byId("mounts");
        list.replaceChildren();
        byId("empty").textContent = mounts.length ? "" : "No buckets mounted.";
        for (const row of mounts) {
            const item = document.createElement("li"), title = document.createElement("strong");
            const server = document.createElement("p"), actions = document.createElement("div");
            title.textContent = "/mnt/" + row.bucket + "/";
            server.textContent = row.endpoint;
            actions.className = "workspace-actions";
            for (const [label, action] of [["Edit", () => { edit(row); fields.endpoint.focus(); }],
                ["Unmount", () => run(async () => {
                    mounts = await api.configure(row, null);
                    if (editing?.id === row.id) edit();
                    render();
                    return "Unmounted " + row.bucket + ". Files remain on the server.";
                })]]) {
                const button = document.createElement("button");
                button.type = "button";
                button.textContent = label;
                button.setAttribute("aria-label", label + " " + row.bucket);
                button.onclick = () => { if (!busy) action(); };
                actions.append(button);
            }
            item.append(title, server, actions);
            list.append(item);
        }
    }
    async function run(action) {
        if (busy) return;
        busy = true;
        byId("controls").disabled = true;
        byId("status").textContent = "Working…";
        try { byId("status").textContent = await action(); }
        catch (error) {
            byId("status").textContent = error.message || String(error);
            if (api && error.code === "ESTALE") { mounts = await api.list(); edit(); render(); }
        } finally { byId("controls").disabled = !api; busy = false; }
    }
    const values = () => Object.fromEntries(new FormData(form));
    fields.bucket.oninput = paths;
    byId("cancel").onclick = () => { edit(); byId("status").textContent = ""; };
    byId("test").onclick = () => {
        if (!form.reportValidity()) return;
        const config = values();
        run(async () => { await api.test(config); return "Connected to " + config.bucket + ". Bucket listing succeeded."; });
    };
    form.onsubmit = event => {
        event.preventDefault();
        const config = values();
        run(async () => {
            mounts = await api.configure(editing, config);
            edit();
            render();
            return "Mounted at /mnt/" + config.bucket.trim() + "/.";
        });
    };
    await run(async () => {
        api = (await globalThis.vfsReady).s3Mounts;
        mounts = await api.list();
        render();
        return "";
    });
})();
