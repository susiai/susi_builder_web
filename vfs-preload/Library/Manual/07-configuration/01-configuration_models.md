# Models, local AI, and speech settings

Open [Configuration → Models](https://susi.ai/configuration_models.html) to choose the language model for Chat and the Coding Agent. Inference is the work the model does to turn a prompt into a reply. **Browser model** does it in your browser. **API endpoint** sends the request to a server, which can run on your own computer or elsewhere.

## Use a browser model offline

1. Choose **Browser model** and look under **Available models**. Choose a model for each backend. Run **Test model → Run test** with a short prompt. Save any remaining changes with **Save settings**.
2. Chat tries **Primary · WebGPU** first, **Second · WebGL2** next, then the **WASM** fallback. WebGPU and WebGL2 run on the GPU. WASM runs on the CPU. The model name and active backend are shown in Chat.
3. Allow the first download to finish. Model assets are saved under `/Models/Chat/` in browser storage. Once a model and its runtime are available, browser inference can run offline in that browser workspace.

The default GPU model is **LFM3 1.7B**. The default WASM fallback is **LFM2.5 350M**. Smaller models can help with startup time and memory limits. Qwen3.5 0.8B, Llama 3.2 1B Instruct, and LFM2.5 350M are browser text options shown in the GPU list. Consult the page’s current available models and vision indicators before attaching an image. WebGPU and WASM can reuse an already-processed prompt prefix for follow-ups. Changes to earlier text or images can require reprocessing. WASM can use multiple threads when the browser provides shared memory and cross-origin isolation.

## Connect Ollama or another OpenAI-compatible server

1. Start the engine and download or load a model. Choose a model that supports function or tool calling for agent work, and vision support if you want to attach images.
2. Choose **API endpoint**, then the **Inference engine**. For a standard local Ollama session, enter `http://localhost` and port `11434`. The usual local presets are LM Studio on `1234`, llama.cpp on `9931`, vLLM on `8000`, and Jan Desktop on `1337`. For a custom engine or Docker setup, enter the actual host and published port.
3. Allow the Builder origin in the engine’s CORS or browser connection settings. Enter an **API key** if the endpoint needs one. Look under the selected engine’s setup instructions on Models for details.
4. Select a model, or enter its exact **Model ID** if the endpoint does not list it. Choose **Run test**, then **Save settings**.

A supported local Ollama endpoint can also show **Download model from Ollama**, which downloads the given model tag to Ollama’s storage. If the list is empty, check that the server is running, the port is correct, the model is loaded, and the browser has permission to reach it. For CORS, confirm that you allowed the actual Builder address you opened. If a server stops responding during a reply, check the **Idle timeout (seconds)** and server logs. **Allow thinking** applies when the selected model and endpoint support it. API keys saved in Models are scoped to this tab, and **Forget key** clears the current endpoint’s saved key. The endpoint receives the messages and attachments used by inference.

## Set up voice input and output

- **Speech to text** enables dictation and audio attachments. Choose **Local Whisper** with a model, device, and language, or configure a **Transcription API** with its endpoint, model, and key. **Download & apply** enables the local selection. Whisper comes in English and multilingual versions. A configured API receives the audio it transcribes. The OpenAI preset uses `gpt-transcribe`.
- **Speech output** adds a speaker control to completed Chat replies. Choose **Local Chatterbox** with a device and language, or a **Realtime API** with a voice and key. **Download & enable** prepares Chatterbox, which shares one download under `/Models/Chatterbox/` across listed languages. Using a Realtime API sends the reply text to the configured endpoint.

If Chrome reports a speech API CORS error when Builder is opened from disk, the page has origin `null`. Chrome can read the response only if the endpoint allows that origin. Check the transcription request in the browser console. If it also shows **401 Unauthorized**, the endpoint rejected authentication. In the same tab, re-enter a valid key under **Speech to text → Transcription API** and choose **Save API settings**. Transcription uploads a recording to the configured endpoint. Speech output first requests a short-lived Realtime session credential, so a transcription error alone does not diagnose playback. To use speech from disk, choose **Local Whisper → Download & apply** for dictation or **Local Chatterbox → Download & enable** for playback. To use an API from a hosted or localhost copy, its endpoint must allow that copy’s origin.

For **HTTP 429** during transcription, Chat shows the reason returned by the endpoint when available. A rate limit means you should wait before retrying. A quota, credit balance, or spend-limit error means you should check the API account and project associated with your key.

For microphone problems, check browser recording permission. For image prompts, verify vision support in the active model. For tool requests that return plain text, verify the model’s tool-calling support and the settings in [Tools](03-configuration_tools.md).
