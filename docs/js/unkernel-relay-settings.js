"use strict";

(async () => {
    const form = document.getElementById("relay-form");
    const controls = document.getElementById("relay-controls");
    const address = document.getElementById("relay-address");
    const activate = document.getElementById("relay-activate");
    const saveStatus = document.getElementById("relay-save-status");
    const result = document.getElementById("relay-result");
    document.getElementById("relay-origin").textContent = location.protocol === "file:" ? "a local file (file:// or null)" : location.origin;
    const report = message => { result.textContent = message; };
    let check;
    function clearTest() {
        check?.abort();
        check = undefined;
        activate.disabled = false;
        report("");
    }
    address.addEventListener("input", clearTest);
    window.addEventListener("pagehide", clearTest);

    try {
        const vfs = await window.vfsReady;
        const saved = await unkernelRelay.read(vfs);
        address.value = saved.url;
        if (saved.enabled) saveStatus.textContent = "Configured for new Bash sessions: " + saved.url;
        controls.disabled = false;
        let pendingSave;
        document.getElementById("relay-terminal").onclick = async event => {
            if (!pendingSave || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            try { await pendingSave; } catch { return; } // The form reports the storage error.
            location.assign("app_build_unkernel-linux-bash.html");
        };
        form.onsubmit = async event => {
            event.preventDefault();
            if (check) return;
            let endpoint;
            try { endpoint = unkernelRelay.address(address.value); }
            catch (error) { report(error.message); return; }

            const controller = check = new AbortController();
            const journal = globalThis.questJournal;
            const attempt = journal?.captureAttempt();
            activate.disabled = true;
            controls.disabled = true;
            address.value = endpoint;
            report("");
            saveStatus.textContent = "Saving relay settings…";
            try {
                pendingSave = unkernelRelay.save(vfs, { enabled: true, url: endpoint });
                await pendingSave;
                saveStatus.textContent = "Relay activated. Open a new Bash session to use " + endpoint;
            } catch (error) {
                saveStatus.textContent = "Could not activate the relay. " + error.message;
                clearTest();
                return;
            } finally {
                controls.disabled = false;
                pendingSave = undefined;
            }
            if (controller.signal.aborted) return;
            try {
                report("Testing the connection…");
                const message = await testUnkernelRelay(endpoint, controller.signal, report);
                if (!controller.signal.aborted) {
                    report(message);
                    void journal?.reportAttempt(attempt, "relay-tested", { endpoint });
                }
            } catch (error) {
                if (!controller.signal.aborted) report(error.message);
            } finally {
                if (check === controller) { check = undefined; activate.disabled = false; }
            }
        };
    } catch (error) {
        saveStatus.textContent = "Could not load workspace relay settings. " + error.message;
    }
})();
