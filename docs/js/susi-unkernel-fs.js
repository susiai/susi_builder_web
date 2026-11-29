"use strict";

// Paths on the 9P wire are canonical and absolute within each export.
function createSusiFs(vfs, root = "/", { guard, signal, changed = () => {} } = {}) {
    const fs = vfs.fileSystem;
    const readOptions = { checkGeneration: true, guard };
    const base = fs.resolvePath("/", root);
    const fail = (code, message) => { throw Object.assign(new Error(message), { code }); };

    function resolve(path, mutable = false) {
        if (typeof path !== "string" || !path.startsWith("/") || fs.resolvePath("/", path) !== path) {
            fail("EINVAL", "Invalid mount path");
        }
        if (mutable && path === "/") fail("EBUSY", "Mount root");
        return fs.resolvePath(base, path.slice(1));
    }

    async function access(operation, notify = false) {
        signal?.throwIfAborted();
        if (vfs.wasReset) fail("ESTALE", "The SUSI workspace was reset");
        try {
            const result = await operation();
            if (notify) changed();
            return result;
        } catch (error) {
            if (error?.name === "QuotaExceededError") fail("ENOSPC", error.message);
            if (error?.name === "AbortError") fail("EINTR", error.message);
            throw error; // The SDK returns known errno codes and logs unexpected errors as EIO.
        }
    }

    function attributes(stat) {
        return { type: stat.isDirectory ? "dir" : "file", mode: stat.mode, size: stat.size,
            uid: 1000, gid: 1000, mtimeMs: stat.mtime.getTime(), atimeMs: (stat.atime ?? stat.mtime).getTime() };
    }

    function metadata({ uid, gid, size, mode, mtimeMs, atimeMs }) {
        if ((uid !== undefined && uid !== 1000) || (gid !== undefined && gid !== 1000)) {
            fail("EOPNOTSUPP", "SUSI files have a fixed owner");
        }
        if (size !== undefined && (!Number.isSafeInteger(size) || size < 0)) fail("EINVAL", "Invalid size");
        return { size, mode: mode === undefined ? undefined : mode & 0o7777, mtime: mtimeMs, atime: atimeMs };
    }

    async function open(path, flags, options) {
        const file = await access(() => fs.openFile(resolve(path), { guard, truncate: flags.truncate, ...options }),
            flags.truncate || options?.create);
        return {
            read: (offset, length) => access(() => {
                if (!flags.read) fail("EBADF", "File opened for writing only");
                return file.read(offset, length);
            }),
            ...(flags.write && { write: (offset, data) => access(() => file.write(offset, data, flags.append), true) }),
            getattr: () => access(async () => attributes(await file.stat())),
            setattr: attr => access(() => {
                if (attr.size !== undefined && !flags.write) fail("EBADF", "File opened for reading only");
                return file.setMetadata(metadata(attr));
            }, true),
            fsync: async () => { await access(() => file.stat()); } // Writes already await their IDB commit.
        };
    }

    return {
        getattr: path => access(async () => attributes(await fs.stat(resolve(path), readOptions))),
        readdir: path => access(async () => {
            const key = resolve(path);
            const names = await fs.readdir(key, readOptions);
            const entries = await Promise.all(names.map(async name => {
                try {
                    const child = (path === "/" ? "" : path) + "/" + name;
                    const stat = await fs.stat(resolve(child), readOptions);
                    return { name, type: stat.isDirectory ? "dir" : "file" };
                } catch (error) {
                    if (error.code !== "ENOENT") throw error;
                }
            }));
            return entries.filter(Boolean);
        }),
        statfs: async () => {
            const estimate = await globalThis.navigator?.storage?.estimate?.();
            if (!Number.isFinite(estimate?.quota) || !Number.isFinite(estimate.usage)) return {};
            const bsize = 4096;
            return { bsize, blocks: Math.floor(estimate.quota / bsize),
                bfree: Math.max(0, Math.floor((estimate.quota - estimate.usage) / bsize)) };
        },
        open,
        create: (path, mode, append = false) => open(path, { read: true, write: true, append }, { create: true, mode: mode & 0o7777 }),
        mkdir: (path, mode) => access(() => fs.mkdir(resolve(path, true), { mode: mode & 0o7777, guard }), true),
        remove: (path, dir) => access(() => fs.rm(resolve(path, true) + (dir ? "/" : ""), { fileOnly: !dir, guard }), true),
        rename: (from, to) => access(() => fs.mv(resolve(from, true), resolve(to, true), { guard }), true),
        setattr: (path, attr) => access(() => fs.setMetadata(resolve(path), { ...metadata(attr), guard }), true)
    };
}
