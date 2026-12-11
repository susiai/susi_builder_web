# Repository instructions

## Persisted data

Never migrate existing data. Opening, listing, validating, exporting, or restoring a workspace must preserve stored file names, contents, and configuration formats. Read compatible older formats in memory and report unsupported formats. Install defaults when creating new data or when the user explicitly requests them.

## Interface design

Beauty matters in the Builder interface. Align the top and bottom edges of input boxes and adjacent action buttons, with labels above the controls. When space is tight, stack the controls with matching left and right edges. Check alignment at wide and narrow widths.

## Search indexing

Consider SEO with every change so the application stays easy to discover and welcoming to use. On public pages, answer real user questions with contextual help, worked examples, FAQs, and short tutorials. Put this material in the initial HTML so search engines can index the words people use to describe their tasks. Keep the main workflow concise and use expandable help for longer explanations.

Keep `docs/sitemap.xml` updated in the same change whenever a public page is added, moved, removed, or changes indexing status. Include each indexable page's absolute canonical HTTPS URL on `susi.ai`, using `/` for the homepage. Keep canonical links, internal links, and sitemap URLs consistent.

All published Builder pages, including workspace tools, previews, and utility pages, are eligible for search indexing. Include them in the sitemap and keep them crawlable. Do not add directives that exclude pages from search indexing. Keep the sitemap URL in `docs/robots.txt` current.

Give each published page a descriptive title, an initial HTML heading, and a short set of page-specific keywords. Use the terms naturally in task descriptions and examples. Keep every page reachable from Home through ordinary HTML links, including the tool directory. Run `python3 tools/check-search-index.py` to check coverage.

Keep each public page's Open Graph URL, title, and description aligned with its canonical URL and search metadata. When changing a share image, update its dimensions and alt text in the same change.

## SUSI Builder manual

Write and update the manual in the same change as any change to how SUSI Builder works. Keep one chapter in `vfs-preload/Library/Manual/` for each Builder page. Mirror the main menu and its order with numbered folders and files. Retain the HTML filename stem after the chapter number, for example `07-configuration/01-configuration_chat_models.md` for `docs/configuration_chat_models.html`. Each section folder has an `index.md` with an opening heading for that group. Pages outside the main menu belong under Reference.

The Manual browser reads this structure directly. Use a numeric prefix of at least two digits for each chapter and section folder, start each document with a Markdown heading for its visible title, and use relative links between chapters. Add, rename, or remove the chapter and update its links when a page moves. Document the controls users see, practical steps, related search terms, and any technical requirements, limits, or recovery steps.

After changing anything in `vfs-preload/`, run `python3 tools/sync-vfs-preload.py` to refresh the published bundle and raw index. For manual changes it also appends changed chapters to `docs/manual-editions.js` and sets the edition in `docs/js/vfs.js`. Keep previous published editions as release history. Existing workspace copies are updated only by an explicit reset of default files. Run `python3 tools/sync-chat-assets.py` after the edition changes. Both commands accept `--check`. The workspace installs the Library at `/Library/`.

## Shared Chat resources

Edit the shared Chat intro in `docs/chat.html`, chat model settings in `docs/configuration_chat_models.html`, and tool settings in `docs/configuration_tools.html`. After changing a marked HTML fragment or a bundled Chat script or stylesheet in `docs/templates/catalog.js`, run `python3 tools/sync-chat-assets.py` to refresh the bundle used when Builder is opened from disk. Use `--check` to verify the bundle.

## JSON model responses

Whenever code expects a model to return JSON, explicitly set `response_format` on the request. For structured chat replies, use `completeForm()` with a strict JSON Schema and a regular expression that validates the entire reply. For local inference, pass the same schema to the decoder through `responseFormat` and enforce it during generation. For audio transcription, send the multipart field `response_format=json`.

## Browser model inference performance

Keep optimizations in the shared backend for all supported models. Chat tries WebGPU, WebGL2, then WASM, using the model selected for each in `configuration_chat_models.html`.

- **WebGPU and WASM** share the decoder worker in `docs/js/llm-local.js`. Reuse `past_key_values` only when the token prefix and images match exactly. Keep a checkpoint before the assistant prompt and another after the reply, excluding the last sampled token until the decoder has consumed it. The earlier checkpoint still works when a chat template rewrites the assistant turn. Each checkpoint owns its tensors. Background title requests use `cacheConversation: false`.
- **WebGPU** sizes text prompt batches using the model’s vocabulary size and the adapter’s buffer limits. Use reported capabilities so the same path works on Metal and Vulkan.
- **WebGL2** uploads packed weights one matrix at a time in `docs/js/lfm3-webgl2.js`. Process up to 64 prompt tokens per batch and keep activations and attention caches in GPU textures. Read back vocabulary logits only when sampling, once per generated token.
- **WASM** requests one ONNX Runtime thread per logical processor reported by the browser for Chat, Whisper, and Chatterbox when the page is cross-origin isolated and exposes `SharedArrayBuffer`. If pool setup fails, retry the same model in a fresh single-thread worker. Prompt reuse also works from `file://` with one thread.

To check a speedup, time the same follow-up with the model already loaded, with and without reuse. Compare time to first text and verify identical greedy replies and token counts using `tools/fixtures/webgpu-conversation.html`. For WebGL2, `tools/fixtures/lfm2-webgl2.html` checks output tokens against ONNX Runtime reference results and counts GPU readbacks.

## Template catalog

Edit template names and descriptions in `docs/templates/catalog.js`. When changing a design or purpose, run `node tools/sync-template-catalog.mjs` to regenerate the catalog and its controls in `docs/template.html`. Use `--check` to verify the generated HTML.

After updating `LICENSE`, run both `node tools/sync-template-catalog.mjs` and `python3 tools/sync-chat-assets.py` to refresh the published and offline notices shipped in generated apps.
