# Repository instructions

## Search indexing

Consider SEO with every change so the application stays easy to discover and welcoming to use. On public pages, answer real user questions with contextual help, worked examples, FAQs, and short tutorials. Put this material in the initial HTML so search engines can index the words people use to describe their tasks. Keep the main workflow concise and use expandable help for longer explanations.

Keep `docs/sitemap.xml` updated in the same change whenever a public page is added, moved, removed, or changes indexing status. Include each indexable page's absolute canonical HTTPS URL on `susi.ai`, using `/` for the homepage. Keep canonical links, internal links, and sitemap URLs consistent.

Exclude workspace tools, previews, and other utility pages from the sitemap. Use a `noindex` meta tag on pages intended to stay out of search and leave them crawlable so search engines can read the tag. Keep the sitemap URL in `docs/robots.txt` current.

Keep each public page's Open Graph URL, title, and description aligned with its canonical URL and search metadata. When changing a share image, update its dimensions and alt text in the same change.

## Shared Chat resources

Edit the shared Chat intro in `docs/coding_agent.html`, model settings in `docs/models.html`, and tool settings in `docs/tools.html`. After changing a marked HTML fragment or a bundled Chat script or stylesheet listed in `tools/sync-chat-assets.py`, run `python3 tools/sync-chat-assets.py` to refresh the bundle used when Builder is opened from disk. Use `--check` to verify the bundle.

## Template catalog

Edit template names and descriptions in `docs/templates/catalog.js`. When changing a design or purpose, run `node tools/sync-template-catalog.mjs` to regenerate the catalog and its controls in `docs/create_app.html`. Use `--check` to verify the generated HTML.

After updating `LICENSE`, run both `node tools/sync-template-catalog.mjs` and `python3 tools/sync-chat-assets.py` to refresh the published and offline notices shipped in generated apps.
