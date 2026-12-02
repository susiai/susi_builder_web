// Browser integration check. Install Playwright and its Chromium, or set CHROMIUM_PATH.
// Runs with an isolated browser profile and two in-memory S3 endpoints. Optionally set
// SUSI_LINUX_RELEASE to a staged linux-runtime directory to also run an actual Debian shell.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createHash, createHmac } = require("node:crypto");
const fs = require("node:fs/promises");
const path = require("node:path");
let chromium;
try { ({ chromium } = require("playwright")); } catch (error) { if (error.code !== "MODULE_NOT_FOUND") throw error; }

function bucketEndpoint(bucket, secret) {
    const files = new Map(), hash = data => createHash("sha256").update(data).digest("hex");
    const mac = (key, data) => createHmac("sha256", key).update(data).digest();
    const xml = text => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
    let offline = false;
    async function handle(route) {
        const req = route.request(), url = new URL(req.url()), method = req.method();
        const headers = await req.allHeaders();
        const cors = { "access-control-allow-origin": "*", "access-control-allow-methods": "GET, HEAD, PUT, DELETE",
            "access-control-allow-headers": headers["access-control-request-headers"] || "*", "access-control-expose-headers": "*" };
        const reply = (status, body = "", extra = {}) => route.fulfill({ status, body, headers: { ...cors, ...extra } });
        if (offline) return reply(503);
        if (method === "OPTIONS") return reply(204);
        // Verify the received bytes, path, query and Host independently of the browser signer.
        const auth = headers.authorization?.match(/^AWS4-HMAC-SHA256 Credential=susi\/([^,]+), SignedHeaders=([^,]+), Signature=(\w+)$/);
        const body = req.postDataBuffer() || Buffer.alloc(0);
        if (!auth || headers["x-amz-content-sha256"] !== hash(body)) return reply(403);
        const [, scope, names, sig] = auth;
        const fields = names.split(";").map(name => name + ":" + (name === "host" ? url.host : headers[name]) + "\n").join("");
        const canonical = [method, url.pathname, url.search.slice(1).split("&").sort().join("&"), fields, names, hash(body)].join("\n");
        const key = scope.split("/").reduce(mac, Buffer.from("AWS4" + secret));
        if (mac(key, ["AWS4-HMAC-SHA256", headers["x-amz-date"], scope, hash(canonical)].join("\n")).toString("hex") !== sig) return reply(403);
        const [name, ...parts] = decodeURIComponent(url.pathname).slice(1).split("/");
        if (name !== bucket) return reply(404);
        const object = parts.join("/");
        if (!object && url.searchParams.has("list-type")) {
            const prefix = url.searchParams.get("prefix") || "";
            const names = new Map();
            for (const key of [...files.keys()].sort()) {
                if (!key.startsWith(prefix)) continue;
                const idx = key.indexOf("/", prefix.length);
                if (url.searchParams.has("delimiter") && idx !== -1) names.set(key.slice(0, idx + 1), "Prefix");
                else names.set(key, "Key");
            }
            const list = [...names], start = Number(url.searchParams.get("continuation-token") || 0);
            const end = start + Number(url.searchParams.get("max-keys") || 2);
            const rows = list.slice(start, end).map(([name, tag]) => {
                const outer = tag === "Key" ? "Contents" : "CommonPrefixes";
                return `<${outer}><${tag}>${xml(encodeURIComponent(name))}</${tag}></${outer}>`;
            });
            return reply(200, `<ListBucketResult><EncodingType>url</EncodingType>${rows.join("")}<IsTruncated>${end < list.length}</IsTruncated><NextContinuationToken>${end}</NextContinuationToken></ListBucketResult>`);
        }
        if (!object) return reply(400); // In particular, never delete the bucket.
        const file = files.get(object);
        if ((headers["if-none-match"] === "*" && file) || (headers["if-match"] && headers["if-match"] !== file?.etag)) return reply(412);
        if (method === "PUT") {
            const meta = Object.fromEntries(Object.entries(headers).filter(([k]) => k.startsWith("x-amz-meta-")));
            const etag = '"' + hash(body) + '"';
            files.set(object, { body, etag, meta });
            return reply(200, "", { etag });
        }
        if (method === "DELETE") { files.delete(object); return reply(204); }
        if (!file) return reply(404);
        let data = file.body;
        if (headers.range) {
            const [, from, to] = /bytes=(\d+)-(\d+)/.exec(headers.range);
            if (Number(from) >= data.length) return reply(416);
            data = data.subarray(Number(from), Number(to) + 1);
        }
        return reply(headers.range ? 206 : 200, method === "HEAD" ? "" : data,
            { ...file.meta, etag: file.etag, "content-length": String(data.length) });
    }
    return { files, handle, disconnect() { offline = true; } };
}

test("mount editor, VFS and the existing Linux filesystem adapter share two live buckets", { skip: !chromium }, async t => {
    const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
        args: ["--disable-gpu", "--disable-breakpad", "--single-process", "--no-zygote"] });
    t.after(() => browser.close());
    const context = await browser.newContext();
    const docs = path.resolve(__dirname, "../docs");
    const a = bucketEndpoint("demo", "first"), b = bucketEndpoint("shared", "second");
    await context.route("https://first.test/**", a.handle);
    await context.route("https://second.test/**", b.handle);
    if (process.env.SUSI_LINUX_RELEASE) await context.route("https://susi.ai/linux-runtime/**", route => {
        const file = new URL(route.request().url()).pathname.slice("/linux-runtime/".length);
        return route.fulfill({ path: path.join(process.env.SUSI_LINUX_RELEASE, file), headers: { "Access-Control-Allow-Origin": "*" } });
    });
    await context.route("https://builder.test/**", async route => {
        const pathname = new URL(route.request().url()).pathname;
        if (pathname === "/js/check-worker.js") return route.fulfill({ contentType: "application/javascript", body: `
            importScripts('vfs.js', 'susi-unkernel-fs.js');
            onmessage = async ({ data: bootLinux }) => {
                try {
                    const vfs = await VirtualFileSystem.open({ existingOnly: true });
                    const linux = createSusiFs(vfs);
                    const folders = await linux.readdir('/mnt');
                    await linux.mkdir('/mnt/demo/linux', 493);
                    const h = await linux.create('/mnt/demo/linux/out.bin', 420);
                    await h.write(0, new Uint8Array([0, 255, 22]));
                    const secondHandle = await linux.open('/mnt/demo/linux/out.bin', { read: true, write: true });
                    await secondHandle.write(1, new Uint8Array([88]));
                    await h.setattr({ size: 5, mode: 384 });
                    await h.fsync();
                    const bytes = [...await h.read(1, 4)], eof = [...await h.read(5, 4)];
                    await linux.rename('/mnt/demo/linux', '/mnt/demo/renamed');
                    const mode = (await linux.getattr('/mnt/demo/renamed/out.bin')).mode;
                    let shell;
                    if (bootLinux) {
                        importScripts('vfs-projects.js', 'workspace-config-store.js', 'unkernel-relay.js', 'linux-runtime.js');
                        shell = await susiLinux.use(vfs, null, null, AbortSignal.timeout(90000), () => {}, vm =>
                            susiLinux.execute(vm, 'cd ~/susi/mnt/demo && mkdir guest && printf hello > guest/test && printf world >> guest/test && mv guest/test guest/moved && cat guest/moved && ls ~/susi/mnt/shared'));
                        susiLinux.closeHost();
                    }
                    vfs.close();
                    postMessage({ folders, bytes, eof, mode, shell });
                } catch (e) { postMessage({ error: e.stack }); }
            };` });
        return route.fulfill({ path: path.join(docs, pathname) });
    });
    const page = await context.newPage();
    await page.goto("https://builder.test/configuration_s3.html");
    async function add(bucket, host, secret) {
        await page.locator("#s3-bucket").fill(bucket);
        await page.locator("#s3-endpoint").fill("https://" + host + ".test");
        await page.locator("#s3-secret").fill(secret);
        assert.equal(await page.locator("#s3-access").inputValue(), "susi");
        await page.locator("#s3-test").click();
        await page.waitForFunction(() => document.querySelector("#s3-status").textContent !== "Working…");
        assert.match(await page.locator("#s3-status").innerText(), /Bucket listing succeeded/);
        await page.getByRole("button", { name: "Save mount" }).click();
        await page.getByRole("button", { name: "Edit " + bucket }).waitFor();
    }
    await add("demo", "first", "first");
    await add("shared", "second", "second");
    await page.getByRole("button", { name: "Edit demo" }).click();
    await page.locator("#s3-secret").fill("wrong");
    await page.locator("#s3-test").click();
    await page.waitForFunction(() => document.querySelector("#s3-status").textContent.includes("403"));
    await page.locator("#s3-bucket").fill("shared");
    await page.getByRole("button", { name: "Save mount" }).click();
    await page.waitForFunction(() => document.querySelector("#s3-status").textContent.includes("already has a mount"));
    await page.locator("#s3-bucket").fill("demo");
    await page.locator("#s3-secret").fill("first");
    await page.getByRole("button", { name: "Save mount" }).click();
    await page.waitForFunction(() => document.querySelector("#s3-status").textContent.startsWith("Mounted at"));

    await page.reload();
    await page.getByRole("button", { name: "Edit shared" }).waitFor();
    const result = await page.evaluate(async bootLinux => {
        const worker = new Worker("js/check-worker.js");
        try { return await new Promise((resolve, reject) => {
            worker.onmessage = e => resolve(e.data);
            worker.onerror = e => reject(new Error(e.message));
            worker.postMessage(bootLinux);
        }); } finally { worker.terminate(); }
    }, !!process.env.SUSI_LINUX_RELEASE);
    assert.equal(result.error, undefined);
    assert.deepEqual(result.folders.map(x => x.name).sort(), ["demo", "shared"]);
    assert.deepEqual(result.bytes, [88, 22, 0, 0]);
    assert.deepEqual(result.eof, []);
    assert.equal(result.mode, 384);
    if (process.env.SUSI_LINUX_RELEASE) {
        assert.equal(result.shell.exit_code, 0, result.shell.stderr);
        assert.equal(result.shell.stdout, "helloworld");
        assert.equal(a.files.get("guest/moved").body.toString(), "helloworld");
    }
    const state = await page.evaluate(async () => {
        const v = await vfsReady;
        await v.put('/mnt/demo/a & %雪.txt', 'outside');
        const old = await v.fileSystem.readFile('/mnt/demo/a & %雪.txt');
        await v.put('/mnt/demo/a & %雪.txt', 'edited', { expectedValue: 'outside' });
        let conflict;
        try { await v.fileSystem.write('/mnt/demo/a & %雪.txt', 'stale', { expectedFile: old }); }
        catch (error) { conflict = error.code; }
        await v.cp('/mnt/demo/a & %雪.txt', '/mnt/shared/copied.txt');
        await v.mv('/mnt/shared/copied.txt', '/local.txt');
        await v.addFolderTree('import', [{ path: 'child/t.txt', value: 'imported' }], { parent: '/mnt/shared/' });
        const snapshot = await v.fileSystem.snapshotTree('/mnt/shared/import');
        const f = snapshot.find(e => e.path === 'child/t.txt');
        await v.fileSystem.applyTreeChanges('/mnt/shared/import', [{ path: f.path, before: f, after: { ...f, data: new Uint8Array([65]) } }]);
        const names = await v.ls('/');
        const saved = await v.recovery.read();
        let rootError;
        try { await v.deleteTree('/mnt/demo/'); } catch (error) { rootError = error.code; }
        return { names, conflict, local: await v.getasync('/local.txt'), imported: await v.getasync('/mnt/shared/import/child/t.txt'),
            backupHasMount: saved.entries.some(e => e.path.startsWith('mnt/')), rootError };
    });
    assert.ok(state.names.includes("mnt/demo/a & %雪.txt"));
    assert.ok(state.names.includes("mnt/demo/renamed/out.bin"));
    assert.equal(state.conflict, "ESTALE");
    assert.equal(state.local, "edited");
    assert.equal(state.imported, "A");
    assert.equal(state.backupHasMount, false);
    assert.equal(state.rootError, "EBUSY");
    assert.equal(b.files.has("copied.txt"), false);
    a.disconnect();
    assert.ok((await page.evaluate(async () => (await vfsReady).ls("/"))).includes("mnt/shared/import/child/t.txt"));
    await page.getByRole("button", { name: "Unmount demo" }).click();
    await page.getByRole("button", { name: "Edit demo" }).waitFor({ state: "detached" });
    assert.ok(a.files.has("a & %雪.txt"));
    assert.equal(await page.evaluate(async () => {
        try { await (await vfsReady).put('/mnt/demo/new', 'shadow'); } catch (e) { return e.code; }
    }), "ENOENT");
});
