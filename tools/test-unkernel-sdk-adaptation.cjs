"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { adaptFile, removeJspiGuard } = require("./adapt-unkernel-sdk.cjs");

function fixture(t, source) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "builder-sdk-"));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const file = path.join(dir, "kernel.ts");
    fs.writeFileSync(file, source);
    return { adapt: edits => adaptFile(dir, "kernel.ts", edits), read: () => fs.readFileSync(file, "utf8") };
}

test("adapts a moved JSPI call and preserves neighboring upstream edits", t => {
    const source = `const example = 'this.retFromFork = WebAssembly.promising';
        // this.retFromFork = WebAssembly.promising
        this.retFromFork = WebAssembly /* upstream comment */ .promising(ex.ret_from_fork);
        if (restore) { this.loadSnapshot(restore); }`;
    const f = fixture(t, source);
    f.adapt(e => e.replace("this.retFromFork = WebAssembly.promising", "this.retFromFork = this.stacks.promising"));
    assert.equal(f.read(), source.replace("WebAssembly /* upstream comment */ .promising", "this.stacks.promising"));
});

const jspiGuard = `if (typeof WebAssembly !== "object" || typeof WebAssembly.Suspending !== "function" || typeof WebAssembly.promising !== "function")
        throw new BootError("support", "This engine has no JSPI");`;

test("removes only the JSPI guard from shared boot preparation or the older kernel entry", t => {
    for (const entry of [
        "export function prepareKernelBoot<T extends CreateKernelOptions>(opts: T): BootContext & { options: T }",
        "export async function createKernelOn(platform: Platform, opts: CreateKernelOptions)"
    ]) {
        const source = `${entry} {
            ${jspiGuard}
            swapArgs(opts);
            if (opts.restore && !opts.restore.memory.byteLength) throw new BootError("boot", "empty snapshot");
        }
        function unrelated() { ${jspiGuard} }`;
        const f = fixture(t, source);
        f.adapt(removeJspiGuard);
        assert.equal(f.read(), source.replace(jspiGuard, ""));
    }
});

test("rejects missing, duplicate or changed JSPI guards without removing other boot logic", t => {
    for (const [source, reason] of [
        [`function unrelated() { ${jspiGuard} }`, /found 0/],
        [`function createKernelOn() { ${jspiGuard} } function prepareKernelBoot() { ${jspiGuard} }`, /found 2/],
        [`function prepareKernelBoot() { ${jspiGuard} else start(); }`, /changed the JSPI support guard/],
        [`function prepareKernelBoot() { ${jspiGuard.replace('"support"', '"boot"')} }`, /changed the JSPI support guard/],
        [`function prepareKernelBoot() { ${jspiGuard.replace('"support"', 'support')} }`, /changed the JSPI support guard/]
    ]) {
        const f = fixture(t, source);
        assert.throws(() => f.adapt(removeJspiGuard), reason);
        assert.equal(f.read(), source);
    }
});

test("rejects missing and ambiguous integration points without writing partial edits", t => {
    const source = "let a = run(); let b = run();";
    const f = fixture(t, source);
    for (const [needle, reason] of [["missing()", /found 0/], ["run()", /found 2/]]) {
        assert.throws(() => f.adapt(e => { e.after("let a", ": number"); e.replace(needle, "next()"); }), reason);
        assert.equal(f.read(), source);
    }
});

test("accepts an append flag that upstream already forwards", t => {
    const call = "this.#need('create')(path, mode & 0o7777, (flags & O_APPEND) !== 0)";
    const source = `class Server { #need(name) { return () => {}; } create() { return ${call}; } }`;
    const f = fixture(t, source);
    f.adapt(e => e.replaceOrAdopt('this.#need("create")(path, mode & 0o7777)',
        'this.#need("create")(path, mode & 0o7777, (flags & O_APPEND) !== 0)'));
    assert.equal(f.read(), source);
});
