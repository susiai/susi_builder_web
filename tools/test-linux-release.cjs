"use strict";

// Serve the staged Pages artifact to every Chromium context, including shared workers.
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { createHash, createPublicKey } = require("node:crypto");
const fs = require("node:fs/promises");
const https = require("node:https");
const os = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const puppeteer = require("puppeteer-core");

async function serve(site) {
    const temp = await fs.mkdtemp(path.join(os.tmpdir(), "builder-https-"));
    const key = path.join(temp, "key.pem"), cert = path.join(temp, "cert.pem");
    let credentials;
    try {
        execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1", "-subj", "/CN=susi.ai",
            "-keyout", key, "-out", cert], { stdio: "ignore" });
        credentials = { key: await fs.readFile(key), cert: await fs.readFile(cert) };
    } finally {
        await fs.rm(temp, { recursive: true, force: true });
    }
    const pin = createHash("sha256").update(createPublicKey(credentials.cert).export({ type: "spki", format: "der" })).digest("base64");
    const requests = [];
    const state = { offline: false };
    const server = https.createServer(credentials, async (req, res) => {
        const url = new URL(req.url, "https://susi.ai");
        requests.push(url.pathname);
        res.setHeader("Access-Control-Allow-Origin", "*");
        if (state.offline) { res.writeHead(503).end(); return; }
        const file = path.join(site, url.pathname === "/" ? "index.html" : url.pathname);
        try {
            let body = await fs.readFile(file);
            if (state.noJspi && url.pathname === "/js/linux-runtime.js") {
                // Also exercise the capability probe when the host runs inside a SharedWorker.
                body = Buffer.concat([Buffer.from("delete WebAssembly.Suspending; delete WebAssembly.promising;\n"), body]);
            }
            const type = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json",
                ".css": "text/css", ".svg": "image/svg+xml", ".wasm": "application/wasm" }[path.extname(file)];
            res.writeHead(200, { "Content-Type": type || "application/octet-stream", "Cache-Control": "no-store" }).end(body);
        } catch { res.writeHead(404).end(); }
    });
    await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
    return { server, requests, state, pin };
}

async function projectCommands(page) {
    return page.evaluate(async () => {
        await loadBuilderScript("linux-client.js");
        const vfs = await window.vfsReady;
        const project = "/release-test/";
        await vfs.fileSystem.mkdir(project, { recursive: true });
        const store = new WorkspaceRunStore(vfs);
        const run = await store.start({ project, profile: "builder", prompt: "Test Linux" });
        const guard = store.fence(run.id);
        const command = (text, options) => susiLinuxClient.run(vfs, project, text, { guard, ...options });
        try {
            const bootID = "cat /proc/sys/kernel/random/boot_id";
            const cancel = new AbortController();
            const first = command(bootID);
            const second = command(bootID);
            const canceled = command("sleep 30", { signal: cancel.signal, status(message) {
                if (message === "Running Linux command…") cancel.abort();
            } })
                .then(() => false, error => error.name === "AbortError");
            const [left, right, aborted] = await Promise.all([first, second, canceled]);
            const write = await command("printf project > result");
            return { ids: [left, right].map(r => r.stdout.trim()), aborted, exit: write.exit_code,
                file: new TextDecoder().decode(await vfs.fileSystem.readBytes(project + "result")) };
        } finally {
            await susiLinuxClient.finishRun(vfs, project, guard);
            await store.finish(run.id, "completed");
        }
    });
}

async function typeCommand(page, command) {
    await page.focus(".xterm-helper-textarea");
    await page.keyboard.type(command);
    await page.keyboard.press("Enter");
}

async function exercise(browser, site, host, fromDisk, noJspi = false) {
    const context = await browser.createBrowserContext();
    const page = await context.newPage();
    const url = name => fromDisk ? pathToFileURL(path.join(site, name)).href : "https://susi.ai/" + name;
    const boots = () => host.requests.filter(url => url.endsWith("/release.json")).length;
    host.requests.length = 0;
    host.state.offline = false;
    host.state.noJspi = noJspi;
    page.setDefaultTimeout(90000);
    try {
        if (fromDisk && noJspi) await page.evaluateOnNewDocument(() => {
            delete WebAssembly.Suspending;
            delete WebAssembly.promising;
        });
        await page.goto(url("app_build_codingagent.html"), { waitUntil: "load" });
        await page.evaluate(() => window.vfsReady.then(() => true));
        assert.equal(host.requests.some(p => p.startsWith("/linux-runtime/")), false);
        const project = await projectCommands(page);
        assert.match(project.ids[0], /^[a-f0-9-]{36}$/);
        assert.equal(project.ids[0], project.ids[1]);
        assert.equal(project.aborted, true);
        assert.equal(project.exit, 0);
        assert.equal(project.file, "project");
        assert.equal(boots(), 1, "Concurrent tool calls share one boot");

        await page.goto(url("app_build_unkernel-linux-bash.html"), { waitUntil: "domcontentloaded" });
        const ready = p => p.waitForSelector("#console-chat-toggle:enabled", { timeout: 90000 });
        await ready(page);
        assert.equal(boots(), 2, "The full terminal gets its own permissions");
        const bootID = p => p.evaluate(async () => (await susiLinuxClient.execute(vfs, "cat /proc/sys/kernel/random/boot_id")).stdout.trim());
        const id = await bootID(page);
        assert.match(id, /^[a-f0-9-]{36}$/);
        await typeCommand(page, "printf booted > release-test.txt; exit");
        await page.waitForSelector("#linux-open-shell", { visible: true });
        assert.equal(await page.evaluate(async () => new TextDecoder().decode(await vfs.fileSystem.readBytes("/release-test.txt"))), "booted");
        await page.click("#linux-open-shell");
        await ready(page);
        assert.equal(await bootID(page), id);
        if (!fromDisk) {
            const other = await context.newPage();
            await other.goto(url("app_build_unkernel-linux-bash.html"));
            await ready(other);
            assert.equal(await bootID(other), id);
            await page.close();
            assert.equal(await bootID(other), id, "Closing the first tab leaves the second shell running");
        }
        assert.equal(boots(), 2, "Opening another shell must reuse Debian");
        const kernel = noJspi ? "unkernel-asyncify.wasm" : "unkernel.wasm";
        const unused = noJspi ? "unkernel.wasm" : "unkernel-asyncify.wasm";
        for (const asset of ["terminal-sdk.js", "debian.erofs", kernel]) {
            assert.ok(host.requests.some(url => url.endsWith("/" + asset)), "Missing release asset " + asset);
        }
        assert.equal(host.requests.some(url => url.endsWith("/" + unused)), false);
        if (fromDisk) {
            host.state.offline = true;
            await page.reload({ waitUntil: "domcontentloaded" });
            await ready(page);
        }
        console.log((fromDisk ? "File" : "Hosted") + " " + kernel + " lazy tool boot, guarded project writes, concurrent commands and kernel reuse passed");
    } catch (error) {
        if (!page.isClosed()) console.error(await page.$eval("#console-status", el => el.textContent).catch(() => ""));
        throw error;
    } finally {
        await context.close();
    }
}

async function main() {
    const site = path.resolve(process.argv[2]);
    const host = await serve(site);
    let browser;
    try {
        browser = await puppeteer.launch({ executablePath: process.argv[3], pipe: true, args: ["--no-sandbox", "--no-proxy-server",
            "--ignore-certificate-errors-spki-list=" + host.pin,
            "--host-resolver-rules=MAP susi.ai 127.0.0.1:" + host.server.address().port + ", MAP * ~NOTFOUND"] });
        for (const noJspi of [false, true]) {
            for (const fromDisk of [true, false]) await exercise(browser, site, host, fromDisk, noJspi);
        }
    } finally {
        await browser?.close();
        host.server.closeAllConnections();
        await new Promise(resolve => host.server.close(resolve));
    }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
