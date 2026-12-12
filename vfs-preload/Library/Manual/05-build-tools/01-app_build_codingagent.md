# Coding Agent and project chat

[Coding Agent](https://susi.ai/app_build_codingagent.html) uses an AI model to read, review, change, and test files in a selected app. Use it when the question involves a workspace project. Regular [Chat](../02-chat.md) has its own conversation timeline and works with the files you explicitly attach.

Open **Thinking…** during a chat reply to watch reasoning text from a model that shares it. The disclosure can stay closed while you work.

## Make your first change

1. Open a project from **Apps → Coding Agent**, select it in **Projects**, or choose **New project**.
2. To give the agent a reference, drag files onto the project chat or choose **Attach files**. Review the attachments above the message box. Select **builder** for an edit. Ask for one concrete result, such as “Add a checklist with three items and a reset button. Keep the existing colors.”
3. Read the reply and expand the tool results or changed-file review. Verify the behavior with **View** beside the project. Open the saved file in [Code Studio](03-app_build_codestudio.md) for a closer look.
4. Ask a small follow-up and test it separately. Back up or export the project before larger changes.

## chat, planner, and builder profiles

| Profile | Typical request | Default tools and access |
| --- | --- | --- |
| **chat** | “Explain what a CSS media query does.” | Answer general questions and use applicable conversation tools without project file access. |
| **planner** | “Read the app and explain why mobile navigation wraps.” | Read and search project files, review, and plan. Can read explicitly shared browser app content when enabled. |
| **builder** | “Fix that wrapping issue and check the app.” | Read and change project files, run enabled code tools, and use configured integrations subject to their permissions. |

Create or duplicate a profile in [Robot Profiles](../05-robot-build-tools/02-robot_profiles.md) to use your own instructions and tools. Reload Coding Agent to see a newly created profile in the picker. Each reply creates an agent from the selected profile. The conversation and project changes carry forward after that agent’s lifetime ends. Configure the call limit in [Tools](../07-configuration/04-configuration_tools.md). The profiles chat, planner, and builder can each search the four Library shelves. Use [Library Editor](../06-library/02-library_editor.md) to choose which files a search may return. Try the [Library search examples](../10-reference/05-library-search.md) in any of the three profiles. File tools operate on the selected project. A compatible model needs tool-calling support to use the tools in the interface. Each model call uses the first idle entry in the worker. Set priorities for coding requests in [Chat Models](../07-configuration/01-configuration_chat_models.md).

Choose **Create Notebook Entry** below the conversation to capture a project decision or implementation detail. The selected model uses the project conversation, including its tool results, to write a Markdown document in [Interaction Notebook](../06-library/05-library_notebook.md).

To compare approaches, mark at least two worker models as **Expert** in Chat Models. Enter a project question and choose **Expert Panel** beside **Send**, for example “Which of the two navigation layouts we discussed is easier to maintain?” The available experts receive the project conversation and use the [expert agent definition](../05-robot-build-tools/02-robot_profiles.md) to answer independently without tools. The progress panel shows each model’s status, including any skipped because they were busy. The selected agent evaluates the answers and continues with its usual project permissions. The button works even when the profile’s `ask_experts` switch is off.

The model name below each answer stays with the message in the project conversation. If your API model returns reasoning text, expand **Model reasoning** above the reply to inspect what it returned. The file review and tool results show the actions the agent actually took.

## Review files and run code

Ask builder to identify the relevant file before a complex edit. You can ask it to check a saved file, search source code, apply a targeted patch, or run a test. As the agent works, the conversation can show tool calls, results, and tracked file changes. **Stop** interrupts the active reply. Review the project before assuming that already committed edits were undone.

- **Bash** uses Debian. Coding Agent mounts the selected project at `~/susi`, so `./index.html` refers to that app’s entry page. Active workspace Linux shells can hold the shared Debian disk. Exit those shells if a project run is waiting. See [Linux Terminal](02-app_build_unkernel-linux-bash.md).
- **Python** runs an existing project script with Pyodide and a project filesystem under `/workspace`. The runtime and supported imported packages may download on first use. Pending writes from an interrupted run are discarded.
- **JavaScript** runs a saved module in an isolated runtime with the project mounted at `/workspace`. It supports local module imports, console output, and a subset of `node:fs/promises`. Successful runs commit their file changes together.

### Use one path across tools

Ask “Use Bash to save a report at ./report.txt, then read it back with the file tool.” File tools and search also recognize `~/susi/report.txt` and `/home/user/susi/report.txt`. A path beginning with `./` always names a literal path inside the project, even when a child has the same name as the app. In file tool arguments `/workspace/report.txt` refers to a child folder named `workspace`. Inside Python or JavaScript, the runner itself uses `/workspace` for the project root. Prefer `./report.txt` in both cases.

The leading slash matters. In a file tool, `/home/user/susi/report.txt` opens `./report.txt` at the app root. The relative path `home/user/susi/report.txt` opens a file three folders down, at `./home/user/susi/report.txt`.

Each Bash call starts at the selected app root. Files elsewhere on the native Debian disk are shared across Linux sessions and stay outside **File changes**. If the run has stopped or the project no longer matches it, reopen the intended project before retrying.

To diagnose a missing ability, check the selected tool in Robot Profiles and whether the model and runtime are ready. For an MCP function, open [MCP connectors](../07-configuration/05-configuration_mcp.md) and refresh the list of functions. For browser actions, see [Browser Connector](../07-configuration/06-configuration_browser.md).
