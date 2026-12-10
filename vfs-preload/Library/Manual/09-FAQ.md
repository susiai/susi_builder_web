# FAQ and troubleshooting guide

The [frequently asked questions](https://susi.ai/FAQ.html) cover running Builder with or without a cloud service, making and sharing apps, private storage, and Linux tools. Use the questions below to find the appropriate workflow.

## Do I need an account or a server?

Builder runs in a browser and can use a model on your device. For the built-in browser model, no inference server or API key is required. The model files need an initial download. Use [Chat Models](07-configuration/01-configuration_chat_models.md) if you want to connect Ollama or another OpenAI-compatible inference engine instead. A hosted model, external tool, or speech API receives the part of your request it handles.

## Can I work offline or open the app from a ZIP?

Download or clone the Builder source, extract it, and open `docs/index.html`. Prepare any browser model or Debian Linux runtime you need while online. A local-file copy can use the installed workspace bundle. Optional runtime downloads, remote APIs, and other network integrations still need their own connections. If a feature rejects the local-file origin, run Builder from a local static server and use that address consistently.

## Where did my project or chat go?

Workspace data is tied to the browser profile and the address you opened. If the list looks empty, check whether you switched from the hosted site to localhost, changed profiles, or opened a checkout from disk. Use [Workspace](07-configuration/09-configuration_workspace.md) to inspect and restore a backup from the original profile. To transfer just one chat, export and import JSON in [Chat](02-chat.md).

## Can I build, edit, or publish without writing code?

Yes. Use [Create App](03-template.md) for a starter, then ask [Coding Agent](05-build-tools/01-app_build_codingagent.md) to make a focused change. To edit the saved files yourself, use [Code Studio](05-build-tools/03-app_build_codestudio.md). To share a project with another person, download its ZIP from [Apps](03-apps.md). To give them a public link, publish the extracted files on a static web host.

## Where do I run Bash or find the workspace on Linux?

Open [Linux Terminal](05-build-tools/02-app_build_unkernel-linux-bash.md). Bash starts in `~/susi`, which is the browser workspace mount. Type `ls` to see its files, or `exit` and choose **Open Bash** to get another shell. Linux packages and native home files live on a separate Debian disk. Use [File Explorer](05-build-tools/04-app_build_explorer.md) to inspect the shared files in the browser.

## How do I recall a decision or look up a passage in a PDF?

For a decision, use **Create Notebook Entry** on the original conversation, review the generated note, then ask a new chat to search the [Interaction Notebook](06-library/05-library_notebook.md). For a PDF, upload it to a topic in the [Document Archive](06-library/03-library_archive.md) and include the topic and a specific question in your request. Both workflows need a tool-capable model, the corresponding search enabled for its profile, and the source file checked in [Library Editor](06-library/02-library_editor.md).
