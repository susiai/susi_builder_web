"use strict";

// Apply Builder's integrations to a temporary copy of a tagged Unkernel SDK.
// Match TypeScript tokens so unrelated edits, comments and formatting can move
// independently. Keep the upstream source between edits, including callback bodies.
const fs = require("node:fs");
const path = require("node:path");
const { isDeepStrictEqual } = require("node:util");
const ts = require("typescript");

function parse(file, text) {
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest);
    if (source.parseDiagnostics.length) {
        throw new Error(file + ": " + ts.flattenDiagnosticMessageText(source.parseDiagnostics[0].messageText, "\n"));
    }
    return source;
}

function sourceTokens(source) {
    const tokens = [];
    function visit(node) {
        if (ts.isJSDoc(node)) return;
        const children = node.getChildren(source);
        if (children.length) children.forEach(visit);
        else if (node.getWidth(source) && node.kind !== ts.SyntaxKind.EndOfFileToken) {
            tokens.push({ value: ts.isStringLiteral(node) ? JSON.stringify(node.text) : node.getText(source),
                start: node.getStart(source), end: node.end });
        }
    }
    visit(source);
    return tokens;
}

// Search snippets can be partial expressions. The source itself is parsed in
// full so text inside strings, templates and comments cannot masquerade as code.
function snippetTokens(text) {
    const scanner = ts.createScanner(ts.ScriptTarget.Latest, true, ts.LanguageVariant.Standard, text);
    const tokens = [];
    for (let kind; (kind = scanner.scan()) !== ts.SyntaxKind.EndOfFileToken;) {
        tokens.push(kind === ts.SyntaxKind.StringLiteral ? JSON.stringify(scanner.getTokenValue()) : scanner.getTokenText());
    }
    return tokens;
}

function adaptFile(root, file, configure) {
    const filename = path.join(root, file);
    let source = fs.readFileSync(filename, "utf8");
    const ast = parse(file, source);
    const tokens = sourceTokens(ast);
    const edits = [];
    function matchesFor(wanted) {
        const matches = [];
        for (let i = 0; i <= tokens.length - wanted.length; i++) {
            if (wanted.every((value, j) => value === tokens[i + j].value)) matches.push(i);
        }
        return matches;
    }
    function range(snippet) {
        const wanted = snippetTokens(snippet);
        const matches = matchesFor(wanted);
        if (matches.length !== 1) {
            throw new Error(file + ": expected one match for " + snippet + ", found " + matches.length);
        }
        const i = matches[0];
        return { start: tokens[i].start, end: tokens[i + wanted.length - 1].end };
    }
    configure({
        expectCount(snippet, expected) {
            const count = matchesFor(snippetTokens(snippet)).length;
            if (count !== expected) throw new Error(file + ": expected " + expected + " matches for " + snippet + ", found " + count);
        },
        replaceOrAdopt(snippet, text) {
            const existing = matchesFor(snippetTokens(text));
            if (existing.length === 1 && !matchesFor(snippetTokens(snippet)).length) return;
            if (existing.length) throw new Error(file + ": ambiguous upstream implementation of " + text);
            edits.push({ ...range(snippet), text });
        },
        addImport(text) {
            const first = ast.statements.find(ts.isImportDeclaration);
            if (!first) throw new Error(file + ": expected SDK imports");
            const start = first.getStart(ast);
            edits.push({ start, end: start, text: text + "\n" });
        },
        remove(node) { edits.push({ start: node.getStart(ast), end: node.end, text: "" }); },
        before(snippet, text) { const { start } = range(snippet); edits.push({ start, end: start, text }); },
        after(snippet, text) { const { end } = range(snippet); edits.push({ start: end, end, text }); },
        replace(snippet, text) { edits.push({ ...range(snippet), text }); }
    }, ast);
    let limit = source.length;
    for (const { start, end, text } of edits.sort((a, b) => b.start - a.start)) {
        if (end > limit) throw new Error(file + ": overlapping SDK edits");
        source = source.slice(0, start) + text + source.slice(end);
        limit = start;
    }
    parse(file, source);
    fs.writeFileSync(filename, source);
}

// Newer SDKs moved the early JSPI check into shared boot preparation.
// kernelStacks checks the actual Wasm module once it is available.
function removeJspiGuard(e, ast) {
    const entries = ["createKernelOn", "prepareKernelBoot"];
    const condition = snippetTokens('typeof WebAssembly !== "object" || typeof WebAssembly.Suspending !== "function" || typeof WebAssembly.promising !== "function"');
    const guards = ast.statements
        .filter(n => ts.isFunctionDeclaration(n) && entries.includes(n.name?.text) && n.body)
        .flatMap(n => n.body.statements)
        .filter(n => ts.isIfStatement(n) && isDeepStrictEqual(snippetTokens(n.expression.getText(ast)), condition));
    if (guards.length !== 1) {
        throw new Error(`${ast.fileName}: expected one JSPI support guard in ${entries.join(" or ")}, found ${guards.length}`);
    }
    const guard = guards[0];
    const body = guard.thenStatement;
    const statement = ts.isBlock(body) && body.statements.length === 1 ? body.statements[0] : body;
    const error = ts.isThrowStatement(statement) && statement.expression;
    if (guard.elseStatement || !error || !ts.isNewExpression(error) || error.expression.getText(ast) !== "BootError"
        || error.arguments?.[0]?.text !== "support" || !ts.isStringLiteral(error.arguments[0])) {
        throw new Error(ast.fileName + ": upstream changed the JSPI support guard");
    }
    e.remove(guard);
}

function adaptSdk(root) {
    // Forward O_APPEND when the 9P server creates a shared file.
    adaptFile(root, "core/fs.ts", e => {
        e.replaceOrAdopt("create?(path: string, mode: number)", "create?(path: string, mode: number, append?: boolean)");
    });
    adaptFile(root, "core/9p.ts", e => {
        e.replaceOrAdopt('this.#need("create")(path, mode & 0o7777)', 'this.#need("create")(path, mode & 0o7777, (flags & O_APPEND) !== 0)');
    });

    // Structured-cloneable options for verified Debian images and APT mirrors.
    adaptFile(root, "core/devices.ts", e => {
        e.expectCount('kind: "blob"', 0);
        e.expectCount("fullResponseFrom", 0);
        e.before("export type DiskSpec =", `export interface BlobDiskSpec extends SpecCommon {
    kind: "blob";
    image: Blob;
    identity: string;
}

`);
        e.after("export type DiskSpec =", " BlobDiskSpec |");
        e.after("routes?: Record<string, string", " | { fullResponseFrom: string }");
    });
    adaptFile(root, "web/devices.ts", e => {
        e.expectCount("blob(", 0);
        e.before("async http(spec: HttpDiskSpec", `blob({ image, identity }: import("../core/devices.ts").BlobDiskSpec) {
            return new BaseDisk({
                size: image.size, identity,
                async read(offset, length) {
                    return new Uint8Array(await image.slice(offset, offset + length).arrayBuffer());
                }
            });
        },
        `);
    });
    adaptFile(root, "core/net-fetch.ts", e => {
        e.expectCount("fullResponseFrom", 0);
        e.after("export type FetchRoute =", " { fullResponseFrom: string } |");
        e.before('if (typeof route !== "string")', `if (typeof route === "object") {
            return fetch(route.fullResponseFrom.replace(/\\/+$/, "") + req.path, {
                method: req.method, signal, credentials: "omit", cache: "no-cache"
            });
        }
        `);
        e.before('res.headers.get("content-length")', 'typeof route === "object" ? null : ');
    });

    // Route the five Binaryen imports and the two Wasm entry points through the
    // stack adapter. wasm_switch_to returns an i64 and needs a BigInt on unwind.
    adaptFile(root, "core/kernel.ts", e => {
        e.expectCount("new WebAssembly.Suspending", 2);
        e.expectCount("WebAssembly.promising(", 2);
        e.after("export class Kernel {", "\n\tstacks: ReturnType<typeof kernelStacks>;");
        e.after("constructor(opts: KernelConfig) {", "\n\t\tthis.stacks = kernelStacks(opts.module, () => this.exports);");
        e.replace("wasm_switch_to: new WebAssembly.Suspending(", "wasm_switch_to: k.stacks.suspending(0n, ");
        e.replace("wasm_snapshot_point: new WebAssembly.Suspending(", "wasm_snapshot_point: k.stacks.suspending(0, ");
        e.replace("this.retFromFork = WebAssembly.promising", "this.retFromFork = this.stacks.promising");
        e.replace("const start = WebAssembly.promising", "const start = this.stacks.promising");
        e.addImport('import { kernelStacks } from "./susi-stacks.js";');
    });
    adaptFile(root, "core/wasi.ts", e => {
        e.expectCount("new WebAssembly.Suspending", 3);
        for (const name of ["poll_oneoff", "sched_yield", "proc_exit"]) {
            e.replace(name + ": new WebAssembly.Suspending(", name + ": k.stacks.suspending(0, ");
        }
    });
    adaptFile(root, "core/instance.ts", removeJspiGuard);

    for (const [worker, factory] of [["cpu", "inlineCpuUrl"], ["worker", "inlineWorkerUrl"]]) {
        adaptFile(root, "web/" + worker + ".ts", e => {
            e.replace(`new Worker(new URL("./web-${worker}-entry.ts", import.meta.url), { type: "module",`,
                `new Worker(${factory}(SUSI_WORKER_SOURCE), {`);
        });
    }
}

module.exports = { adaptFile, removeJspiGuard };
if (require.main === module) adaptSdk(process.argv[2]);
