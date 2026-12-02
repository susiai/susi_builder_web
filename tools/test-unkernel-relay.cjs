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
    for (const name of ["workspace-config-store", "unkernel-relay", "unkernel-relay-settings"]) {
        await vm.runInContext(fs.readFileSync(path.join(__dirname, "../docs/js", name + ".js"), "utf8"), context);
    }
    return { element, sockets, vfs, config: () => data, relay: vm.runInContext("unkernelRelay", context) };
}

test("saves a custom terminal URL, reloads the form and restores the public default", async () => {
    const p = await page({ unrelated: 42 });
    const address = p.element("relay-address");
    const enabled = p.element("relay-enabled");
    assert.equal(address.value, "ws://127.0.0.1:6680/");
    assert.equal(enabled.checked, false);
    assert.equal(await p.relay.configuredServer(p.vfs), null);
    address.value = "wss://other.example:7443/wisp/";
    address.onchange();
    enabled.checked = true;
    enabled.onchange();
    await new Promise(setImmediate);
    assert.equal(await p.relay.configuredServer(p.vfs), address.value);
    assert.equal(p.config().unrelated, 42);
    const reopened = await page(p.config());
    assert.equal(reopened.element("relay-address").value, address.value);
    assert.equal(reopened.element("relay-enabled").checked, true);
    enabled.checked = false;
    enabled.onchange();
    await new Promise(setImmediate);
    assert.equal(await p.relay.configuredServer(p.vfs), null);
    assert.equal(p.config().unkernelRelay.url, address.value);
    address.value = "https://example.com";
    enabled.checked = true;
    enabled.onchange();
    assert.equal(enabled.checked, false);
    assert.equal(await p.relay.configuredServer(p.vfs), null);
});

test("test button verifies outgoing TCP and HTTP before enabling a relay", async () => {
    const p = await page();
    const checking = p.element("relay-test").onclick();
    const [socket] = p.sockets;
    assert.equal(socket.url, "ws://127.0.0.1:6680/");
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
    assert.equal(p.config().unkernelRelay, undefined);
});

test("reports a wrong protocol separately from an outbound failure and cancels stale checks", async () => {
    const p = await page();
    const button = p.element("relay-test"), result = p.element("relay-result");
    let checking = button.onclick();
    p.sockets.at(-1).reply(2, 0, []);
    await checking;
    assert.match(result.textContent, /greeting/);
    checking = button.onclick();
    p.sockets.at(-1).reply(3, 0, [8, 0, 0, 0]);
    p.sockets.at(-1).reply(4, 1, [0x44]);
    await checking;
    assert.match(result.textContent, /Wisp answered/);
    checking = button.onclick();
    p.element("relay-address").dispatchEvent(new Event("input"));
    await checking;
    assert.equal(result.textContent, "");
    assert.ok(p.sockets.at(-1).closed);
});

test("file page enables the standard localhost URL without running a test", async () => {
    const p = await page({}, "file:///Builder/configuration_unkernel.html");
    const url = "ws://127.0.0.1:6680/";
    p.element("relay-enabled").checked = true;
    p.element("relay-enabled").onchange();
    await new Promise(setImmediate);
    assert.equal(await p.relay.configuredServer(p.vfs), url);
    assert.equal(p.sockets.length, 0);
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
