# Chat Models

Open [Configuration → Chat Models](https://susi.ai/configuration_chat_models.html) to choose the language model for Chat and the Coding Agent. Inference is the work the model does to turn a prompt into a reply. **Browser model** does it in your browser. **API endpoint** sends the request to a server, which can run on your own computer or elsewhere.

## Prioritize models for Chat and Coding Agent

Below the model selection and **Add to worker** button, the **Worker models** section lists configured models in priority order. Each row shows the model, its browser fallbacks or API endpoint, and its **idle** or **busy** status. A new workspace starts with one browser model. An existing workspace keeps its configured model first. Select a browser setup or an API endpoint and model, then choose **Add to worker**. Each new entry goes to the top. Adding the same setup again updates it and moves it to the top.

For example, add Ollama above the browser model. The first request uses Ollama. While Ollama is **busy**, a second request can use the **idle** browser model. If every entry is busy, the next request waits for a slot. Completion, cancellation, or failure releases the slot. Each browser entry has its own WebGPU, WebGL2 and WASM choices.

Use **Move up** or **Move down** to change priority by one position. Use the trash button and confirm to remove an entry. Removing an entry leaves its downloaded files in place. If the list is empty, add a model to resume chat.

### Choose experts for a research team

Check **Expert** beside each browser or API model you want on your team. During an Expert Panel consultation, each participating model uses the `expert` profile from [Robot Profiles](../05-robot-build-tools/02-robot_profiles.md). Ordinary replies keep the selected agent’s instructions even when a different worker handles the request. Choose different model families, such as Qwen and Llama, to get independent answers to the same question. Selecting at least two experts unlocks the **Expert Panel** button beside **Send** in Chat and Coding Agent. Use the button to consult the team for one message. Enable `ask_experts` for the intended profile in [Robot Profiles](../05-robot-build-tools/02-robot_profiles.md) so it can consult the idle experts in parallel. Two endpoints serving the same model count as separate worker entries but offer the same underlying model. Each checkbox saves immediately. Clear it to remove that model from the research team.

## Use a browser model offline

1. Choose **Browser model** and look under **Available models**. Choose a model for each backend. Run **Test model → Run test** with a short prompt. Choose **Add to worker** to put this browser setup first.
2. Chat tries **Primary · WebGPU** first, **Second · WebGL2** next, then the **WASM** fallback. WebGPU and WebGL2 run on the GPU. WASM runs on the CPU. The model name and active backend are shown in Chat.
3. Allow the first download to finish. Model assets are saved under `/Models/Chat/` in browser storage. Once a model and its runtime are available, browser inference can run offline in that browser workspace.

The default GPU model is **LFM3 1.7B**. The default WASM fallback is **LFM2.5 350M**. Smaller models can help with startup time and memory limits. Qwen3.5 0.8B, Llama 3.2 1B Instruct, and LFM2.5 350M are browser text options shown in the GPU list. Consult the page’s current available models and vision indicators before attaching an image. WebGPU and WASM can reuse an already-processed prompt prefix for follow-ups. Changes to earlier text or images can require reprocessing. WASM Chat requests one thread per logical processor reported by the browser when the page is cross-origin isolated and shared memory is available.

## Connect OpenAI or OpenRouter for chat

1. Under **API endpoint → Inference engine**, choose **OpenAI** to send prompts directly to OpenAI, or **OpenRouter** to choose among models from several providers. Builder fills in the official HTTPS address and port automatically.
2. Enter or paste the provider’s API key. **Available models** loads automatically while the key field is still focused. Switching back to a provider with a remembered key also refreshes its list. You can create a key in [OpenAI API keys](https://platform.openai.com/api-keys) or [OpenRouter API keys](https://openrouter.ai/settings/keys).
3. Select a model that supports Chat Completions and choose **Add to worker** to give it first priority. For agent work, look for tool-calling support. You can also enter the exact **Model ID** and choose **Add to worker**. OpenRouter IDs usually include a provider prefix such as `openai/`.
4. Under **Test model**, enter a short prompt and choose **Run test** to verify the model can reply with your account. Model listing and inference are separate requests. If a test reports insufficient credits, check the billing account associated with that provider key.

**Search models** filters the loaded catalog as you type. Type a provider such as `mistralai`, a model name, or part of an ID. **Sort by** offers **Newest first**, **Oldest first**, and **Model ID (A–Z)**. OpenRouter starts with the newest model by the creation date it reports. If the Model ID field is empty, Builder suggests the first result from the full catalog. Select that model and choose **Add to worker** to use it in Chat. Searching and sorting keep your current selection, even when the search hides it.

The selected service receives the conversation and any attachments used by the model. Enter each provider’s key once per tab. For example, after entering keys for OpenAI and OpenRouter, select OpenAI again and its key fills in automatically, even after a page reload. Keys are remembered as you enter them, before you choose a model or save settings. For a custom endpoint, use the same server address, port, and base path to retrieve its key. **Forget key** removes only the current endpoint’s key. Use [Voice Models](02-configuration_voice_models.md) to set up dictation and spoken replies.

Under **Allow thinking**, choose a **Reasoning effort** for the API model and save it. Builder remembers the choice for that model at that endpoint. The effort names range from **Minimal** through **Maximum**, and each model accepts its own subset. Builder sends the selected effort as `reasoning_effort` for OpenAI and compatible servers, or as `reasoning.effort` for OpenRouter. Browser models use the **Allow thinking** checkbox.

If the endpoint reports that `reasoning_effort` is required or asks for `none`, Builder retries with `none`. If `none` is rejected and the error lists supported values, Builder tries the lowest listed effort. When that retry succeeds with **Allow thinking** off, Builder turns thinking on for that model and saves the working effort for later requests. If the endpoint still rejects the request, Chat shows the error.

With OpenAI's **GPT-6.2 Sol**, Chat and the Basic Chat and Workbench Chat starters send conversation requests without function tools. The model can respond with text and accept images. Choose a model with Chat Completions function calling for Library searches, documents that require the attachment-reading tool, or work in the Coding Agent.

## Connect Ollama or another OpenAI-compatible server

For a thinking-capable Ollama model, save **Allow thinking** and a **Reasoning effort** to request thinking through Chat Completions. Open **Thinking…** during a model test or chat to see reasoning text as it arrives. After the answer, expand **Model reasoning** to revisit it. Models that return only an answer have no reasoning section. Ollama's `/api/show` endpoint can report which thinking levels the model accepts.

1. Start the engine and download or load a model. Choose a model that supports function or tool calling for agent work, and vision support if you want to attach images.
2. Choose **API endpoint**, then the **Inference engine**. For **SUSI Brain**, start the local server and select **SUSI Brain**. Builder fills in `http://localhost` and port `8042`. For a standard local Ollama session, enter `http://localhost` and port `11434`. The usual local presets are LM Studio on `1234`, llama.cpp on `9931`, vLLM on `8000`, and Jan Desktop on `1337`. For a custom engine or Docker setup, enter the actual host and published port.
3. Allow the Builder origin in the engine’s CORS or browser connection settings. Enter an **API key** if the endpoint needs one. **Available models** refreshes as you edit the host, port, or key. Use **Check connection** to retry if the server comes online afterward.
4. Select a model, or enter its exact **Model ID** if the endpoint does not list it. Choose **Run test**, then **Add to worker**.

A supported local Ollama endpoint can also show **Download model from Ollama**, which downloads the given model tag to Ollama’s storage. If the list is empty, check that the server is running, the port is correct, the model is loaded, and the browser has permission to reach it. For CORS, confirm that you allowed the actual Builder address you opened. If a server stops responding during a reply, check the **Idle timeout (seconds)** and server logs. **Allow thinking** applies when the selected model and endpoint support it. API keys saved in Chat Models are scoped to this tab, and **Forget key** clears the current endpoint’s saved key. The endpoint receives the messages and attachments used by inference.

For image prompts, verify vision support in the active model. For tool requests that return plain text, verify the model’s tool-calling support and the settings in [Robot Profiles](../05-robot-build-tools/02-robot_profiles.md).
