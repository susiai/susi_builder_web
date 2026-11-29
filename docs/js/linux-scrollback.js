"use strict";

async function openLinuxScrollback(vfs, terminal, report) {
    // Two PTYs may share Debian, but their xterm buffers are independent snapshots.
    const ready = Promise.withResolvers();
    const closed = Promise.withResolvers();
    const saved = navigator.locks.request("susi-linux-history:" + vfs.databaseName, { ifAvailable: true }, async lock => {
        if (!lock) {
            report("Another terminal is saving the shared history. This shell keeps its output on screen.");
            ready.resolve();
            return;
        }
        const history = await readLinuxScrollback(vfs, terminal, report);
        ready.resolve({ ...history, close: () => { closed.resolve(); return saved; } });
        await closed.promise;
        await history.flush();
    });
    saved.catch(ready.reject);
    return ready.promise;
}

// Persist the rendered normal screen. Full-screen applications have a separate xterm buffer.
async function readLinuxScrollback(vfs, terminal, report) {
    const path = "/.webstation/linux-terminal.txt";
    const limit = 256 * 1024;
    let previous = "";
    try {
        const file = await vfs.fileSystem.openFile(path);
        const { size } = await file.stat();
        const bytes = await file.read(Math.max(0, size - 4 * limit), Math.min(size, 4 * limit));
        // This is an editable workspace file. Only printable text and line breaks may reach xterm.
        previous = new TextDecoder().decode(bytes).slice(-limit)
            .replace(/\r\n/g, "\n").replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f]/g, "");
    } catch (error) {
        if (error.code !== "ENOENT") throw error;
    }
    if (previous) {
        await new Promise(resolve => terminal.write(previous.replace(/\n/g, "\r\n") +
            "\r\n── New Bash session ──\r\n", resolve));
    }

    let dirty = false;
    let pending;
    function flush() {
        if (!dirty || vfs.wasReset) return pending;
        dirty = false;
        const buffer = terminal.buffer.normal;
        const parts = [];
        let length = 0;
        // Work backwards to bound the cost even for very wide terminals. Rejoin soft wraps.
        for (let i = buffer.length - 1; i >= 0 && length < limit; i--) {
            const wraps = buffer.getLine(i + 1)?.isWrapped;
            const row = buffer.getLine(i).translateToString(!wraps);
            if (!parts.length && !row && i > buffer.baseY + buffer.cursorY) continue;
            const part = row + (parts.length && !wraps ? "\n" : "");
            parts.push(part);
            length += part.length;
        }
        const text = parts.reverse().join("").slice(-limit);
        if (text === previous) return pending;
        previous = text;
        // Each call starts a VFS transaction immediately, in render order (also during pagehide).
        const write = vfs.fileSystem.write(path, text, { implicitParents: true, mode: 0o600 })
            .then(() => report(""), error => {
                if (previous === text) previous = undefined;
                if (!vfs.wasReset) report("Could not save Linux terminal history. " + error.message);
            }).finally(() => {
                if (pending !== write) return;
                pending = undefined;
                if (dirty) return flush();
            });
        pending = write;
        return write;
    }
    return {
        changed() {
            dirty = true;
            if (!pending) flush();
        },
        flush
    };
}
