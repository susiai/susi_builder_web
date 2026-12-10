# Library Editor

Open [Library → Library Editor](https://susi.ai/library_editor.html) to edit the texts that Builder reads from your Library. The Explorer starts inside `/Library/`. For example, open **Notebook → Decisions.md** to edit the workspace file `/Library/Notebook/Decisions.md`.

| Folder | What to edit |
| --- | --- |
| [Builder Manual](04-library_manual.md) | Builder’s local Markdown chapters. Keep their numbered names and opening headings so the Manual browser can find and label them. |
| Skills | Reusable Markdown procedures. Check a file in this folder to make it available to skill search. |
| [Interaction Notebook](05-library_notebook.md) | Markdown notes and knowledge stories. Use a heading on the first line to give a note a title in the browser. |
| [Document Archive](03-library_archive.md) | Reference documents organized by topic. Edit the extracted text here. Use Document Archive to import PDFs or Office files. |

Open **Thinking…** during a chat reply to watch reasoning text from a model that shares it. The disclosure can stay closed while you work.

## Choose which files Library tools may use

Use the checkbox beside a filename to publish it to Library tools in your workspace. Library tools ignore unchecked files. You can read and edit a file with its switch in either position. The info button above the file tree explains publishing.

Each file has its own switch, including plain text, nested documents, and files with the same name on different shelves. Manual, Notebook, and Archive files start enabled. The Archive upload checkbox lets you turn tool access off for a batch. Skills keep their individual activation settings.

A folder’s checkbox summarizes the files in it and its subfolders. A checkmark means all files are enabled, a dash means some are enabled, and an empty box means none are enabled. Click a checked folder to turn all its files off. Click an unchecked or mixed folder to turn all its files on. Empty folders have an inactive checkbox.

For example, check `Skills/accessibility-review.md`, then ask Chat to review a page for keyboard accessibility. The `search_skills` tool can return up to three matching enabled skills. It ranks words in titles and filenames above body matches. Tool availability also depends on the active profile and [Robot Profiles](../05-robot-build-tools/02-robot_profiles.md). All four Library searches use the current checkboxes for each new lookup. After saving an edit or renaming a file, search again to retrieve the current text and path. In Chat or Coding Agent, expand a Library search result to read its excerpt and open the source in Library Editor. Earlier messages retain the results returned at the time.

Renaming a file or moving its folder within the Library carries its selection to the new path. Copies use the destination shelf’s default. Deleting a file clears its selection.

## Create and edit a note

The Explorer sorts files and folders together by name at each level.

1. Open the context menu on **Notebook** with a right-click or Shift+F10. Choose **New file**, then enter `Decisions.md`.
2. Type `# Project decisions` on the first line and write the note below it. Choose **Save file**, or press Ctrl+S or Command+S.
3. Open or reload **Library → Interaction Notebook** to read the saved note as formatted Markdown.

Click or double-click a filename to open it. You can also tap it or activate it with the keyboard. You can keep several files open in tabs. File chat, selection-based edits, undo, and dictation work as described in [Code Studio](../05-build-tools/03-app_build_codestudio.md).

Open the **Keyboard shortcuts** info button (ⓘ) at the right end of the toolbar for File chat, Explorer, and the full text editor reference. Ctrl+I or Command+I opens File chat for a saved text file. Press Space on a focused publishing checkbox to toggle the file or folder.

Each editor remembers its own tabs, drafts, and expanded folders. Saving updates the same workspace file in either editor. If another tab changes that file, review your draft against the latest saved version before trying to save it again.
