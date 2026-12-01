#!/usr/bin/env python3
"""Refresh shared Chat resources in Builder's offline template bundle."""

import argparse
import json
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
    resources = json.loads(data.removesuffix(closing))

    for old_path in ("docs/models.html", "docs/tools.html", "docs/coding_agent.html"):
        resources.pop(old_path, None)

    for path, section in (("docs/configuration_models.html", "chat model settings"), ("docs/chat.html", "chat intro"),
                          ("docs/configuration_tools.html", "tool settings")):
        marker = f"<!-- shared {section} -->"
        parts = (root / path).read_text(encoding="utf-8").split(marker)
        if len(parts) != 3 or not parts[1].strip():
            parser.error(f"Missing shared {section} in {path}")
        resources[path] = marker + parts[1] + marker
    # Both native pages include the intro in their initial HTML, including when opened from disk.
    resources.pop("docs/build_codingagent.html", None)
    agent_page = root / "docs/build_codingagent.html"
    agent_html = agent_page.read_text(encoding="utf-8")
    sections = agent_html.split("<!-- shared chat intro -->")
    if len(sections) != 3:
        parser.error("Missing shared chat intro in docs/build_codingagent.html")
    updated_agent = sections[0] + resources["docs/chat.html"] + sections[2]
    if updated_agent != agent_html:
        if args.check:
            parser.error("Run python3 tools/sync-chat-assets.py to refresh the Coding Agent intro")
        agent_page.write_text(updated_agent, encoding="utf-8")
    icon_paths = {path for path in resources if path.startswith("docs/icons/")}
    icon_paths.add("docs/icons/action-edit-delete-active.svg")
    for path in (
        "LICENSE",
        "docs/css/webstation.css", "docs/templates/base.css", "docs/templates/kanban.css", "docs/templates/kanban.json",
        *sorted(icon_paths),
        "docs/css/context-help.css", "docs/css/chat-model-settings.css", "docs/js/chat-model-settings.js",
        "docs/js/system-prompt-settings.js", "docs/js/system-prompt-form.js",
        "docs/js/context-help.js", "docs/js/select-picker.js",
        "docs/js/vendor/interestfor-1.0.14.min.js", "docs/js/vendor/interestfor-LICENSE.txt",
        "docs/css/chat.css", "docs/templates/chat.css", "docs/js/model-progress.js",
        "docs/css/chat-renderer.css", "docs/js/chat-renderer.js", "docs/js/chat-session.js",
        "docs/js/chat-services.js", "docs/js/chat-workbench.js",
        "docs/js/coding-agent-chat.js", "docs/js/coding-agent-workspace.js",
        "docs/js/chat-file-review.js", "docs/js/conversation-store.js", "docs/js/document-attachments.js", "docs/js/skills.js", "docs/js/library-search.js",
        "docs/js/vendor/diff-8.0.4.min.js", "docs/js/vendor/diff-LICENSE.txt",
        "docs/js/chat-workspace.js", "docs/js/chat-app.js", "docs/js/vfs.js", "docs/js/vfs-projects.js",
        "docs/js/workstation-tools.js", "docs/js/workstation-state.js",
        "docs/js/agent-settings.js", "docs/js/file-search.js", "docs/js/vendor/re2js-LICENSE.txt",
        "docs/js/tool-registry.js", "docs/js/agent-runtime.js", "docs/js/webfetch.js", "docs/js/tool-settings.js", "docs/css/tools.css",
        "docs/js/vendor/highlight-LICENSE.txt", "docs/js/vendor/mermaid-LICENSE.txt",
        "docs/js/workspace-runner.js", "docs/js/python-runner.js",
        "docs/js/transformer-model-assets.js", "docs/js/lfm3-webgl2.js", "docs/js/llm-local.js",
    ):
        resources[path] = (root / path).read_text(encoding="utf-8")

    updated = header + opening + json.dumps(resources, ensure_ascii=False, indent=2, sort_keys=True) + closing
    if updated != original:
        if args.check:
            parser.error("Run python3 tools/sync-chat-assets.py to refresh the bundle")
        bundle.write_text(updated, encoding="utf-8")


if __name__ == "__main__":
    main()
