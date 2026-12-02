"use strict";

// Exercise the configuration form and its Wisp probe without contacting an external site.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");

async function page(data = {}, url = "https://susi.ai/") {
    const elements = new Map();
    const sockets = [];
    const vfs = {
        getasync: async () => JSON.stringify(data),
        async update(_, change) {
            const source = change(JSON.stringify(data));
            data = JSON.parse(source);
            return source;
        }
    };
    function element(id) {
        if (!elements.has(id)) elements.set(id, new EventTarget());
        return elements.get(id);
    }
    class Socket {
        constructor(url) { this.url = url; this.sent = []; sockets.push(this); }
        send(bytes) { this.sent.push(Buffer.from(bytes)); }
        close() { this.closed = true; }
        reply(type, stream, bytes) {
            const packet = new Uint8Array(5 + bytes.length);
            packet[0] = type;
            new DataView(packet.buffer).setUint32(1, stream, true);
            packet.set(bytes, 5);
            this.onmessage({ data: packet.buffer });
        }
    }
    const window = Object.assign(new EventTarget(), { vfsReady: Promise.resolve(vfs) });
    const context = vm.createContext({ window, document: { getElementById: element }, location: new URL(url),
        URL, ArrayBuffer, DataView, TextEncoder, TextDecoder, AbortController, WebSocket: Socket, setTimeout, clearTimeout });
    for (const name of ["workspace-config-store", "unkernel-relay", "unkernel-relay-probe", "unkernel-relay-settings"]) {
        await vm.runInContext(fs.readFileSync(path.join(__dirname, "../docs/js", name + ".js"), "utf8"), context);
    }
    const activate = () => element("relay-form").onsubmit(new Event("submit", { cancelable: true }));
    return { element, sockets, vfs, activate, config: () => data, relay: vm.runInContext("unkernelRelay", context) };
}

test("activates a custom address on submit and verifies outgoing TCP and HTTP", async () => {
    const p = await page({ unrelated: 42 });
    const address = p.element("relay-address");
    assert.equal(address.value, "ws://127.0.0.1:6680/");
    address.value = "wss://other.example:7443/wisp/";
    address.dispatchEvent(new Event("input"));
    assert.equal(await p.relay.configuredServer(p.vfs), null);
    const checking = p.activate();
    await new Promise(setImmediate);
    assert.equal(await p.relay.configuredServer(p.vfs), address.value);
    assert.equal(p.config().unrelated, 42);
    const [socket] = p.sockets;
    assert.equal(socket.url, address.value);
    socket.reply(3, 0, [8, 0, 0, 0]);
    const [connect, request] = socket.sent;
    assert.deepEqual([...connect.subarray(0, 8)], [1, 1, 0, 0, 0, 1, 80, 0]);
    assert.equal(connect.toString("utf8", 8), "example.com");
    assert.match(request.toString("utf8", 5), /^HEAD \/ HTTP\/1.1\r\nHost: example\.com/);
    socket.reply(2, 1, Buffer.from("HTTP/1."));
    socket.reply(2, 1, Buffer.from("1 200 OK\r\n"));
    await checking;
    assert.match(p.element("relay-result").textContent, /HTTP 200/);
    assert.ok(socket.closed);
    const reopened = await page(p.config());
    assert.equal(reopened.element("relay-address").value, address.value);
    assert.equal(await reopened.relay.configuredServer(reopened.vfs), address.value);
});

test("reports a wrong protocol separately from an outbound failure and cancels stale checks", async () => {
    const p = await page();
    const result = p.element("relay-result");
    let checking = p.activate();
    await new Promise(setImmediate);
    p.sockets.at(-1).reply(2, 0, []);
    await checking;
    assert.match(result.textContent, /greeting/);
    checking = p.activate();
    await new Promise(setImmediate);
    p.sockets.at(-1).reply(3, 0, [8, 0, 0, 0]);
    p.sockets.at(-1).reply(4, 1, [0x44]);
    await checking;
    assert.match(result.textContent, /Wisp answered/);
    checking = p.activate();
    await new Promise(setImmediate);
    p.element("relay-address").dispatchEvent(new Event("input"));
    await checking;
    assert.equal(result.textContent, "");
    assert.ok(p.sockets.at(-1).closed);
});

test("activation from a file page persists even if the relay is offline", async () => {
    const p = await page({}, "file:///Builder/configuration_unkernel.html");
    const checking = p.activate();
    await new Promise(setImmediate);
    p.sockets[0].onerror();
    await checking;
    assert.match(p.element("relay-result").textContent, /No Wisp handshake/);
    assert.equal(await p.relay.configuredServer(p.vfs), "ws://127.0.0.1:6680/");
    assert.equal(p.element("relay-activate").disabled, false);
});

test("invalid input and failed saves retain the previous relay and skip the test", async () => {
    const saved = "ws://localhost:7000/";
    const p = await page({ unkernelRelay: { url: saved, enabled: true } });
    p.element("relay-address").value = "https://example.com";
    await p.activate();
    assert.match(p.element("relay-result").textContent, /Enter a ws/);
    p.element("relay-address").value = "wss://example.com/";
    p.vfs.update = async () => { throw new Error("Disk full"); };
    await p.activate();
    assert.match(p.element("relay-save-status").textContent, /Disk full/);
    assert.equal(await p.relay.configuredServer(p.vfs), saved);
    assert.equal(p.sockets.length, 0);
    assert.equal(p.element("relay-controls").disabled, false);
});

test("only an enabled interactive relay handles Debian repository traffic over Wisp", async () => {
    const p = await page();
    const custom = "ws://127.0.0.1:6680/";
    const publicServer = "wss://wisp.unkernel.dev:6680/";
    for (const endpoint of [custom, publicServer]) {
        const selected = p.relay.backend(null, endpoint);
        assert.equal(selected.servers, endpoint);
        assert.equal(selected.routes, undefined);
    }
    const defaultShell = p.relay.backend(null, null);
    assert.equal(defaultShell.servers, publicServer);
    const project = p.relay.backend("/project/", custom);
    assert.equal(project.servers.length, 0);
    for (const mode of [defaultShell, project]) {
        assert.deepEqual(Object.keys(mode.routes), ["deb.debian.org"]);
        assert.equal(mode.routes["deb.debian.org"].fullResponseFrom, "https://mirrors.sdu.edu.cn");
    }
});

test("previously saved local relay addresses use the same port and scheme at the root", async () => {
    for (const [base, token] of [
        ["ws://127.0.0.1:6680/", "a".repeat(32)],
        ["wss://127.0.0.1:7000/", "12345678-1234-4321-abcd-1234567890ab"]
    ]) {
        const p = await page({ unkernelRelay: { enabled: true, url: base + "file/" + token + "/" } });
        assert.equal(p.element("relay-address").value, base);
        assert.equal(await p.relay.configuredServer(p.vfs), base);
    }
    for (const url of ["wss://other.example/file/" + "a".repeat(32) + "/", "ws://127.0.0.1:6680/custom/"]) {
        const p = await page({ unkernelRelay: { enabled: true, url } });
        assert.equal(await p.relay.configuredServer(p.vfs), url);
    }
});

test("hosted navigation and terminal clients join the same revision of the Linux worker", async () => {
    const workerURLs = [];
    class SharedWorker {
        constructor(url) {
            workerURLs.push(url.href);
            this.port = {
                postMessage(message, ports) {
                    if (message === "initialize") this.onmessage({ data: "ready" });
                    else ports[0].postMessage({ type: "done", result: true });
                },
                close() {}
            };
        }
    }
    const origin = "https://susi.ai";
    const window = new EventTarget();
    const document = { currentScript: {}, getElementById: () => ({}) };
    const context = vm.createContext({ window, document, location: new URL(origin), URL, SharedWorker,
        navigator: {}, AbortController, AbortSignal, MessageChannel, setTimeout, clearTimeout });
    function runScript(name) {
        document.currentScript.src = origin + "/js/" + name + ".js";
        return vm.runInContext(fs.readFileSync(path.join(__dirname, "../docs/js", name + ".js"), "utf8"), context);
    }
    runScript("navigation-frame");
    runScript("linux-client");
    const vfs = Object.assign(new EventTarget(), { databaseName: "vfs", checkRun: async () => {} });
    await vm.runInContext("susiLinuxClient", context).reset(vfs);
    assert.equal(workerURLs.length, 2);
    assert.equal(workerURLs[0], workerURLs[1]);
    const workerURL = new URL(workerURLs[0]);
    assert.equal(workerURL.pathname, "/js/linux-worker.js");
    assert.ok(workerURL.searchParams.get("host"), "An unversioned URL would reuse the pre-relay worker");

    const imports = [];
    context.self = { location: workerURL };
    context.importScripts = (...paths) => imports.push(...paths);
    context.onconnect = null;
    runScript("linux-worker");
    const port = { postMessage: message => assert.equal(message, "ready") };
    context.onconnect({ ports: [port] });
    port.onmessage({ data: "initialize", ports: [] });
    assert.ok(imports.includes("unkernel-relay.js" + workerURL.search));
    assert.ok(imports.every(script => script.endsWith(workerURL.search)));
});
