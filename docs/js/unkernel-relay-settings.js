"use strict";

// Exercise the same Wisp v1 TCP path Unkernel uses. A WebSocket upgrade alone
// can succeed even when the endpoint speaks another protocol or has no egress.
function testUnkernelRelay(endpoint, signal, report) {
    return new Promise((resolve, reject) => {
        signal.throwIfAborted();
        const ws = new WebSocket(endpoint);
        ws.binaryType = "arraybuffer";
        let forwarding = false;
        let response = "";
        let timer;
        const cancel = () => finish(signal.reason);
        function finish(error, result) {
            clearTimeout(timer);
            signal.removeEventListener("abort", cancel);
            ws.onmessage = ws.onerror = ws.onclose = null;
            ws.close();
            if (error) reject(error);
            else resolve(result);
        }
        function disconnected() {
            const message = forwarding
                ? "Wisp answered, but no HTTP reply arrived from example.com. Check DNS and outbound TCP port 80 on the relay host."
                : "No Wisp handshake. Check the address, host process, allowed origin, browser permissions, and TLS certificate.";
            finish(new Error(message));
        }
        function send(type, payload) {
            const packet = new Uint8Array(5 + payload.length);
            packet[0] = type;
            packet[1] = 1; // Little-endian stream ID 1.
            packet.set(payload, 5);
            ws.send(packet);
        }
        timer = setTimeout(disconnected, 10000);
        signal.addEventListener("abort", cancel, { once: true });
        ws.onerror = ws.onclose = disconnected;
        ws.onmessage = ({ data }) => {
            if (!(data instanceof ArrayBuffer) || data.byteLength < 5) {
                finish(new Error("The endpoint replied with an invalid Wisp packet."));
                return;
            }
            const header = new DataView(data);
            const type = header.getUint8(0), id = header.getUint32(1, true);
            if (!forwarding) {
                if (type !== 3 || id !== 0 || data.byteLength !== 9 || !header.getUint32(5, true)) {
                    finish(new Error("The endpoint opened, but did not send a Wisp v1 greeting."));
                    return;
                }
                forwarding = true;
                clearTimeout(timer);
                timer = setTimeout(disconnected, 10000);
                report("Wisp connected. Waiting for an HTTP response from example.com…");
                const host = new TextEncoder().encode("example.com");
                const destination = new Uint8Array(3 + host.length);
                destination.set([1, 80, 0]); // TCP, port 80 (little endian).
                destination.set(host, 3);
                send(1, destination);
                send(2, new TextEncoder().encode("HEAD / HTTP/1.1\r\nHost: example.com\r\nConnection: close\r\n\r\n"));
            } else if (id === 1 && type === 4) {
                disconnected();
            } else if (id === 1 && type === 2) {
                const room = 1024 - response.length;
                response += new TextDecoder("ascii").decode(new Uint8Array(data, 5, Math.min(room, data.byteLength - 5)));
                if (!response.includes("\r\n") && response.length < 1024) return;
                const match = /^HTTP\/1\.[01] ([1-5]\d\d)(?: |\r\n)/.exec(response);
                if (match) finish(null, "Relay working. example.com returned HTTP " + match[1] + " through this endpoint.");
                else finish(new Error("Wisp connected, but the destination returned an unrecognized HTTP response."));
            }
        };
    });
}

(async () => {
    const form = document.getElementById("relay-form");
    const controls = document.getElementById("relay-controls");
    const address = document.getElementById("relay-address");
    const enabled = document.getElementById("relay-enabled");
    const test = document.getElementById("relay-test");
    const saveStatus = document.getElementById("relay-save-status");
    const result = document.getElementById("relay-result");
    document.getElementById("relay-origin").textContent = location.protocol === "file:" ? "a local file (file:// or null)" : location.origin;
    const report = message => { result.textContent = message; };
    let check;
    function clearTest() {
        check?.abort();
        check = undefined;
        test.disabled = false;
        result.textContent = "";
    }
    address.addEventListener("input", clearTest);
    window.addEventListener("pagehide", clearTest);
    test.onclick = async () => {
        clearTest();
        const controller = check = new AbortController();
        test.disabled = true;
        try {
            const endpoint = unkernelRelay.address(address.value);
            report("Contacting " + endpoint + "…");
            report(await testUnkernelRelay(endpoint, controller.signal, report));
        } catch (error) {
            if (!controller.signal.aborted) report(error.message);
        } finally {
            if (check === controller) { check = undefined; test.disabled = false; }
        }
    };

    try {
        const vfs = await window.vfsReady;
        const saved = await unkernelRelay.read(vfs);
        address.value = saved.url;
        enabled.checked = saved.enabled;
        controls.disabled = false;
        let pending = Promise.resolve();
        document.getElementById("relay-terminal").onclick = async event => {
            if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            if (await pending !== false) location.assign("build_unkernel-linux-bash.html");
        };
        function persist(changes) {
            saveStatus.textContent = "Saving…";
            pending = pending.then(() => unkernelRelay.save(vfs, changes)).then(() => {
                saveStatus.textContent = "Saved. Open a new Bash session to apply the setting.";
            }).catch(error => {
                saveStatus.textContent = "Could not save the relay setting. " + (error.message || error);
                return false;
            });
        }
        function saveAddress() {
            try {
                const url = unkernelRelay.address(address.value);
                address.value = url;
                persist({ url });
            } catch (error) { saveStatus.textContent = error.message; }
        }
        address.onchange = saveAddress;
        form.onsubmit = event => { event.preventDefault(); saveAddress(); };
        enabled.onchange = () => {
            if (!enabled.checked) { persist({ enabled: false }); return; }
            try {
                const url = unkernelRelay.address(address.value);
                persist({ enabled: true, url });
            } catch (error) { enabled.checked = false; saveStatus.textContent = error.message; }
        };
    } catch (error) {
        saveStatus.textContent = "Could not load workspace relay settings. " + error.message;
    }
})();
