# File Explorer and the virtual file system

[File Explorer](https://susi.ai/app_build_explorer.html) browses the files stored by Builder in this browser. The virtual file system (VFS) has a root folder labeled `/`. You can preview, upload, download, organize, and edit files. Start here to locate a chat JSON file, app asset, bundled manual, or workspace configuration.

## Where to look

| Workspace path | Contents |
| --- | --- |
| `/Apps/` | App projects, normally with an `index.html` in each app folder |
| `/Chat/` | Saved conversations from Chat’s timeline in JSON |
| `/Library/Manual/` | The bundled manual, as numbered Markdown files organized by menu group |
| `/Library/Notebook/` | Your Markdown notes, if present, shown in Library → Interaction Notebook |
| `/Library/Archive/<topic>/` | Reference documents imported as text or Markdown in [Library → Document Archive](../06-library/03-library_archive.md) |
| `/Library/Skills/` | Markdown procedures managed in Library Editor |
| `/Models/` | Downloaded browser model assets |
| `/bin/` | Scripts also visible in Linux Terminal |
| `/config.json` | Workspace configuration used by Builder pages |

Select a file, then press **↑** or **↓** to select and preview the previous or next visible file. Expand a folder to include its files in that sequence.

Text and source code show in the preview panel. Supported tables preview rows and supported images show an image. Selecting a Wavefront OBJ shows its glowing wireframe, vertex and edge counts, and a rotation toggle. Choose the pencil beside the file to open the exact VFS path in [Wireframe Designer](../05-robot-build-tools/05-robot_build_wireframe.md). There you can adjust the view or use File chat to edit and save the geometry in place. Use **Download** if Explorer reports that a file is binary. Use row actions to edit routed text or table files, rename, delete, or play a folder that has `index.html`. [Code Studio](03-app_build_codestudio.md) is a larger editor for source files.

## Import files, folders, and ZIPs

- Choose **Upload Files** to add files at the root. Use a folder’s upload arrow or drop files or folders from your computer onto that tree row to copy them into the folder.
- Choose **Upload ZIP** to unpack an archive. A ZIP with a top-level `index.html` is imported as an app under `/Apps/`. Other archives are unpacked to a new folder at the root.
- To move a file already in Explorer, drag it onto another folder. Drop it on `/` to move it to the root. For example, drop `logo.png` beside your app’s `index.html` and refer to it in the app as `logo.png`.

## Export or back up

Use the row download action for a file or **Download folder as ZIP** for a folder. Desktop Chrome or Edge can also support dragging an item out to your desktop. Where directory-picker support is available, **Export folder…** lets you select a local destination. Use [Workspace](../07-configuration/09-configuration_workspace.md) for a full backup, or [Apps](../03-apps.md) for a ZIP of one app.

Browse mounted S3 buckets under `/mnt/<bucket>/`. Edits, moves and deletions affect the server directly. Manage connections in [S3 settings](../07-configuration/08-configuration_s3.md).
