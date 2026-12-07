#!/usr/bin/env python3
"""Package the default workspace for hosted and local-file Builder pages."""

import argparse
import base64
import json
import re
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "vfs-preload"
SCRIPT_HEADER = (
    "// Packaged VFS defaults from vfs-preload/ for local-file pages and static hosts.\n"
    "(globalThis.document?.currentScript || globalThis).susiSource("
)
EDITIONS_HEADER = (
    "// Published Builder Manual editions. Keep previous editions for workspace upgrades.\n"
    "(globalThis.document?.currentScript || globalThis).susiSource("
)


def manual_editions(entries):
    # This history is shipped data. Rebuilding it from today's Markdown alone would
    # lose the exact earlier texts needed to distinguish defaults from user edits.
    history = ROOT / "docs/manual-editions.js"
    script = history.read_text(encoding="utf-8")
    if not script.startswith(EDITIONS_HEADER) or not script.endswith(");\n"):
        raise ValueError(f"Invalid edition history in {history}")
    editions = json.loads(script[len(EDITIONS_HEADER):-3])
    published = {}
    for edition in editions:
        published.update(edition)
    prefix = "Library/Manual/"
    current = {}
    for entry in entries:
        path = entry[0]
        if path.startswith(prefix) and path.endswith(".md"):
            current[path[len(prefix):]] = base64.b64decode(entry[1]).decode("utf-8")
    changes = {path: current.get(path) for path in sorted(published.keys() | current.keys())
               if published.get(path) != current.get(path)}
    if changes:
        editions.append(changes)
    return editions


def workspace_entries():
    for path in SOURCE.rglob("*"):
        relative = path.relative_to(SOURCE)
        # This README describes the old Chat Terminal repository. It is not a workspace file.
        if relative.as_posix() == "Apps/README.md" or any(
            part in {".DS_Store", ".gitkeep"} or part.endswith("~") for part in relative.parts
        ):
            continue
        name = relative.as_posix()
        if path.is_dir():
            yield [name + "/"]
        elif path.is_file():
            yield [name, base64.b64encode(path.read_bytes()).decode("ascii")]


def sync_files(generated, check):
    stale = []
    for name, contents in generated.items():
        path = ROOT / name
        if path.exists() and path.read_text(encoding="utf-8") == contents:
            continue
        if check:
            stale.append(name)
        else:
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(contents, encoding="utf-8")
    return stale


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="Check the package without writing it.")
    args = parser.parse_args()

    definitions = json.loads((SOURCE / "config.json").read_text(encoding="utf-8"))["agentDefinitions"]
    seeds = {}
    for name, definition in definitions.items():
        if not re.fullmatch(r"[a-zA-Z0-9_-]+", name):
            raise ValueError(f"Invalid agent definition name: {name}")
        prompts = {key: value for key, value in definition.items() if key != "system"}
        seeds[f"vfs-preload/Agents/{name}.json"] = json.dumps(prompts, ensure_ascii=False, indent=2) + "\n"
    # Isolated chat apps and older workspaces also need the seeds when opened from disk.
    defaults = "// Generated from vfs-preload/config.json.\nconst defaultAgentDefinitions = "
    system_definitions = {name: data for name, data in definitions.items() if data.get("system") is True}
    seeds["docs/js/agent-defaults.js"] = defaults + json.dumps(system_definitions, ensure_ascii=False, indent=2) + ";\n"
    terminal = defaults + json.dumps({"chat": definitions["chat"]}, ensure_ascii=False, indent=2) + ";\n"
    for script in ("workspace-config-store.js", "agent-definitions.js"):
        terminal += (ROOT / "docs/js" / script).read_text(encoding="utf-8")
    seeds["vfs-preload/Apps/chat-terminal/js/agent-definitions.js"] = terminal
    stale = sync_files(seeds, args.check)

    entries = sorted(workspace_entries(), key=lambda entry: entry[0])
    editions = manual_editions(entries)
    vfs = (ROOT / "docs/js/vfs.js").read_text(encoding="utf-8")
    vfs, count = re.subn(r"const bundledManualEdition = \d+;",
                         f"const bundledManualEdition = {len(editions) - 1};", vfs)
    if count != 1:
        raise ValueError("Missing or duplicate manual edition in docs/js/vfs.js")
    generated = {
        # ASCII escapes preserve exact text even when a local page has no declared charset.
        "docs/manual-editions.js": EDITIONS_HEADER + json.dumps(editions, indent=2) + ");\n",
        "docs/js/vfs.js": vfs,
        "docs/vfs-preload.json": json.dumps([entry[0] for entry in entries], ensure_ascii=False, indent=2) + "\n",
        "docs/vfs-preload.js": SCRIPT_HEADER + json.dumps(entries, ensure_ascii=False, indent=2) + ");\n",
    }
    stale += sync_files(generated, args.check)
    if stale:
        parser.error(f"Run python3 tools/sync-vfs-preload.py to refresh {', '.join(stale)}")


if __name__ == "__main__":
    main()
