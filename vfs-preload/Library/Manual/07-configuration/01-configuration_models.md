# Models, local AI, and speech settings

Open [Configuration → Models](https://susi.ai/configuration_models.html) to choose the language model for Chat and the Coding Agent. Inference is the work the model does to turn a prompt into a reply. **Browser model** does it in your browser. **API endpoint** sends the request to a server, which can run on your own computer or elsewhere.

## Use a browser model offline

1. Choose **Browser model** and look under **Available models**. Choose a model for each backend. Run **Test model → Run test** with a short prompt. Save any remaining changes with **Save settings**.
2. Chat tries **Primary · WebGPU** first, **Second · WebGL2** next, then the **WASM** fallback. WebGPU and WebGL2 run on the GPU. WASM runs on the CPU. The model name and active backend are shown in Chat.
3. Allow the first download to finish. Model assets are saved under `/Models/Chat/` in browser storage. Once a model and its runtime are available, browser inference can run offline in that browser workspace.

The default GPU model is **LFM3 1.7B**. The default WASM fallback is **LFM2.5 350M**. Smaller models can help with startup time and memory limits. Qwen3.5 0.8B, Llama 3.2 1B Instruct, and LFM2.5 350M are browser text options shown in the GPU list. Consult the page’s current available models and vision indicators before attaching an image. WebGPU and WASM can reuse an already-processed prompt prefix for follow-ups. Changes to earlier text or images can require reprocessing. WASM Chat requests one thread per logical processor reported by the browser when the page is cross-origin isolated and shared memory is available.

## Connect OpenAI or OpenRouter for chat

1. Under **API endpoint → Inference engine**, choose **OpenAI** to send prompts directly to OpenAI, or **OpenRouter** to choose among models from several providers. Builder fills in the official HTTPS address and port automatically.
2. Enter or paste the provider’s API key. **Available models** loads automatically while the key field is still focused. Switching back to a provider with a remembered key also refreshes its list. You can create a key in [OpenAI API keys](https://platform.openai.com/api-keys) or [OpenRouter API keys](https://openrouter.ai/settings/keys).
3. Select a model that supports Chat Completions to make it the default for Chat and the Coding Agent. For agent work, look for tool-calling support. You can also enter the exact **Model ID** and choose **Save settings**. OpenRouter IDs usually include a provider prefix such as `openai/`.
4. Under **Test model**, enter a short prompt and choose **Run test** to verify the model can reply with your account. Model listing and inference are separate requests. If a test reports insufficient credits, check the billing account associated with that provider key.

**Search models** filters the loaded catalog as you type. Type a provider such as `mistralai`, a model name, or part of an ID. **Sort by** offers **Newest first**, **Oldest first**, and **Model ID (A–Z)**. OpenRouter starts with the newest model by the creation date it reports. If the Model ID field is empty, Builder suggests the first result from the full catalog. Click that model or choose **Save settings** to use it in Chat. Searching and sorting keep your current selection, even when the search hides it.

The selected service receives the conversation and any attachments used by the model. Enter each provider’s key once per tab. For example, after entering keys for OpenAI and OpenRouter, select OpenAI again and its key fills in automatically, even after a page reload. Keys are remembered as you enter them, before you choose a model or save settings. For a custom endpoint, use the same server address, port, and base path to retrieve its key. **Forget key** removes only the current endpoint’s key. Speech input and output have separate settings below.

Under **Allow thinking**, choose a **Reasoning effort** for the API model and save it. Builder remembers the choice for that model at that endpoint. The effort names range from **Minimal** through **Maximum**, and each model accepts its own subset. Builder sends the selected effort as `reasoning_effort` for OpenAI and compatible servers, or as `reasoning.effort` for OpenRouter. Browser models use the **Allow thinking** checkbox.

If the endpoint reports that `reasoning_effort` is required or asks for `none`, Builder retries with `none`. If `none` is rejected and the error lists supported values, Builder tries the lowest listed effort. When that retry succeeds with **Allow thinking** off, Builder turns thinking on for that model and saves the working effort for later requests. If the endpoint still rejects the request, Chat shows the error.

With OpenAI's **GPT-6.2 Sol**, Chat and the Basic Chat and Workbench Chat starters send conversation requests without function tools. The model can respond with text and accept images. Choose a model with Chat Completions function calling for Library searches, documents that require the attachment-reading tool, or work in the Coding Agent.

## Connect Ollama or another OpenAI-compatible server

For a thinking-capable Ollama model, save **Allow thinking** and a **Reasoning effort** to request thinking through Chat Completions. Open **Model reasoning** in Chat or Coding Agent when the server returns reasoning text. Models that return only an answer have no reasoning section. Ollama's `/api/show` endpoint can report which thinking levels the model accepts.

1. Start the engine and download or load a model. Choose a model that supports function or tool calling for agent work, and vision support if you want to attach images.
2. Choose **API endpoint**, then the **Inference engine**. For a standard local Ollama session, enter `http://localhost` and port `11434`. The usual local presets are LM Studio on `1234`, llama.cpp on `9931`, vLLM on `8000`, and Jan Desktop on `1337`. For a custom engine or Docker setup, enter the actual host and published port.
3. Allow the Builder origin in the engine’s CORS or browser connection settings. Enter an **API key** if the endpoint needs one. **Available models** refreshes as you edit the host, port, or key. Use **Check connection** to retry if the server comes online afterward.
4. Select a model, or enter its exact **Model ID** if the endpoint does not list it. Choose **Run test**, then **Save settings**.

A supported local Ollama endpoint can also show **Download model from Ollama**, which downloads the given model tag to Ollama’s storage. If the list is empty, check that the server is running, the port is correct, the model is loaded, and the browser has permission to reach it. For CORS, confirm that you allowed the actual Builder address you opened. If a server stops responding during a reply, check the **Idle timeout (seconds)** and server logs. **Allow thinking** applies when the selected model and endpoint support it. API keys saved in Models are scoped to this tab, and **Forget key** clears the current endpoint’s saved key. The endpoint receives the messages and attachments used by inference.

## Set up voice input and output

When you choose **In the browser**, the **Run on** and **Run speech output on** menus default to **WebGPU (GPU)** if the browser can open a WebGPU device. Otherwise they select **WASM (CPU)**. Each menu remembers its own saved choice when that backend is available. If a previously saved GPU is unavailable, apply the WASM selection to switch that service. Whisper Medium requires WebGPU. Choose Whisper Tiny, Base, or Small for WASM transcription.

- **Speech to text** enables dictation and audio attachments. Choose **Local Whisper** with a model, device, and language, then **Download & apply** to enable it. Whisper comes in English and multilingual versions. For API transcription, choose **Via API**. **Use OpenAI** selects `gpt-transcribe` and requires an OpenAI key. **Use SUSI Brain** fills in `http://127.0.0.1:8042/v1/audio/transcriptions` and model ID `small`. Leave the key blank unless your Brain server requires one. Choose **Test transcription** to try the preset or **Save API settings** to use it in Chat.
- **Speech output** adds a speaker control to completed Chat replies. Choose **Local Chatterbox** with a device and language, or **Via API** to send the reply text to a Realtime endpoint. **Download & enable** prepares Chatterbox, which shares one download under `/Models/Chatterbox/` across listed languages.

To read replies with a local SUSI Brain, choose **Speech output → Via API → Use SUSI Brain**. This fills in `http://127.0.0.1:8042/v1/realtime` and model ID `small`. You can edit the model ID or choose another voice before testing. Leave **API key** blank unless your Brain instance requires one. Choose **Test speech output** to hear the voice, then **Save API settings** to use it in Chat. **Use OpenAI** selects the direct OpenAI endpoint, which requires a key. Builder keeps any key you enter in the current browser tab.

Each speech test uses the settings currently shown in its form. You can try an API endpoint, model, voice, or key before saving it.

If Speech output reports **HTTP 503** with **No synthesis model is enabled**, Brain received the request but has no active synthesis model behind the public model ID. Open your Brain server’s **Text-to-speech Configuration**, add the endpoint that hosts your speech model, and switch that model **On**. For a local Ollama installation, use `http://127.0.0.1:11434/v1` in Brain. Keep the Realtime address and `small` in Builder and retry **Test speech output**.

- Under **Speech to text**, choose **Test transcription** to see how the model transcribes “And so, my fellow Americans.” To test another language or recording, choose an audio file first. With **Via API**, the endpoint receives the selected file or the built-in sample.
- Under **Speech output**, edit **Test text** and choose **Test speech output** to hear the selected voice. With **Via API**, the endpoint receives that text. **Stop test** cancels a running transcription or playback.

For browser tests, download the selected local model and runtime first using **Download & apply** for Whisper or **Download & enable** for Chatterbox. After testing an API, choose **Save API settings** to use it in Chat.

For CPU inference, select **In the browser → WASM (CPU)**. Whisper, Chatterbox, and WASM Chat models share a CPU runtime download of about 14 MiB. If you already have the older speech runtime, dictation and playback still work offline. To install the CPU runtime, choose **Download & apply** for Whisper or **Download & enable** for Chatterbox. Builder reuses the downloaded model weights. When you select a WASM speech model, the page shows how many threads it can request. On a cross-origin isolated page with shared memory, Whisper and Chatterbox request one thread per logical processor reported by the browser. For example, a browser reporting 20 logical processors requests 20 threads. Opening Builder from disk or without cross-origin isolation uses one thread. If the pool fails to start, Builder retries the same model with one thread.

To enable shared memory locally, serve Builder on localhost with the response headers `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`. On a Python installation where `python3 -m http.server --help` lists `--header`, run this from the repository root and open `http://127.0.0.1:8000/configuration_models.html`. The localhost address has its own workspace. Download the models there or restore a [workspace backup](08-configuration_workspace.md).

```sh
python3 -m http.server 8000 --bind 127.0.0.1 --directory docs \
  --header Cross-Origin-Opener-Policy same-origin \
  --header Cross-Origin-Embedder-Policy require-corp
```

With a multilingual Whisper model, **Auto-detect** uses the first segment to identify the language and reuses the encoded audio to transcribe that segment. Selecting a known **Spoken language** skips detection. For longer replies, Chatterbox prepares the next part while the current part plays.

If Chrome reports a speech API CORS error when Builder is opened from disk, the page has origin `null`. Chrome can read the response only if the endpoint allows that origin. Check the transcription request in the browser console. If it also shows **401 Unauthorized**, the endpoint rejected authentication. In the same tab, re-enter a valid key under **Speech to text → Transcription API** and choose **Save API settings**. Transcription uploads a recording to the configured endpoint. Speech output first requests a short-lived Realtime session credential, so a transcription error alone does not diagnose playback. To use speech from disk, choose **Local Whisper → Download & apply** for dictation or **Local Chatterbox → Download & enable** for playback. To use an API from a hosted or localhost copy, its endpoint must allow that copy’s origin.

For **HTTP 429** during transcription, Chat shows the reason returned by the endpoint when available. A rate limit means you should wait before retrying. A quota, credit balance, or spend-limit error means you should check the API account and project associated with your key.

For microphone problems, check browser recording permission. For image prompts, verify vision support in the active model. For tool requests that return plain text, verify the model’s tool-calling support and the settings in [Tools](03-configuration_tools.md).
