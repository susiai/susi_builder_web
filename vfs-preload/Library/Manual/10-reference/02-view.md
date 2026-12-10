# View and saved app preview

[View](https://susi.ai/view.html) runs a saved workspace app inside a browser frame. Open it with **View** on an app card or the **Play** action on a folder that contains `index.html` in [File Explorer](../05-build-tools/04-app_build_explorer.md). This is the place to try actual app controls after you have saved a change in [Code Studio](../05-build-tools/03-app_build_codestudio.md) or [Coding Agent](../05-build-tools/01-app_build_codingagent.md).

## Which preview am I looking at?

**Create App → Live preview** shows the template you are composing before generation. **View** shows a snapshot of files in an existing project. Save all edits and reload the View tab to pick up the latest committed project files. To share the app with another person, export its ZIP and publish or send the files. A View link points to a folder in your own browser workspace.

If View says the folder has no `index.html`, check the selected folder and file name in Explorer. If the page loads without its styles or scripts, check that related files are in the project and that links in `index.html` use the correct relative paths.

## Sandbox, project files, and direct URLs

A preview URL uses `view.html?path=…`, where `path` is the project folder. Use `&menu=false` to hide the Builder menu. The sandboxed frame allows scripts, forms, modals, and downloads. Apps can use the provided `window.susi.files.readFile` and `writeFile` bridge to work with live files inside their project. For a web app or chat UI that calls an API, the external endpoint must allow the browser request. If the local chat model or API fails, see [Chat Models](../07-configuration/01-configuration_chat_models.md).
