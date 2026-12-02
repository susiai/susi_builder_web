// Path-style S3 filesystem for VFS pages and classic workers. No DOM or Node dependencies.
"use strict";

globalThis.SusiS3FileSystem = (() => {
    const encode = value => encodeURIComponent(value).replace(/[!'()*]/g, c => "%" + c.charCodeAt(0).toString(16).toUpperCase());
    const utf8 = new TextEncoder();
    const hex = buffer => Array.from(new Uint8Array(buffer), b => b.toString(16).padStart(2, "0")).join("");
    const hash = async value => hex(await crypto.subtle.digest("SHA-256", value));
    async function hmac(key, text) {
        const signer = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
        return crypto.subtle.sign("HMAC", signer, utf8.encode(text));
    }
    function fail(code, message) { throw Object.assign(new Error(message), { code }); }
    function normalize(config) {
        const url = new URL(config.endpoint);
        if (url.username || url.password || url.search || url.hash || !["http:", "https:"].includes(url.protocol)) {
            throw new Error("Use an HTTP or HTTPS endpoint without credentials, query, or fragment.");
        }
        const bucket = config.bucket.trim();
        if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket) || bucket.includes("..")) {
            throw new Error("Use a bucket name of 3–63 lowercase letters, digits, dots, or hyphens.");
        }
        const region = config.region.trim();
        const accessKey = config.accessKey.trim();
        if (!/^[a-z0-9-]+$/.test(region) || !accessKey || /[\s/,]/.test(accessKey) || !config.secret) {
            throw new Error("Enter a signing region, access key and secret key.");
        }
        return { endpoint: url.href.replace(/\/$/, ""), bucket, region, accessKey, secret: config.secret };
    }

    // ListObjectsV2 has a fixed XML vocabulary. Request URL-encoded keys so all VFS names,
    // including literal XML delimiters, round trip even in workers without DOMParser.
    function xmlField(fragment, tag) {
        const value = fragment.match(new RegExp("<" + tag + ">([\\s\\S]*?)</" + tag + ">"))?.[1] ?? "";
        return value.replace(/&(amp|lt|gt|quot|apos|#\d+|#x[\da-f]+);/gi, (_, entity) => {
            if (entity[0] === "#") return String.fromCodePoint(entity[1] === "x" ? parseInt(entity.slice(2), 16) : Number(entity.slice(1)));
            return { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" }[entity];
        });
    }

    function create(settings, { bytes, fileValue, check = async () => {} }) {
        const config = normalize(settings);
        const root = "/mnt/" + config.bucket;
        const keyOf = path => path === root ? "" : path.slice(root.length + 1);
        const parent = path => path.slice(0, path.lastIndexOf("/"));
        const dirStat = () => ({ isDirectory: true, size: 0, mode: 0o755, mtime: new Date(0) });
        let signingDay, signingKey;
        async function request(method, key, { query = {}, headers = {}, body, guard, signal } = {}) {
            if (!crypto.subtle) throw new Error("S3 signing requires HTTPS or localhost.");
            const url = new URL(config.endpoint + "/" + encode(config.bucket) + (key ? "/" + key.split("/").map(encode).join("/") : ""));
            const params = Object.entries(query).map(([k, v]) => encode(k) + "=" + encode(v)).sort().join("&");
            url.search = params;
            const date = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
            const day = date.slice(0, 8);
            const scope = [day, config.region, "s3", "aws4_request"].join("/");
            const payload = await hash(body ?? new Uint8Array());
            headers = { ...headers, "x-amz-date": date, "x-amz-content-sha256": payload };
            const fields = { ...headers, host: url.host };
            const names = Object.keys(fields).sort();
            const signed = names.join(";");
            const canonical = [method, url.pathname, params, names.map(n => n + ":" + fields[n] + "\n").join(""), signed, payload].join("\n");
            if (day !== signingDay) {
                signingDay = day;
                signingKey = (async () => hmac(await hmac(await hmac(await hmac(utf8.encode("AWS4" + config.secret), day), config.region), "s3"), "aws4_request"))();
            }
            const signature = hex(await hmac(await signingKey, ["AWS4-HMAC-SHA256", date, scope, await hash(utf8.encode(canonical))].join("\n")));
            headers.authorization = "AWS4-HMAC-SHA256 Credential=" + config.accessKey + "/" + scope + ", SignedHeaders=" + signed + ", Signature=" + signature;
            await check(guard);
            const signals = [signal, guard?.signal, AbortSignal.timeout(30000)].filter(Boolean);
            let response;
            try {
                response = await fetch(url, { method, headers, body, mode: "cors", credentials: "omit", redirect: "error",
                    cache: "no-store", signal: AbortSignal.any(signals) });
            } catch (error) {
                if (signal?.aborted || guard?.signal?.aborted) throw error;
                fail("EIO", "Cannot reach " + config.endpoint + ". Check the server, allowed origin and browser local-network permission.");
            }
            if (!response.ok) {
                const code = ({ 403: "EACCES", 401: "EACCES", 404: "ENOENT", 409: "EEXIST", 412: "ESTALE", 416: "ERANGE" })[response.status] || "EIO";
                fail(code, method + " " + root + "/" + key + " (HTTP " + response.status + "). " + xmlField(await response.text(), "Message"));
            }
            return response;
        }

        async function list(prefix, { delimiter, limit, guard, signal } = {}) {
            const keys = new Set(), tokens = new Set();
            let token = "";
            do {
                const query = { "list-type": "2", "encoding-type": "url", prefix };
                if (delimiter) query.delimiter = "/";
                if (limit) query["max-keys"] = String(limit);
                if (token) query["continuation-token"] = token;
                const xml = await (await request("GET", "", { query, guard, signal })).text();
                if (!/<ListBucketResult[\s>]/.test(xml)) fail("EIO", "The endpoint did not return an S3 bucket listing.");
                const encoded = xmlField(xml, "EncodingType") === "url";
                for (const match of xml.matchAll(/<(Contents|CommonPrefixes)>([\s\S]*?)<\/\1>/g)) {
                    let key = xmlField(match[2], match[1] === "Contents" ? "Key" : "Prefix");
                    if (encoded) key = decodeURIComponent(key);
                    // Objects outside the representable filesystem namespace must never become VFS paths.
                    if (key.startsWith(prefix) && !/[\\\x00-\x1f\x7f]/.test(key) &&
                        key.replace(/\/$/, "").split("/").every(p => p && p !== "." && p !== "..")) keys.add(key);
                }
                if (limit || xmlField(xml, "IsTruncated") !== "true") break;
                token = xmlField(xml, "NextContinuationToken");
                if (!token || tokens.has(token)) fail("EIO", "Invalid S3 continuation token.");
                tokens.add(token);
            } while (token);
            return [...keys];
        }
        function attributes(response, directory = false) {
            const h = response.headers;
            return { isDirectory: directory, size: directory ? 0 : Number(h.get("content-length") || 0),
                fileId: h.get("x-amz-meta-susi-fileid"),
                mode: Number(h.get("x-amz-meta-susi-mode") ?? (directory ? 0o755 : 0o644)),
                mtime: new Date(h.has("x-amz-meta-susi-mtime") ? Number(h.get("x-amz-meta-susi-mtime")) : h.get("last-modified") || 0),
                ...(h.has("x-amz-meta-susi-atime") && { atime: new Date(Number(h.get("x-amz-meta-susi-atime"))) }) };
        }
        async function optional(operation) {
            try { return await operation; } catch (error) { if (error.code !== "ENOENT") throw error; }
        }
        async function stat(path, options = {}) {
            const key = keyOf(path);
            if (!key) return dirStat();
            const head = await optional(request("HEAD", key, options));
            if (head) return attributes(head);
            const marker = await optional(request("HEAD", key + "/", options));
            if (marker) return attributes(marker, true);
            if ((await list(key + "/", { ...options, delimiter: true, limit: 1 })).length) return dirStat();
            fail("ENOENT", path);
        }
        async function requireDir(path, options) {
            if (!(await stat(path, options)).isDirectory) fail("ENOTDIR", path);
        }
        function writable(path) { if (path === root) fail("EBUSY", "Unmount " + root + " in S3 settings."); }
        async function readFile(path, options = {}) {
            if (path === root) fail("EISDIR", path);
            let response;
            try { response = await request("GET", keyOf(path), options); }
            catch (error) {
                if (error.code === "ENOENT" && (await optional(stat(path, options)))?.isDirectory) fail("EISDIR", path);
                throw error;
            }
            return { bytes: new Uint8Array(await response.arrayBuffer()), mtime: attributes(response).mtime.getTime(),
                etag: response.headers.get("etag"), fileId: response.headers.get("x-amz-meta-susi-fileid"), mode: attributes(response).mode };
        }
        async function put(path, data, options, attr, condition) {
            writable(path);
            const mtime = attr.mtime ?? Date.now();
            const headers = { ...condition, "x-amz-meta-susi-mode": String(attr.mode), "x-amz-meta-susi-mtime": String(+mtime) };
            if (attr.fileId) headers["x-amz-meta-susi-fileid"] = attr.fileId;
            if (attr.atime != null) headers["x-amz-meta-susi-atime"] = String(+attr.atime);
            const response = await request("PUT", keyOf(path) + (attr.isDirectory ? "/" : ""), { ...options, headers, body: data });
            return { mtime: +mtime, etag: response.headers.get("etag") };
        }
        function match(etag) {
            if (!etag) fail("EIO", "Expose the ETag response header in the S3 server's CORS settings.");
            return { "if-match": etag };
        }
        async function mkdir(path, options = {}) {
            const existing = await optional(stat(path, options));
            if (existing) {
                if (!existing.isDirectory) fail(options.recursive ? "ENOTDIR" : "EEXIST", path);
                if (!options.recursive) fail("EEXIST", path);
                return;
            }
            if (options.recursive) await mkdir(parent(path), options);
            else await requireDir(parent(path), options);
            await put(path, new Uint8Array(), options, { ...dirStat(), mtime: Date.now(), mode: options.mode ?? 0o755 }, { "if-none-match": "*" });
        }
        async function change(path, transform, options, needContents) {
            writable(path);
            if (options.directory) {
                await mkdir(path, { ...options, recursive: options.implicitParents && !options.exclusive });
                return;
            }
            if (options.implicitParents) await mkdir(parent(path), { ...options, recursive: true });
            else await requireDir(parent(path), options);
            const existing = await optional(stat(path, options));
            if (existing && options.exclusive) fail("EEXIST", path);
            if (existing?.isDirectory) fail("EISDIR", path);
            const needsRead = needContents || options.expectedFile || options.expectedValue !== undefined;
            const original = existing && needsRead ? await readFile(path, options) : null;
            const previous = original && fileValue(original.bytes);
            if (options.expectedValue !== undefined && previous !== options.expectedValue) fail("ESTALE", "The file changed: " + path);
            if (options.expectedFile && (!original || original.mtime !== options.expectedFile.mtime ||
                original.bytes.length !== options.expectedFile.bytes.length || !original.bytes.every((v, i) => v === options.expectedFile.bytes[i]))) {
                fail("ESTALE", "The file changed: " + path);
            }
            const value = transform(original ? previous : undefined);
            if (needContents && original && value === previous) return { value, mtime: original.mtime };
            const conditions = original ? match(original.etag) : !existing ? { "if-none-match": "*" } : {};
            const attrs = { mode: options.mode ?? existing?.mode ?? 0o644, fileId: existing?.fileId || crypto.randomUUID(),
                mtime: options.mtime ?? Math.max(Date.now(), +(existing?.mtime ?? 0) + 1) };
            let result;
            try { result = await put(path, await bytes(value), options, attrs, conditions); }
            catch (error) {
                if (options.exclusive && error.code === "ESTALE") fail("EEXIST", path);
                throw error;
            }
            return { ...result, value };
        }
        async function write(path, data, options = {}) {
            if (options.append) {
                const extra = await bytes(data);
                const result = await change(path, old => new Blob([old ?? "", extra]), options, true);
                return options.returnMtime ? result?.mtime : undefined;
            }
            const result = await change(path, () => data, options, false);
            return options.returnMtime ? result?.mtime : undefined;
        }
        async function entries(path, options = {}, recursive = false) {
            await requireDir(path, options);
            const prefix = keyOf(path) ? keyOf(path) + "/" : "";
            const result = new Set();
            for (const key of await list(prefix, { ...options, delimiter: !recursive })) {
                const relative = key.slice(prefix.length);
                if (!relative) continue;
                result.add(relative);
                if (recursive) for (let i = relative.indexOf("/"); i >= 0; i = relative.indexOf("/", i + 1)) result.add(relative.slice(0, i + 1));
            }
            return [...result].sort();
        }
        async function rm(path, options = {}) {
            writable(path);
            const entry = await optional(stat(path, options));
            if (!entry) {
                if (!options.force) fail("ENOENT", path);
                return;
            }
            if (options.fileOnly && entry.isDirectory) fail("EISDIR", path);
            if (options.directory && !entry.isDirectory) fail("ENOTDIR", path);
            const key = keyOf(path);
            if (entry.isDirectory) {
                const children = await entries(path, options, true);
                if (children.length && !options.recursive) fail("ENOTEMPTY", path);
                for (const child of children.reverse()) await request("DELETE", key + "/" + child, options);
            }
            let conditions = {};
            if (options.expectedFile) {
                const current = await readFile(path, options);
                const expected = options.expectedFile;
                if (current.mtime !== expected.mtime || current.bytes.length !== expected.bytes.length ||
                    !current.bytes.every((byte, i) => byte === expected.bytes[i])) fail("ESTALE", path);
                conditions = match(current.etag);
            }
            await request("DELETE", key + (entry.isDirectory ? "/" : ""), { ...options, headers: conditions });
        }
        async function openFile(path, options = {}) {
            if (path === root) fail("EISDIR", path);
            if (options.create) await write(path, "", { ...options, exclusive: true });
            const initial = await request("HEAD", keyOf(path), options);
            const fileId = initial.headers.get("x-amz-meta-susi-fileid");
            let etag = initial.headers.get("etag");
            function verify(id, tag) {
                if (fileId ? id !== fileId : tag !== etag) fail("ESTALE", "The open file was replaced: " + path);
            }
            if (options.truncate && !options.create) {
                const updated = await put(path, new Uint8Array(), options, { mode: attributes(initial).mode, fileId }, match(etag));
                etag = updated.etag;
            }
            async function modify(edit, attr = {}) {
                const current = await readFile(path, options);
                verify(current.fileId, current.etag);
                const data = edit(current.bytes);
                const updated = await put(path, data, options,
                    { mode: attr.mode ?? current.mode, mtime: attr.mtime, atime: attr.atime, fileId }, match(current.etag));
                etag = updated.etag;
            }
            function resize(original, size) {
                const data = new Uint8Array(size);
                data.set(original.subarray(0, size));
                return data;
            }
            return {
                async stat() {
                    const head = await request("HEAD", keyOf(path), options);
                    verify(head.headers.get("x-amz-meta-susi-fileid"), head.headers.get("etag"));
                    return attributes(head);
                },
                async read(offset, length) {
                    if (!length) return new Uint8Array();
                    const headers = { range: "bytes=" + offset + "-" + (offset + length - 1) };
                    try {
                        const res = await request("GET", keyOf(path), { ...options, headers });
                        verify(res.headers.get("x-amz-meta-susi-fileid"), res.headers.get("etag"));
                        const data = new Uint8Array(await res.arrayBuffer());
                        return res.status === 206 ? data : data.slice(offset, offset + length);
                    } catch (error) { if (error.code === "ERANGE") return new Uint8Array(); throw error; }
                },
                async write(offset, data, append) {
                    if (!data.byteLength) return 0;
                    await modify(original => {
                        if (append) offset = original.byteLength;
                        const out = resize(original, Math.max(original.byteLength, offset + data.byteLength));
                        out.set(data, offset);
                        return out;
                    });
                    return data.byteLength;
                },
                setMetadata: attr => modify(original => attr.size === undefined ? original : resize(original, attr.size), attr)
            };
        }
        return { stat, readFile, write, mkdir, rm, openFile, entries,
            test: () => list("", { delimiter: true, limit: 1 }),
            get: async path => fileValue((await readFile(path)).bytes),
            readBytes: async path => (await readFile(path)).bytes,
            readdir: async (path, opts) => (await entries(path, opts)).map(name => name.replace(/\/$/, "")),
            update: async (path, edit, opts = {}) => (await change(path, edit, opts, true))?.value,
            async setMetadata(path, attr) {
                writable(path);
                const current = await stat(path, attr);
                if (!current.isDirectory) return (await openFile(path, { guard: attr.guard })).setMetadata(attr);
                if (attr.size !== undefined) fail("EISDIR", path);
                await put(path, new Uint8Array(), attr, { ...current, mode: attr.mode ?? current.mode,
                    mtime: attr.mtime ?? current.mtime, atime: attr.atime ?? current.atime });
            }
        };
    }
    return { create, normalize };
})();
