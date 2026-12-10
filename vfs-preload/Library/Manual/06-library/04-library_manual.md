# Builder Manual

Open [Library → Builder Manual](https://susi.ai/library_manual.html) to read the SUSI Builder manual. The chapter list follows the main menu. Choose a chapter on the left to read it on the right. On smaller screens the chapter list sits above the document. Use the back and forward buttons to revisit chapters, or copy the page address to return to the selected chapter.

## How chapters are organized

Builder reads the Markdown files in `/Library/Manual/` when the Manual page opens. Numbered folders match menu groups such as **App Build Tools**, **Library**, and **Configuration**. The first Markdown heading in a file becomes the visible chapter title. A folder’s `index.md` provides its title and overview. Pages outside the main menu appear under **Reference**.

**Library → About** uses the same viewer to open `06-library/01-library_about.md` directly. Editing that chapter updates the content of both views when they reload.

For example, the Chat Models chapter is `07-configuration/01-configuration_chat_models.md`, which corresponds to `configuration_chat_models.html`. The two-digit prefixes set the order, and the rest of the filename matches the Builder page. Links between chapters open inside Manual. Links to Builder pages open the corresponding tool in the current installation.

On upgrade, Builder moves chapters with previous filenames to the new paths and keeps their contents. Bookmarks to the previous chapter names still open the corresponding chapter.

## Edit or add a chapter

Manual files are enabled for Library tools by default. Clear a file’s checkbox in [Library Editor](02-library_editor.md) to exclude it from tool lookups.

Open `/Library/Manual/` in [File Explorer](../05-build-tools/04-app_build_explorer.md) or [Library Editor](02-library_editor.md). Give a new Markdown file a numeric prefix and an opening heading, then reload Manual to see it in the chapter list. For a new group, use a numbered folder with an `index.md` heading. Keep any earlier unnumbered copies in File Explorer for reference or copy your edits into the matching chapter.

## What happens when Builder updates?

Open or reload a workspace page after installing a Builder update. Builder adds newly published chapters and refreshes a chapter if its text still matches a known bundled version. A chapter you edited keeps your wording. A chapter you deleted or moved stays at the location you chose or remains deleted. Your own chapters and file activation choices stay in place.

For example, if you add team-specific backup steps to the Workspace chapter, future releases keep that copy. Keep team instructions in a separate chapter if you want the bundled Workspace chapter to continue receiving revisions.

**Reset Default Files** in [Workspace](../07-configuration/09-configuration_workspace.md) restores the bundled Markdown files and other defaults at their original paths. Save a separate copy of your edits before using it.
