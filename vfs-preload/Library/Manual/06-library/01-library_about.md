# About the Library

**Give your AI a memory you can edit.** The Library is a workplace for the texts that shape how [Chat](https://susi.ai/chat.html) answers questions and how the [Coding Agent](https://susi.ai/app_build_codingagent.html) builds. Start with predefined skills, edit them, write your own, or have SUSI generate a draft. In [Library Editor](02-library_editor.md), choose which files Library tools may use. Chat and all three Coding Agent profiles can search each shelf using those choices. Try [four Library searches](../10-reference/05-library-search.md) to see how a chat can use a checklist, find a Builder control, recall a decision, or look up a specification.

## What the shelves are for

| Shelf | What it holds |
| --- | --- |
| [**Builder Manual**](https://susi.ai/library_manual.html) | Instructions for SUSI Builder itself, including setup, workflows, and troubleshooting. |
| **Skills** | Reusable procedures or checklists that the AI can follow when the user asks for a matching task. |
| [**Interaction Notebook**](https://susi.ai/library_notebook.html) | Editable notes about past decisions and what you learned. Use **Create Notebook Entry** in Chat or Coding Agent to generate a document from a conversation. |
| [**Document Archive**](https://susi.ai/library_archive.html) | Reference documents you supply, organized into topic folders. Import a product manual, specification, or project brief as readable text. |

## Try a skill

Open [Library Editor](https://susi.ai/library_editor.html) and check `Skills/accessibility-review.md`. If it’s missing, choose **Add default skills** in [Skill Creator](06-library_skillcreator.md). Then attach an HTML file in Chat and ask “Review my page for keyboard accessibility.” SUSI can use the enabled skill as a checklist.

Write a procedure under **Skills** in Library Editor, or generate one from a web page in [Skill Creator](https://susi.ai/library_skillcreator.html). Review and enable the saved Markdown in Library Editor. To preserve a chat, use **Export Markdown** or **Export JSON** in [Chat](../02-chat.md).

## Where the Library lives

In **App Build Tools → File Explorer**, open `/Library/Manual/` to find the Markdown source. Numbered folders and files match the menu order. For example, `07-configuration/01-configuration_chat_models.md` covers Chat Models. The Manual browser and this About page read from the same workspace files, whether Builder is hosted or opened from disk. Skills are stored under `/Library/Skills/` and can be edited in [Library Editor](02-library_editor.md) alongside your notes, manual chapters, and archive documents.

Editing a chapter makes it your workspace’s copy. When you open an updated Builder, unchanged bundled chapters can receive revisions automatically. See [Builder Manual](04-library_manual.md) for how edits and updates interact.
