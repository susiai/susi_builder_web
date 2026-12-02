# Create App and the template catalog

[Create App](https://susi.ai/template.html) generates a web app from a design, purpose, layout, and selected building blocks. The live preview lets you test the starter before writing anything to the workspace.

## Generate a dashboard or site

1. Open **Starter template**. Each choice shows what you can try and names the components and libraries included by default. **Basic Chat** is the initial choice in a new workspace. Use the arrow keys to browse and Enter to select.
2. Enter an **App name** and choose a **Design**. The design sets visual styling. Try the **Live preview**, use **Phone view** to check a narrow screen, or expand **App files** to inspect the file list.
3. Use **Customize** above the **Create App** button to change the starter’s choices. Under **Page layout**, select **Single column**, **Overview grid**, or **With sidebar**. Open **Features** or **Libraries** to adjust the included building blocks and libraries.
4. Choose **Create App**. Builder writes the project under `/Apps/<name>/`. Choose **View app** to try the saved version, or continue in [Apps](03-apps.md), [Code Studio](05-build-tools/03-build_codestudio.md), or [Coding Agent](05-build-tools/01-build_codingagent.md).

Each generated project includes an `index.html`, styles, scripts, a README, a manifest, and license information. Every generated page carries a small “Made with SUSI.AI” footer linking to the Builder homepage. Selected client-side libraries are copied into the project with relative paths. Form examples need a real submission endpoint if you want to collect responses.

Use **Refresh** in the live preview toolbar to return to the starter’s first page, for example after opening **Configuration** in a Chat template.

## Data workspace, charts, and tables

Choose **Data workspace** for an interactive table, grouped summary, and column profile. **Data source** appears in the main form whenever the app includes a data view. Choose a workspace table, use the sample river survey, or import CSV, JSON Lines, or Parquet from your computer. The generated app includes a snapshot in `js/dataset.js`. It can display leading zeros and precise values as text, and it can run with the snapshot offline. Updates to the source file are separate from that snapshot. For editing the source worksheet and building charts from cells, use the [Table editor](05-build-tools/05-build_table.md).

## Compose and share a BeepBox song

Choose **BeepBox – Music sequencer**. The editor opens directly in the live preview and on the generated app’s home page. Press **Play** in the top transport bar to hear the starter loop. **Piano roll** shows the selected track and bar. Choose a pattern in **Arrangement** to edit it, or choose **File → New Blank Song** to start from scratch. Click the note grid to write a melody. Drag a note horizontally to change its length. Click above an existing note to add a chord tone, or drag vertically from just above or below the note to change its volume.

Select a numbered pattern on a second instrument row to add a bass line. Assign that pattern number to another bar on the same row to reuse it. Press **Play** to hear the tracks together. Audio playback requires a browser with Web Audio support.

Use **Design** to change the typography, controls and track colors together. The standalone editor and song player use the same design. For a custom accent after creating the app, add a rule such as `:root { --color-primary: #ab2764; }` to the project’s `css/app.css`. The lead notes use that color. The bass and loop use `--color-signal`.

Choose **File → Copy Song URL** before refreshing the preview or creating an app. The link contains the complete arrangement after the `#`. Opening it restores that version. Links copied in Builder or from a local file open in the public BeepBox editor. A published app shares links to its own sequencer.

## Chat, notebooks, boards, and games

- **Basic Chat** starts a chatbot with streaming replies and its own model settings.
- **Workbench Chat** uses the same conversation timeline as [Chat](02-chat.md). Choose **View app**, then **New chat** for each topic. Attach a document, ask a question, and return later to search titles and messages. Each chat starter has its own model settings and Tools page. Use **Customize** to add features or other libraries to either starter.
- **VFS notebook** includes a **Notes editor**. Save the note in the preview to carry its draft into the generated project. In [Preview](10-reference/02-view.md), **Save note** writes that project’s Markdown file and **Reload note** reads the latest saved copy. This template builds an app and has its own files.
- **Kanban board** supports card editing, dragging, column limits, and archived cards. Preview edits can become part of the generated project’s `kanban.json`.
- **2D game** starts with a playable level. **Game design lab** adds a tile map editor, sprite editor, and playtest brief. Edits can be saved into the generated project. **Matter.js** adds a separate 2D physics example. **Three.js** adds a WebGL scene example.

Downloading a Workbench Chat app from Apps packages the interface. Each person who opens it builds their own history in their browser. To share a particular conversation, choose **Export JSON** in the chat and **Import JSON** in the other timeline.

To publish what you built, download it from Apps and upload the extracted files to a static web host. If a name is taken, choose a new app name to keep the existing project.
