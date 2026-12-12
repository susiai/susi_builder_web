# Create App and the template catalog

[Create App](https://susi.ai/template.html) generates a web app from a design, purpose, layout, and selected building blocks. The live preview lets you test the starter before writing anything to the workspace.

In generated Basic Chat and Workbench Chat apps, send a message to load the default browser model. The first request needs internet access and shows download progress. Workbench Chat also loads Whisper Tiny on the first transcription and uses system voices for playback when available. Open **Thinking…** during a reply to watch reasoning text arrive from a model that shares it.

## Generate a dashboard or site

1. Open **Starter template**. **Landing page** is the first option and the starter for **Hello, Maker Night**. Each choice shows what you can try and names the included components and libraries. **Basic Chat** is selected when you first open Create App in a new workspace. Use the arrow keys to browse and Enter to select.
2. Enter an **App name** and choose a **Design**. The design sets visual styling. Try the **Live preview**, use **Phone view** to check a narrow screen, or expand **App files** to inspect the file list.
3. Use **Customize** above the **Create App** button to change the starter’s choices. Under **Page layout**, select **Single column**, **Overview grid**, or **With sidebar**. Open **Features** or **Libraries** to adjust the included building blocks and libraries.
4. Choose **Create App**. Builder writes the project under `/Apps/<name>/`. Choose **View app** to try the saved version, or continue in [Apps](03-apps.md), [Code Studio](05-build-tools/03-app_build_codestudio.md), or [Coding Agent](05-build-tools/01-app_build_codingagent.md).

Each generated project includes an `index.html`, styles, scripts, a README, a manifest, and license information. Every generated page carries a small “Made with SUSI.AI” footer linking to the Builder homepage. Selected client-side libraries are copied into the project with relative paths. Form examples need a real submission endpoint if you want to collect responses.

Use **Refresh** in the live preview toolbar to return to the starter’s first page, for example after opening **Configuration** in a Chat template.

During [Hello, Maker Night](08-quests.md), choose the **Landing page** starter and try **Phone view** before saving. When you resume the tutorial, Create App restores the landing page starter and your saved name and design choices. Pause the quest before using **Create App** to save a different kind of app.

## Data workspace, charts, and tables

Choose **Data workspace** for an interactive table, grouped summary, and column profile. **Data source** appears in the main form whenever the app includes a data view. Choose a workspace table, use the sample river survey, or import CSV, JSON Lines, or Parquet from your computer. The generated app includes a snapshot in `js/dataset.js`. It can display leading zeros and precise values as text, and it can run with the snapshot offline. Updates to the source file are separate from that snapshot. For editing the source worksheet and building charts from cells, use the [Table editor](05-build-tools/05-app_build_table.md).

## Compose and share a BeepBox song

Choose **BeepBox – Music sequencer**. The editor opens directly in the live preview and on the generated app’s home page. Press **Play** in the top transport bar to hear the starter loop. **Piano roll** shows the selected track and bar. Choose a pattern in **Arrangement** to edit it, or choose **File → New Blank Song** to start from scratch. Click the note grid to write a melody. Drag a note horizontally to change its length. Click above an existing note to add a chord tone, or drag vertically from just above or below the note to change its volume.

Select a numbered pattern on a second instrument row to add a bass line. Assign that pattern number to another bar on the same row to reuse it. Press **Play** to hear the tracks together. Audio playback requires a browser with Web Audio support.

Use **Design** to change the typography, controls and track colors together. The standalone editor and song player use the same design. For a custom accent after creating the app, add a rule such as `:root { --color-primary: #ab2764; }` to the project’s `css/app.css`. The lead notes use that color. The bass and loop use `--color-signal`.

Choose **File → Copy Song URL** before refreshing the preview or creating an app. The link contains the complete arrangement after the `#`. Opening it restores that version. Links copied in Builder or from a local file open in the public BeepBox editor. A published app shares links to its own sequencer.

## Play GLITCHRAY tower defense

Choose **GLITCHRAY – Tower defense** and try the first circuit in **Live preview**. Choose **Pulse**, then a **+** socket inside a bend. Pulse fires rapidly, Cryo slows packets, and Nova damages nearby groups. Each tower shows its price in charge. Select a built tower to upgrade it once for the same price.

Switch **Design** to restyle the controls, circuit board and towers. Try **Harbor** for a light blue circuit or **Hacker** for a dark green one. **Create App** saves the chosen design. To make a custom skin, add a rule such as `:root { --gr-accent: #8b2472; --gr-track: #ac3876; }` to the saved app’s `css/app.css`, then reload **View app**. Set `--gr-field` for the board or `--gr-pulse`, `--gr-cryo`, `--gr-nova`, `--gr-arc` and `--gr-lance` for the tower colors.

Read the wave briefing above the board, then choose **Launch wave 1**. The briefing identifies each packet group and its lane. Defeating packets earns charge. Packets that reach the core cost integrity. Survive the sector’s three to six waves, then choose **Next sector**. Use **Pause** to plan, **2×** speed to shorten a wave, or **Retry sector** after a breach. **Sector select** opens any circuit with fresh resources, including after closing the game.

Select the **Game sound** speaker next to the speed button to hear tower fire, builds, upgrades, and wave cues. Select it again to mute immediately. The setting stays on or off as you switch sectors in that game tab. Reloading starts muted. Sound effects use Web Audio and work from disk.

| Sectors | What changes |
| --- | --- |
| **First Light to Copper Current · 1–3** | Learn to cover bends. Use Cryo against fast Rush packets and Nova to pierce Shell armor. |
| **Glass Narrows to Ghost Cache · 4–6** | Defend two lanes. **Arc** unlocks in Glass Narrows for **58 charge**. Place it near a merge so its lightning can jump to two nearby packets, even across lanes. In Ghost Cache, spread defenses out against Jammers. |
| **Acid Cascade to Redshift · 7–9** | Defend stair-step routes in Acid Cascade, a long switchback and a deep breach in Black Ice, and three interwoven routes in Redshift. Color-coded direction arrows show where each lane turns back. **Lance** unlocks in Acid Cascade for **68 charge**. Its long-range shots ignore armor and prioritize Jammers and Overclock. |
| **Overclock · 10** | Defend the outer switchbacks and keep Cryo or Lance on the short middle route. Overclock arrives on that shortcut in wave six and accelerates at half health. |

**Next sector** and **Sector select** both give you the loadout for the sector you open. Use the mouse, touch, or Tab and Enter to buy and place towers. Choose **Create App** to save an editable copy. Its `js/glitchray.js` contains the routes, tower statistics and wave patterns. Export its ZIP from [Apps](03-apps.md) to play offline with a browser that supports Canvas 2D.

## Chat, notebooks, boards, and games

- **Basic Chat** starts a chatbot with streaming replies and its own model settings.
- **Workbench Chat** uses the same conversation timeline as [Chat](02-chat.md). Choose **View app**, then **New chat** for each topic. Drop a document onto the chat or choose **Attach files**, ask a question, and return later to search titles and messages. Each chat starter copies the chat profile’s instructions and supported built-in tool selections at creation. Its own model settings and Tools page apply to that copy. Use **Customize** to add features or other libraries to either starter.
- **VFS notebook** includes a **Notes editor**. Save the note in the preview to carry its draft into the generated project. In [Preview](10-reference/02-view.md), **Save note** writes that project’s Markdown file and **Reload note** reads the latest saved copy. This template builds an app and has its own files.
- **Kanban board** supports card editing, dragging, column limits, and archived cards. Preview edits can become part of the generated project’s `kanban.json`.
- **2D game** starts with a playable level. **Game design lab** adds a tile map editor, sprite editor, and playtest brief. Edits can be saved into the generated project. **Matter.js** adds a separate 2D physics example. **Three.js** adds a WebGL scene example.

Downloading a Workbench Chat app from Apps packages the interface. Each person who opens it builds their own history in their browser. To share a particular conversation, choose **Export JSON** in the chat and **Import JSON** in the other timeline.

To publish what you built, download it from Apps and upload the extracted files to a static web host. If a name is taken, choose a new app name to keep the existing project.
