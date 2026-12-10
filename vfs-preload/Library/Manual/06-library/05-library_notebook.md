# Interaction Notebook

Open [Library → Interaction Notebook](https://susi.ai/library_notebook.html) to read notes saved in `/Library/Notebook/`. It uses the same two-pane browser as [Builder Manual](04-library_manual.md). Select an entry from the list to read the formatted Markdown. Copy the page address to return to a particular note.

## Create an entry from a conversation

1. Open a conversation in [Chat](../02-chat.md) or [Coding Agent](../05-build-tools/01-app_build_codingagent.md). When the reply and any queued prompts have finished, choose **Create Notebook Entry** below the conversation.
2. Interaction Notebook opens in the same tab. The selected model receives the conversation with the **chat-summary** definition and a request to write the entry. Watch the essay appear in the draft field under a local date and time, such as `2026-12-01-14-35-08.md`. Keep the page open while it writes.
3. When the essay is complete, Builder saves it under `/Library/Notebook/` and asks the model for a filename using the **chat-title** definition. If the name already exists, Builder adds a number. If naming fails, the timestamp identifies the saved file.
4. Choose **Edit in Library Editor** to open that exact file. For example, you can correct a technical detail or add a decision made after the conversation.

To change what future entries emphasize or how they are named, edit the prompts in [Robot Profiles](../05-robot-build-tools/02-robot_profiles.md). If generation stops before the essay is saved, you can copy the visible draft or return to the conversation and choose **Create Notebook Entry** again.

## Add or edit a Markdown file

Generated entries and manually added Notebook files are enabled for Library tools by default. Clear a file’s checkbox in [Library Editor](02-library_editor.md) to exclude it from tool lookups.

In [File Explorer](../05-build-tools/04-app_build_explorer.md), open `/Library/` and create `Notebook` if needed. Add a `.md` file to that folder or a subfolder, then open or reload Interaction Notebook. The browser uses the first Markdown heading as the entry’s title. Use [Library Editor](02-library_editor.md) to edit the file. A relative Markdown link to another note opens inside Interaction Notebook.
