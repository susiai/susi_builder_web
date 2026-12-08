# Chat and conversation timeline

[Chat](https://susi.ai/chat.html) is for questions, writing, discussion, and analysis of files you attach. It uses the **Chat** profile. To have an agent read or change the files of an app, select the app in [Coding Agent](05-build-tools/01-build_codingagent.md).

Chat creates a fresh agent from the [Chat profile](07-configuration/03-configuration_agents.md) each time you send a message. The agent uses the conversation history for context. Its working state lasts for that reply.

## Send a message and manage replies

1. Choose **New Chat** above the conversation to start a separate chat. The button is also visible when the Timeline is closed.
2. Type a request such as “Plan a weekend camping trip for two people without a car” and choose **Send**. Enter sends the prompt. Shift+Enter adds a line break.
3. The first browser model request may wait for a model download. The header shows the selected model and the backend that actually runs. Choose **Stop** to interrupt a reply. Prompts sent during a reply can wait in **Queued prompts**. Use **Resume queue** if the queue pauses.
4. Use **Edit and retry prompt** beside a message to rework an earlier turn. Retrying replaces that turn’s reply and removes the later turns in the same chat. Export a copy first if you want to keep those messages.

When an API model returns reasoning text, such as a thinking-capable model in Ollama, expand **Model reasoning** above the reply to read it as it arrives. Completed reasoning is saved with the reply in the chat history and JSON export. Follow-up prompts, copied replies, and Markdown exports use the answer text separately.

## Search, rename, and export a chat

Use **Search chats** in the Timeline or press Ctrl+K or Command+K. Search checks titles, questions, and answers. All typed words must occur in the same chat, in any order. **Find in chat** searches inside the selected conversation and jumps between matching turns.

SUSI suggests a short title after the first reply. Use the pencil to rename a conversation or the trash icon to delete it after confirmation. **Export Markdown** produces a readable copy. **Export JSON** preserves the conversation for **Import JSON**, which opens the imported file as a separate chat. Conversations are saved as files under `/Chat/` in [File Explorer](05-build-tools/04-build_explorer.md). The filename retains its timestamp, even after you rename the visible title.

Choose **Create Notebook Entry** after a reply to turn the full conversation into an editable essay. The selected model writes it in [Interaction Notebook](06-library/05-library_notebook.md).

## Attach a document, image, or audio file

Choose **Attach files** to include source text or Markdown, CSV, PDF, XLSX, DOCX, PPTX, or another supported text file. For example, attach a sales workbook and ask which month had the most sales. PDF extraction needs readable text. Run optical character recognition (OCR) on a scanned PDF first or use a supported image with a vision model. Attaching or pasting an image requires a model that supports vision.

When enabled in [Voice Models](07-configuration/02-configuration_voice_models.md), microphone dictation and audio attachments use the configured speech-to-text method. A transcription API can receive audio as soon as the file is chosen or the recording stops. The transcript goes into the draft. The speaker button uses the configured speech output for completed replies. On a browser model, inference uses the attached material on your device. With an API model, the selected endpoint receives the prompt and content needed for the request.

## Model choice and available tools

To use an external tool in Chat, open [MCP connectors](07-configuration/05-configuration_mcp.md). Refresh the server’s tools, then open the **Chat** profile in [Agent Profiles](07-configuration/03-configuration_agents.md), enable the function, and save. Send a message asking a tool-capable model to use that function.

Mark at least two worker models as **Expert** in Chat Models to show **Expert Panel** beside **Send**. Type your question and choose **Expert Panel** to ask the idle experts in parallel. The progress panel lists each expert and counts how many requests have finished. It shows which models are working, have answered, failed, or were skipped because they were busy. Browser model downloads show a percentage when their size is known. Each expert uses the [expert agent definition](07-configuration/03-configuration_agents.md) to assess your question and the conversation so far. The usual worker model then reads their answers and replies. The button works even with the Chat profile’s tool switch off. Enable `ask_experts` in [Agent Profiles](07-configuration/03-configuration_agents.md) if you also want Chat to decide when to consult the team on ordinary sends.

The small label below each new answer identifies the model that wrote it. Chat saves this name with the message, including in JSON exports, so you can check it after changing models or reopening the conversation. Older answers without a recorded model have no label.

Chat reserves the first idle model in the **Worker models** list. Set the order in [Chat Models](07-configuration/01-configuration_chat_models.md). Browser inference tries the saved WebGPU model, then WebGL2, then WASM. See [Agent Profiles](07-configuration/03-configuration_agents.md) to configure Chat’s tool availability and [Library Editor](06-library/02-library_editor.md) to choose which Library files Chat can search. See [four Library search examples](10-reference/05-library-search.md) for prompts to try.

**Browser model** also works when you open Builder from disk. The first use needs an internet connection to download the model files. If Chat cannot reach an API endpoint such as `127.0.0.1:8042`, check that its server is running on that port and allows requests from the page you opened. You can move a browser model to the top of the worker list in [Chat Models](07-configuration/01-configuration_chat_models.md). If you opened Builder from disk, an API must accept requests from the browser’s `null` origin before the browser can read its response.

Chat can look up a saved procedure in Skills, a Builder instruction in the Manual, a past decision in the Notebook, or a reference in the Archive. For example, ask “What did we decide about offline storage?” to look up an enabled Notebook entry. The **Chat** profile in **Configuration → Agent Profiles** controls each search.
