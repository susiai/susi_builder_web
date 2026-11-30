#!/usr/bin/env python3
"""Build the matching Unkernel SDK and release manifest for the static site."""
import argparse
import base64
import gzip
import hashlib
import json
from pathlib import Path
import re
import shutil
import subprocess
import tempfile

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("checkout", type=Path)
parser.add_argument("release", type=Path, help="GitHub release JSON for the checked-out tag")
parser.add_argument("output", type=Path, help="Published linux-runtime directory containing <tag>/ and the two images")
parser.add_argument("--esbuild", default="esbuild")
parser.add_argument("--binaryen", required=True, type=Path, help="Installed Binaryen JS module (index.js)")
parser.add_argument("--file-bundle", type=Path, help="Also write docs/linux-runtime/compatibility.js for local file testing before deployment")
args = parser.parse_args()
release = json.loads(args.release.read_text())
tag = release["tag_name"]
if not re.fullmatch(r"v[\w.-]+", tag):
    parser.error("Invalid Unkernel release tag")
dest = args.output.resolve() / tag
metadata = {asset["name"]: asset for asset in release["assets"]}
files = {}


def describe(path):
    with path.open("rb") as stream:
        digest = hashlib.file_digest(stream, "sha256").hexdigest()
    return {"size": path.stat().st_size, "sha256": digest}


for name in ("unkernel.wasm", "debian.erofs"):
    info = describe(dest / name)
    if metadata[name]["size"] != info["size"] or metadata[name]["digest"] != "sha256:" + info["sha256"]:
        parser.error(f"{name} does not match release {tag}")
    files[name] = info

banner = f"/*! Unkernel {tag} | Copyright 2026 Pooya Parsa | MIT, see LICENSE-MIT */"
with tempfile.TemporaryDirectory() as temp:
    js = Path(temp) / "js"
    shutil.copytree(args.checkout / "js", js, symlinks=True)
    shutil.copyfile(Path(__file__).with_name("unkernel-stacks.js"), js / "core" / "susi-stacks.js")
    for name in ["unkernel-create-append.patch", "unkernel-blob-disk.patch", "unkernel-apt-fetch.patch", "unkernel-asyncify.patch"]:
        patch = Path(__file__).with_name(name).resolve()
        subprocess.run(["patch", "-s", "-p1", "-i", str(patch)], cwd=js, check=True)
    build = [args.esbuild, "--bundle", "--platform=browser", "--format=iife", "--minify",
             "--target=es2022", "--define:import.meta.url=globalThis.location.href"]
    # Like upstream's npm build, inline the nested workers. Classic scripts also work from disk.
    for name, factory in [("cpu", "inlineCpuUrl"), ("worker", "inlineWorkerUrl")]:
        entry = f"web-{name}-entry.ts"
        code = subprocess.check_output([*build, js / "web" / entry], text=True)
        starter = js / "web" / f"{name}.ts"
        source = starter.read_text()
        marker = f'new Worker(new URL("./{entry}", import.meta.url), {{ type: "module",'
        if source.count(marker) != 1:
            raise ValueError(f"Unexpected worker entry in {starter.name}")
        starter.write_text(source.replace(marker, f'new Worker({factory}({json.dumps(code)}), {{'))
    entry = js / "terminal-sdk.ts"
    entry.write_text('export { createKernel, checkSupport } from "./web.ts";')
    subprocess.run([*build, entry, "--global-name=SusiUnkernelSDK", f"--banner:js={banner}",
                    f"--outfile={dest / 'terminal-sdk.js'}"], check=True)
    for notice in ["LICENSE", "LICENSE-MIT", "THIRD-PARTY.md"]:
        shutil.copyfile(args.checkout / notice, dest / notice)

files["terminal-sdk.js"] = describe(dest / "terminal-sdk.js")
compat = dest / "unkernel-asyncify.wasm"
subprocess.run(["node", Path(__file__).with_name("build-unkernel-asyncify.mjs"), args.binaryen,
                dest / "unkernel.wasm", compat], check=True)
files[compat.name] = describe(compat)
manifest = {"tag": tag, "files": files}
(args.output / "release.json").write_text(json.dumps(manifest, indent=2) + "\n")
if args.file_bundle:
    packed = {name: base64.b64encode(gzip.compress((dest / name).read_bytes(), mtime=0)).decode("ascii")
              for name in ("terminal-sdk.js", compat.name)}
    args.file_bundle.parent.mkdir(parents=True, exist_ok=True)
    args.file_bundle.write_text("globalThis.susiLinuxFileRelease = " + json.dumps({"release": manifest, "gzip": packed}) + ";\n")
