# Create App and the template catalog

[Create App](https://susi.ai/template.html) generates a web app from a design, purpose, layout, and selected building blocks. The live preview lets you test the starter before writing anything to the workspace.

## Generate a dashboard or site

1. Enter an **App name** and choose a design. The design sets visual styling. Choose a purpose such as **Dashboard**, **Landing page**, **Portfolio**, or **Knowledge base** for suitable content and controls.
2. Under **Page structure**, choose a layout. Select any building blocks and libraries needed under **Bring your tools**.
3. Try the **Live preview**. Use **Phone view** to check a narrow screen, **Refresh** to reload, and **App files** to inspect the file list.
4. Choose **Create App**. Builder writes the project under `/Apps/<name>/`. Open **Preview app** to try the saved version, or continue in [Apps](03-apps.md), [Code Studio](05-build-tools/03-build_codestudio.md), or [Coding Agent](05-build-tools/01-build_codingagent.md).

Each generated project includes an `index.html`, styles, scripts, a README, a manifest, and license information. Selected client-side libraries are copied into the project with relative paths. Form examples need a real submission endpoint if you want to collect responses.

## Data workspace, charts, and tables

Choose **Data workspace** for an interactive table, grouped summary, and column profile. Under **Dataset for these views**, choose a workspace table, the sample river survey, or import CSV, JSON Lines, or Parquet from your computer. The generated app includes a snapshot in `js/dataset.js`. It can display leading zeros and precise values as text, and it can run with the snapshot offline. Updates to the source file are separate from that snapshot. For editing the source worksheet and building charts from cells, use the [Table editor](05-build-tools/05-build_table.md).

## Chat, notebooks, boards, and games

- **Chat** starts a chatbot. Basic Chat covers conversation. Add **Workbench Chat** to include projects, attachments, and an agent loop. Configure a generated chat app with its own model settings, and check its Tools page for copied tool selections.
- **VFS notebook** includes an app file editor. Save the note in the preview to carry its draft into the generated project. In [Preview](10-reference/02-view.md), **Save note** writes that project’s Markdown file and **Reload note** reads the latest saved copy. This template builds an app and has its own files.
- **Kanban board** supports card editing, dragging, column limits, and archived cards. Preview edits can become part of the generated project’s `kanban.json`.
- **2D game** starts with a playable level. **Game design lab** adds a tile map editor, sprite editor, and playtest brief. Edits can be saved into the generated project. **Matter.js** adds a separate 2D physics example. **Three.js** adds a WebGL scene example.

To publish what you built, download it from Apps and upload the extracted files to a static web host. If a name is taken, choose a new app name to keep the existing project.
