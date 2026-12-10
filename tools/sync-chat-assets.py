#!/usr/bin/env python3
"""Refresh shared Chat resources in Builder's offline template bundle."""

import argparse
import base64
import json
import subprocess
from pathlib import Path


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="Check the bundle without writing it.")
    args = parser.parse_args()

    root = Path(__file__).resolve().parents[1]
    bundle = root / "docs/js/template-static.js"
    original = bundle.read_text(encoding="utf-8")
    header, opening, data = original.partition("document.currentScript.susiSource(")
    closing = ");\n"
    if not opening or not data.endswith(closing):
        parser.error("Unexpected format in docs/js/template-static.js")
    resources = {}
    for path, section in (("docs/configuration_chat_models.html", "chat model settings"), ("docs/chat.html", "chat intro"),
                          ("docs/chat.html", "timeline help"), ("docs/configuration_tools.html", "tool settings")):
        marker = f"<!-- shared {section} -->"
        parts = (root / path).read_text(encoding="utf-8").split(marker)
        if len(parts) != 3 or not parts[1].strip():
            parser.error(f"Missing shared {section} in {path}")
        fragment = marker + parts[1] + marker
        if section == "chat intro":
            chat_intro = fragment
        resources[path] = resources.get(path, "") + fragment
    # Both native pages include the intro in their initial HTML, including when opened from disk.
    agent_page = root / "docs/app_build_codingagent.html"
    agent_html = agent_page.read_text(encoding="utf-8")
    sections = agent_html.split("<!-- shared chat intro -->")
    if len(sections) != 3:
        parser.error("Missing shared chat intro in docs/app_build_codingagent.html")
    updated_agent = sections[0] + chat_intro + sections[2]
    if updated_agent != agent_html:
        if args.check:
            parser.error("Run python3 tools/sync-chat-assets.py to refresh the Coding Agent intro")
        agent_page.write_text(updated_agent, encoding="utf-8")
    # Use the same asset declarations as the hosted builder. Wrapped scripts can be read directly on file://.
    catalog = json.loads(subprocess.check_output([
        "node", "-e", "require('./docs/templates/catalog.js'); process.stdout.write(JSON.stringify(templateCatalog))"
    ], cwd=root))
    for group in catalog.values():
        for package in group if isinstance(group, list) else [group]:
            if not isinstance(package, dict):
                continue
            for file in package.get("files", []):
                path = file["source"]
                if path.endswith(".js") and not file.get("rawScript"):
                    continue
                contents = (root / path).read_bytes()
                resources[path] = base64.b64encode(contents).decode("ascii") if file.get("binary") else contents.decode("utf-8")

    updated = header + opening + json.dumps(resources, ensure_ascii=False, indent=2, sort_keys=True) + closing
    if updated != original:
        if args.check:
            parser.error("Run python3 tools/sync-chat-assets.py to refresh the bundle")
        bundle.write_text(updated, encoding="utf-8")


if __name__ == "__main__":
    main()
