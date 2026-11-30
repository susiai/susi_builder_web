# Repository instructions

## Search indexing

Consider SEO with every change so the application stays easy to discover and welcoming to use. On public pages, answer real user questions with contextual help, worked examples, FAQs, and short tutorials. Put this material in the initial HTML so search engines can index the words people use to describe their tasks. Keep the main workflow concise and use expandable help for longer explanations.

Keep `docs/sitemap.xml` updated in the same change whenever a public page is added, moved, removed, or changes indexing status. Include each indexable page's absolute canonical HTTPS URL on `susi.ai`, using `/` for the homepage. Keep canonical links, internal links, and sitemap URLs consistent.

Exclude workspace tools, previews, and other utility pages from the sitemap. Use a `noindex` meta tag on pages intended to stay out of search and leave them crawlable so search engines can read the tag. Keep the sitemap URL in `docs/robots.txt` current.

Keep each public page's Open Graph URL, title, and description aligned with its canonical URL and search metadata. When changing a share image, update its dimensions and alt text in the same change.

## Shared Chat resources

Edit the shared Chat intro in `docs/chat.html`, model settings in `docs/models.html`, and tool settings in `docs/tools.html`. After changing a marked HTML fragment or a bundled Chat script or stylesheet listed in `tools/sync-chat-assets.py`, run `python3 tools/sync-chat-assets.py` to refresh the bundle used when Builder is opened from disk. Use `--check` to verify the bundle.

## Browser model inference performance

Keep optimizations in the shared backend for all supported models. Chat tries WebGPU, WebGL2, then WASM, using the model selected for each in `models.html`.

- **WebGPU and WASM** share the decoder worker in `docs/js/llm-local.js`. Reuse `past_key_values` only when the token prefix and images match exactly. Keep a checkpoint before the assistant prompt and another after the reply, excluding the last sampled token until the decoder has consumed it. The earlier checkpoint still works when a chat template rewrites the assistant turn. Each checkpoint owns its tensors. Background title requests use `cacheConversation: false`.
- **WebGPU** sizes text prompt batches using the model’s vocabulary size and the adapter’s buffer limits. Use reported capabilities so the same path works on Metal and Vulkan.
- **WebGL2** uploads packed weights one matrix at a time in `docs/js/lfm3-webgl2.js`. Process up to 64 prompt tokens per batch and keep activations and attention caches in GPU textures. Read back vocabulary logits only when sampling, once per generated token.
- **WASM** lets ONNX Runtime size its thread pool when the page is cross-origin isolated, exposes `SharedArrayBuffer`, and reports more than two logical cores. If pool setup fails, retry the same model in a fresh single-thread worker. Prompt reuse also works from `file://` with one thread.

To check a speedup, time the same follow-up with the model already loaded, with and without reuse. Compare time to first text and verify identical greedy replies and token counts using `tools/fixtures/webgpu-conversation.html`. For WebGL2, `tools/fixtures/lfm2-webgl2.html` checks output tokens against ONNX Runtime reference results and counts GPU readbacks.

## Template catalog

Edit template names and descriptions in `docs/templates/catalog.js`. When changing a design or purpose, run `node tools/sync-template-catalog.mjs` to regenerate the catalog and its controls in `docs/create_app.html`. Use `--check` to verify the generated HTML.

After updating `LICENSE`, run both `node tools/sync-template-catalog.mjs` and `python3 tools/sync-chat-assets.py` to refresh the published and offline notices shipped in generated apps.
