// Binaryen saves WebAssembly frames in a second memory, outside Linux RAM.
// Each parked Linux task owns a copy of its live frames. The running task
// uses the scratch memory until it yields, so many tasks can share one VM.
class AsyncifyStacks {
    constructor(getExports) {
        this.getExports = getExports;
    }

    suspending(placeholder, call) {
        return (...args) => {
            const ex = this.getExports();
            if (ex.asyncify_get_state() === 2) {
                ex.asyncify_stop_rewind();
                return this.resumeValue;
            }
            const result = call(...args);
            if (!(result instanceof Promise)) return result;
            this.pending = result;
            const header = new DataView(ex.asyncify_memory.buffer);
            header.setUint32(0, 8, true);
            header.setUint32(4, header.byteLength, true);
            ex.asyncify_start_unwind(0);
            return placeholder;
        };
    }

    promising(entry) {
        return async (...args) => {
            const ex = this.getExports();
            const scratch = new Uint8Array(ex.asyncify_memory.buffer);
            const header = new DataView(scratch.buffer);
            for (;;) {
                const result = entry(...args);
                if (ex.asyncify_get_state() === 0) return result;
                ex.asyncify_stop_unwind();
                const frames = scratch.slice(0, header.getUint32(0, true));
                const pending = this.pending;
                this.pending = undefined;
                // A discarded kernel task rejects here and never re-enters Wasm.
                this.resumeValue = await pending;
                scratch.set(frames);
                ex.asyncify_start_rewind(0);
            }
        };
    }
}

export function kernelStacks(module, getExports) {
    if (WebAssembly.Module.exports(module).some(e => e.name === "asyncify_memory" && e.kind === "memory")) {
        return new AsyncifyStacks(getExports);
    }
    if (typeof WebAssembly.Suspending !== "function" || typeof WebAssembly.promising !== "function") {
        throw new Error("This kernel requires JSPI. Load the Asyncify kernel for this browser.");
    }
    return {
        suspending: (_placeholder, fn) => new WebAssembly.Suspending(fn),
        promising: fn => WebAssembly.promising(fn)
    };
}
