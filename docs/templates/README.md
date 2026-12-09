# Website templates

`template.html` creates independent website projects. Design, purpose, page structure, building blocks, and libraries
can be combined. Purpose selects editable recommendations; changing a design keeps the other choices. The live preview
uses the same generated files as project creation and does not write a temporary project to the VFS.

## Designs and purposes

- **Default design:** the shared stylesheet, copied as `css/susi.css`, with local Geist and Barlow Condensed fonts
  and their OFL licenses.
- **Notes:** warm paper, serif typography, rust and olive accents.
- **Harbor:** a light workspace with cobalt accents and restrained cards.
- **Bloom:** a dark plum canvas, peach accents and rounded surfaces.
- **Hacker** pairs a dark terminal grid with phosphor green, monospace type and amber highlights.
- **Flower** combines raspberry pink, lilac, apricot and mint with a floral header and serif headings.
- **XP** combines glossy cobalt bars, beveled controls and a pastel desktop landscape.
- **Spectrum** uses a fixed-width body font, local Silkscreen headings and stepped pixel art in a bright 8-bit palette.

Purposes include Dashboard, Landing page, Portfolio, Knowledge base, Basic Chat, Workbench Chat, Data workspace, Kanban board,
VFS notebook, 2D game, GLITCHRAY tower defense, and Game design lab. Each provides sample content and recommended libraries. Dashboard suggests
Plotly basic. You can choose uPlot or leave charts out under **Chart library**. Optional blocks include a searchable
table, metric cards, feature cards, and a demo form.
Layouts can use one column, an overview grid, or a sidebar.

**GLITCHRAY – Tower defense** starts with one rail and three waves. Later sectors add armored Shells, split breaches, Jammers and three-lane attacks with shortcuts and crossings. Read the wave briefing before placing towers. Pulse can pick off Jammers, Cryo slows fast packets, and Nova blasts pierce Shell armor. Survive six waves in the last sector and stop Overclock before it accelerates to the core. The generated `js/glitchray.js` contains sector routes, tower rules and the timing of each wave. The arena uses Canvas 2D and works in the live preview and the standalone export.

Sectors 7–10 add stair-step routes, switchbacks, crossings and winding outer lanes. Follow the small direction arrows when a route doubles back. Place towers in pockets between parallel runs to cover packets more than once.

Arc unlocks in sector 4. Its lightning can jump to two nearby packets, including packets on a neighboring lane. Lance unlocks in sector 7. Its long-range shots ignore armor and prioritize Jammers and Overclock. **Sector select** gives you the towers available in the sector you open.

The speaker button next to **2×** toggles sound effects. Each page opens muted. The exported `js/glitchray-audio.js` synthesizes distinct tower sounds and wave cues with Web Audio, including when you open the game from disk.

**Design** styles the page, controls, and circuit graphics. In an exported project, add `:root` rules in `css/app.css` to override `--gr-accent`, `--gr-track`, `--gr-field`, or the individual tower colors `--gr-pulse`, `--gr-cryo`, `--gr-nova`, `--gr-arc` and `--gr-lance`. Reload the app to see the palette on the canvas.

## Chat

Choose **Basic Chat** or **Workbench Chat** in **Starter template**. Both use the same session and renderer
as Coding Agent. Both support streamed Markdown, highlighted code, SVG and Mermaid previews, and source copy.
Basic Chat keeps the conversation in the open page and has a separate **Configuration** page.
Basic Chat uses the **chat** profile for date and time, calculations, and web fetches. Set their availability in **Tool Definitions**.
Each generated app starts with the tool selections from Builder at creation time and saves its own edits.
Choose a WebGPU model and WASM fallback, or enter an OpenAI-compatible API host and select or type a model ID.
For browser text models, Chat tries your WebGL2 selection (LFM3 1.7B by default) before switching to WASM.
Configuration uses the same chat model panel as SUSI Builder, including Ollama setup, a test prompt, a system prompt,
thinking controls, and the request idle timeout. The Create App preview uses sample replies.

Open the generated project with **Preview app** to use Builder's browser model cache or reach an API endpoint,
including Ollama on localhost. An API endpoint must accept requests from the browser origin. Model settings are saved
in `chat-settings.json` inside the VFS project. Standalone exports use the shared IndexedDB database `vfs` for their
origin and store settings under `/.webstation/apps/<app-id>/`. The ID is generated with the app and included in the
export. API keys stay in the current browser tab.

### Full Chat workbench

Select **Workbench Chat** for the same left-hand timeline as Builder’s Chat. Search earlier questions and replies,
rename chats, attach files, and import or export a conversation as JSON. Adding a content block places this same
timeline in the starter page. Set the model in `agent-chat-config.html` and choose tools for the chat profile in
`agent-tools.html`. The app uses its own settings, credentials and conversation history.

The generated `js/chat-timeline.js`, `js/chat-services.js` and `js/chat-workbench.js` are the sources used by
`chat.html`. To embed the timeline in another page of the app, include the styles and deferred scripts from its
generated chat page in order. Set the body's `data-app-id` to the generated ID and use `js/workbench-start.js`
as the example for calling `susiChatApp.mount({ container, modelHref, toolsHref })` once the page is ready.

Builder preview keeps timeline records under `.chat-workspace/Chat/` in the project. Downloading the app from
**Apps** leaves the preview workspace out of the ZIP. A standalone copy saves history in IndexedDB under the
app ID on the visitor’s origin. Use **Export JSON** to share a chosen conversation.

### Browser inference in a standalone app

For an OpenAI-compatible endpoint, load `llm-client.js` and use `new LlmClient()`.
For the bundled browser backend, also load `transformer-model-assets.js`, `lfm3-webgl2.js`, and `llm-local.js` in that order,
include the Transformers.js bundle in `js/vendor/`, and use `new LlmClient({ browserBackend: llmLocal })`.
Generated Chat apps include these files. Their existing `llmClient.create()` factory selects the page's backend.
If you also use `llmClient.createConfigStore(storage, path)` in your own app, load
`workspace-config-store.js` before creating the settings store.
Pass `provider: "browser"`, `model: "qwen3.5-0.8b-webgpu"`, `webgl2Model: "llama-3.2-1b-instruct-webgl2"`,
and `fallbackModel: "lfm2.5-350m-wasm"` to
`streamChat()` or `completeChat()`. The worker prepares the selected builds as needed. See `llmLocal.models`
for available combination IDs. To use a single device, install it with `llmLocal.download(vfs, model, device)`
and pass `model` and `device` to the client.

For apps that follow workspace settings, call `const selection = client.selectModel(config)` when
settings change. Use `await selection.status({ signal, onProgress })` to display readiness, and pass
`selection.options` to generation. Query image support with `client.supportsImages(selection.options)`.
When `selection.canPrepareOnDemand` is true, a user can send a
message while preparation is still running.

To use another browser backend, supply an object with `status(options, preparation)` and `generate(request)`.
The first returns a readiness object with `ready`, `label`, and `message`. The second returns an assistant
`message` and can report `model`, `finishReason`, `promptTokens`, and `completionTokens`. An optional
`supportsImages(options)` method advertises vision. A backend can also implement `close()` to release a
changed selection and `onModelStatusChange(listener)` to return an unsubscribe function.

Both methods return `message`, `finishReason`, and `model` for browser models and OpenAI-compatible
endpoints. Read reply text from `result.message.content` and tool calls from `result.message.tool_calls`.
The model ID comes from the provider when available and otherwise defaults to the requested ID.
`result.usage` can contain `prompt_tokens`, `completion_tokens`, and `total_tokens`.
`result.tokenCount` is the completion token count. Missing counts are `undefined`, and a reported zero stays zero.

For images, select `qwen3.5-4b-webgpu` or `gemma-4-e2b-instruct-webgpu` and use OpenAI Chat Completions
`image_url` parts in user messages.
The browser backend accepts base64 data URLs and HTTP(S) image URLs that permit browser access via CORS.

## VFS notebook

Choose **VFS notebook**, or add the **App file editor** block to any other purpose. The starter includes
`notes.md` and `js/notebook.js`. Save in the Create App preview to carry your draft into the new project.
After **Create App → Preview app**, **Save note** writes the actual project file. **Reload note** reads
the latest version, including edits made in Code Studio. The standalone export can open and download text files.
The [project file API](../../README.md#how-the-preview-runs-without-a-server) also works in other generated apps.

## Data workspace

Choose **Data workspace** for three views of one table. Each view also works independently with any design or purpose.

- **Interactive data table** lets you sort by a header, show or hide columns, and choose the page size.
- **Grouped summary** counts the records in each group and shows its share of the matching rows.
- **Column profile** shows the inferred type, distinct values, missing cells, and ranges for numbers and dates.

Under **Dataset for these views**, choose the sample river survey, a table in the workspace, or a CSV, JSONL or
Parquet file from your computer. Create App includes a snapshot in `js/dataset.js`. Its rows follow the order of
the column headers, with values stored as display text to preserve precision and leading zeros. Empty strings,
absent fields and nulls count as missing. The original file stays separate and the project works offline.

Searching all columns or a single column updates every selected view. If selected, the chart compares populated
and missing cells across the complete dataset. The ZIP download includes the filtered records in their current
sort order, with all columns.

## Games and game design

**2D game** starts with Crystal trail. Move with the arrow keys, WASD, or the on-screen buttons, collect the
crystals, and reach the exit. **Game design lab** adds a tile map editor, an 8 × 8 player sprite editor, and
a Markdown playtest brief. All four blocks can be combined individually with any design or purpose.

In the live preview, paint with a pointer or use the arrow keys and Space on an editor grid. Each editor can undo
a stroke. Moving the start or exit keeps a single copy on the map. Level edits restart the game with the new map.
**Create App** includes the edited level and pixels in `js/game-data.js` and the brief in `PLAYTEST.md`.
In the resulting project, **Download game data** exports a replacement for `js/game-data.js`. The sprite editor
also exports a transparent PNG, and the brief can be downloaded as Markdown.

Select **Matter.js** to include a separate 2D physics sandbox with a ramp, balls, adjustable gravity,
and run, pause, and reset controls. Its example lives in `js/physics.js`.

## Kanban board

Choose **Kanban board** in Create App, or add its building block to another template. Start with Backlog, Ready,
In progress, and Done. Open a card to edit its details, check off tasks, or choose its destination and position.
Drag cards to reorder them. To move a column, select **Edit column** above its cards, choose a **Column position
(left to right)**, then select **Save column**. You can also change its name and work-in-progress limit. The count
includes all active cards, even when a filter hides some. Exceeding the limit displays a warning.
Archived cards can be restored or permanently deleted from the archive view.

To remove a column, open **Edit column** and choose **Remove column…**. If it contains cards, choose where to move
them. Archived cards move with the column’s other cards and stay archived. The board always has at least one column.

Changes made in the Create App preview are included in the new project. In Builder, the board saves to
`kanban.json` in the app folder. Standalone copies autosave in this browser. When opened from disk, the page
starts with its embedded board. Use **Import JSON** to load an updated file and **Export JSON** to take edits
to another browser or device.

## Project files

Every project includes `index.html`, `css/`, `js/app.js`, `app.json`, `README.md`, and license information. Chosen
libraries are copied into `js/vendor/`; their stylesheets go into `css/vendor/`. The default design and Spectrum also include
`fonts/` with their license notices. Scripts and styles use relative paths, and generated pages work independently.

Examples initialize the selected chart, editor, Markdown renderer, syntax parser, or archive library.
Forms are demonstrations with no configured server endpoint.
All selected library files and license notices are included; exported projects require no CDN or package manager.

Existing libraries remain in `js/vendor/` (Highlight.js is in `js/`). Additional libraries that SUSI Builder
does not use itself are stored under `jsx/`. The pinned Plotly basic, uPlot, Matter.js, and Three.js bundles are listed
in the [source manifest](../jsx/SOURCES.md). Plotly basic supports bar, pie and scatter/line charts.
Ace includes all bundled modes and its search extension.
Select **Three.js** to add a rotatable sample scene. The included browser bundle exposes `THREE` and uses WebGL 2.

## Source files

Each entry in `catalog.js` maps a `source` in the SUSI Builder installation to a `path` in the generated project.
Paths start at the folder containing `docs/` and `LICENSE`. Preview and creation read the same catalog files.
The in-memory preview loads when it becomes visible or you select **Refresh**, including when you open Builder
from disk. **App name** names a folder under `/Apps/` in the VFS. **Create App** writes all its files in one
transaction and displays the resulting path.

On a host, Create App fetches the selected assets under `docs/`, including the published MIT notice. A local page can
load installed classic scripts directly and reads the MIT notice from the packaged static resources.
Each catalog script has a small adapter that exposes its original source to Create App and runs normally elsewhere.
Generated projects receive the script body with its original license comments. Fonts, styles and notices for the
direct-file reader are generated from their catalog sources. After updating a catalog asset, run
`python3 tools/index-template-assets.py` and use `--check` to verify the installed resources.

## Verification

Open `tests/templates.html` on a local static host. It checks every design/purpose combination, compares hosted and
direct-file reads, and exercises project creation, name collisions, missing files, and relative links.
The sandboxed preview exercises the data views, playable level, editors, and physics controls alongside the libraries.
The checks remove their temporary projects when they finish.
