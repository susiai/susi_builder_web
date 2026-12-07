# Voice Models

Open [Configuration → Voice Models](https://susi.ai/configuration_voice_models.html) to set up dictation, audio transcription, or spoken replies. Choose a browser model for on-device processing or connect a speech API. Configure the model that answers in [Chat Models](01-configuration_chat_models.md).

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

To enable shared memory locally, serve Builder on localhost with the response headers `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`. On a Python installation where `python3 -m http.server --help` lists `--header`, run this from the repository root and open `http://127.0.0.1:8000/configuration_voice_models.html`. The localhost address has its own workspace. Download the models there or restore a [workspace backup](09-configuration_workspace.md).

```sh
python3 -m http.server 8000 --bind 127.0.0.1 --directory docs \
  --header Cross-Origin-Opener-Policy same-origin \
  --header Cross-Origin-Embedder-Policy require-corp
```

With a multilingual Whisper model, **Auto-detect** uses the first segment to identify the language and reuses the encoded audio to transcribe that segment. Selecting a known **Spoken language** skips detection. For longer replies, Chatterbox prepares the next part while the current part plays.

If Chrome reports a speech API CORS error when Builder is opened from disk, the page has origin `null`. Chrome can read the response only if the endpoint allows that origin. Check the transcription request in the browser console. If it also shows **401 Unauthorized**, the endpoint rejected authentication. In the same tab, re-enter a valid key under **Speech to text → Transcription API** and choose **Save API settings**. Transcription uploads a recording to the configured endpoint. Speech output first requests a short-lived Realtime session credential, so a transcription error alone does not diagnose playback. To use speech from disk, choose **Local Whisper → Download & apply** for dictation or **Local Chatterbox → Download & enable** for playback. To use an API from a hosted or localhost copy, its endpoint must allow that copy’s origin.

For **HTTP 429** during transcription, Chat shows the reason returned by the endpoint when available. A rate limit means you should wait before retrying. A quota, credit balance, or spend-limit error means you should check the API account and project associated with your key.

For microphone problems, check browser recording permission.
