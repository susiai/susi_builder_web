// Build the single-CPU kernel used by browsers without native stack switching.
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

const [binaryenPath, input, output] = process.argv.slice(2);
const { default: binaryen } = await import(pathToFileURL(resolve(binaryenPath)));
const kernel = binaryen.readBinary(readFileSync(input));
kernel.setFeatures(kernel.getFeatures() | binaryen.Features.MultiMemory);
binaryen.setPassArgument("asyncify-imports", [
    "unkernel.wasm_switch_to", "unkernel.wasm_snapshot_point",
    "wasi_snapshot_preview1.poll_oneoff", "wasi_snapshot_preview1.sched_yield", "wasi_snapshot_preview1.proc_exit"
].join(","));
binaryen.setPassArgument("asyncify-in-secondary-memory", "1");
binaryen.setPassArgument("asyncify-secondary-memory-size", "16");
kernel.runPasses(["asyncify"]);
kernel.addMemoryExport("asyncify_memory", "asyncify_memory");
binaryen.setOptimizeLevel(1);
kernel.optimize();
writeFileSync(output, kernel.emitBinary());
kernel.dispose();
