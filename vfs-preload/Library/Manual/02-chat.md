# Chat and conversation timeline

[Chat](https://susi.ai/chat.html) is for questions, writing, discussion, and analysis of files you attach. It uses the **chat** profile. To have an agent read or change the files of an app, select the app in [Coding Agent](05-build-tools/01-app_build_codingagent.md).

Chat creates a fresh agent from the [chat profile](05-robot-build-tools/02-robot_profiles.md) each time you send a message. The agent uses the conversation history for context. Its working state lasts for that reply.

## Send a message and manage replies

1. Choose **New Chat** above the conversation to start a separate chat. The button is also visible when the Timeline is closed.
2. Type a request such as “Plan a weekend camping trip for two people without a car” and choose **Send**. Enter sends the prompt. Shift+Enter adds a line break.
3. The first browser model request may wait for a model download. The header shows the selected model and the backend that actually runs. Choose **Stop** to interrupt a reply. Prompts sent during a reply can wait in **Queued prompts**. Use **Resume queue** if the queue pauses.
4. Use **Edit and retry prompt** beside a message to rework an earlier turn. Retrying replaces that turn’s reply and removes the later turns in the same chat. Export a copy first if you want to keep those messages.

Open **Thinking…** above a reply to watch reasoning text arrive from a browser model or API that shares it. You can expand it before the first chunk, collapse it while the answer continues, or reopen **Model reasoning** afterward. Completed reasoning is saved with the reply in the chat history and JSON export. Follow-up prompts, copied replies, and Markdown exports use the answer text separately.

## Receive a sensor reading

Turn on a source in [Sensors](05-robot-build-tools/03-robot_configuration_sensors.md) and choose it under **Sensor input** in the receiving conversation. An idle Chat takes one eligible reading at a time, oldest first. Readings arriving while that conversation is generating a reply are skipped for that conversation, including across reloads. New readings can start turns again after the reply finishes. Subscribed Automation instances can independently collect the same retained reading. Each turn starts with the source’s saved **Sensor prompt**. Text readings arrive as the result of an already completed sensor tool call. For example, set Terminal’s prompt to “Translate this line into German” and submit a line. The model receives both in its first request and can translate it immediately.

New camera, screen, and window readings include the previous sample and the threshold-crossing sample as attachments to the sensor prompt. Vision models receive both images in that order. Text-only browser models receive the measured change. An API model receives the reading at its selected endpoint. Choose an image-capable API model for snapshots. **Off**, switching conversations, or leaving Chat disconnects the source. Chat can collect a retained image during its pickup window of up to 60 seconds. Saved images remain in the conversation after removal from the sensor stack. If a reply fails, **Edit and retry prompt** reuses the saved reading.

## Search, rename, and export a chat

Use **Search chats** in the Timeline or press Ctrl+K or Command+K. Search checks titles, questions, and answers. All typed words must occur in the same chat, in any order. **Find in chat** searches inside the selected conversation and jumps between matching turns.

SUSI suggests a short title after the first reply. Use the pencil to rename a conversation or the trash icon to delete it after confirmation. **Export Markdown** produces a readable copy. **Export JSON** preserves the conversation for **Import JSON**, which opens the imported file as a separate chat. Conversations are saved as files under `/Chat/` in [File Explorer](05-build-tools/04-app_build_explorer.md). The filename retains its timestamp, even after you rename the visible title.

Choose **Create Notebook Entry** after a reply to turn the full conversation into an editable essay. The selected model writes it in [Interaction Notebook](06-library/05-library_notebook.md).

## Attach a document, image, or audio file

Drag one or more files onto the chat or choose **Attach files**. The files appear above the message box in the current draft. Remove any you do not need before sending. You can include source text or Markdown, CSV, PDF, XLSX, DOCX, PPTX, or another supported text file. For example, attach a sales workbook and ask which month had the most sales. PDF extraction needs readable text. Run optical character recognition (OCR) on a scanned PDF first or use a supported image with a vision model. Attaching or pasting an image requires a model that supports vision.

Dictation and audio attachments use multilingual Whisper Tiny by default. The first recording or audio file starts the download and shows progress. [Voice Models](07-configuration/02-configuration_voice_models.md) changes the transcription method for Chat, Code Studio and robot microphones. With system speech recognition, use **Record audio**, speak and choose **Stop recording** to insert the transcript in the prompt. File recognition requires browser support for audio-track input. A transcription API can receive audio as soon as the file is chosen or the recording stops. The transcript goes into the draft. The speaker button reads completed replies using the same saved speech method and voice as robot Speech Emitters. On a browser model, inference uses the attached material on your device. With an API model, the selected endpoint receives the prompt and content needed for the request.

## Model choice and available tools

To use an external tool in Chat, open [MCP connectors](07-configuration/05-configuration_mcp.md). Refresh the server’s tools, then open the **chat** profile in [Robot Profiles](05-robot-build-tools/02-robot_profiles.md), enable the function, and save. Send a message asking a tool-capable model to use that function.

Mark at least two worker models as **Expert** in Chat Models to show **Expert Panel** beside **Send**. Type your question and choose **Expert Panel** to ask the idle experts in parallel. The progress panel lists each expert and counts how many requests have finished. It shows which models are working, have answered, failed, or were skipped because they were busy. Browser model downloads show a percentage when their size is known. Each expert uses the [expert agent definition](05-robot-build-tools/02-robot_profiles.md) to assess your question and the conversation so far. The usual worker model then reads their answers and replies. The button works even with the chat profile’s tool switch off. Enable `ask_experts` in [Robot Profiles](05-robot-build-tools/02-robot_profiles.md) if you also want Chat to decide when to consult the team on ordinary sends.

The small label below each new answer identifies the model that wrote it. Chat saves this name with the message, including in JSON exports, so you can check it after changing models or reopening the conversation. Older answers without a recorded model have no label.

Chat reserves the first idle model in the **Worker models** list. Set the order in [Chat Models](07-configuration/01-configuration_chat_models.md). Browser inference tries the saved WebGPU model, then WebGL2, then WASM. See [Robot Profiles](05-robot-build-tools/02-robot_profiles.md) to configure Chat’s tool availability and [Library Editor](06-library/02-library_editor.md) to choose which Library files Chat can search. See [four Library search examples](10-reference/05-library-search.md) for prompts to try.

**Browser model** also works when you open Builder from disk. The first use needs an internet connection to download the model files. If Chat cannot reach an API endpoint such as `127.0.0.1:8042`, check that its server is running on that port and allows requests from the page you opened. You can move a browser model to the top of the worker list in [Chat Models](07-configuration/01-configuration_chat_models.md). If you opened Builder from disk, an API must accept requests from the browser’s `null` origin before the browser can read its response.

Chat can look up a saved procedure in Skills, a Builder instruction in the Manual, a past decision in the Notebook, or a reference in the Archive. For example, ask “What did we decide about offline storage?” to look up an enabled Notebook entry. The **chat** profile in **Robot Build Tools → Robot Profiles** controls each search.
