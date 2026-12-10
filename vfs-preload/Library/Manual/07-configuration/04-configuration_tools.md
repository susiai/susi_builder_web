# Tools, function calling, and agent profiles

[Configuration → Tools](https://susi.ai/configuration_tools.html) lists the built-in tools and lets you edit their descriptions and the maximum calls per reply. A tool call asks Builder to do something outside text generation, such as calculating a value, reading an attachment, searching files, or running code.

## Enable a tool for the right profile

Open [Robot Profiles](../05-robot-build-tools/02-robot_profiles.md), select the profile, check the tools it should receive, and choose **Save profile**. The Workspace profiles start with these defaults.

- **chat** serves general conversations and both chat starters. Its supported tools can include a calculator, a date and time lookup, web fetching, and, in Chat and Workbench Chat, attachments and Library searches. A generated app searches its own workspace.
- **planner** can read and search a selected project and review it. When configured, it can read a shared browser app. Use it for inspection and planning.
- **builder** can change project files and run enabled tools such as Bash, Python, and JavaScript. Code Studio File chat, Linux Terminal Console Chat, and Table Chat use a subset of the builder tools appropriate to their screen.

A tool may also need a ready runtime, a selected project, an active connector, or approval. **Browser Connector** controls permission for interactive browser actions. **MCP connectors** discovers external tools for selection in Robot Profiles. The file and folder checkboxes in [Library Editor](../06-library/02-library_editor.md) control which documents each Library search can return.

## Consult a research team with ask_experts

In **Robot Profiles**, select the profile, enable `ask_experts`, and choose **Save profile**. To use the tool, mark at least two worker entries as **Expert** in **Chat Models**. Each profile starts with this tool off. To consult the team for one message in Chat or Coding Agent regardless of that preference, choose **Expert Panel** beside **Send**. Each consulted model uses the [expert agent definition](../05-robot-build-tools/02-robot_profiles.md) to evaluate the question and conversation. The experts answer without tools before the normal worker model receives the question and their answers.

For example, ask “Consult the experts about the two storage designs we discussed. Which trade-offs matter most?” The tool takes one argument, `prompt`. Each idle expert receives the conversation context and that prompt as its next user message. This includes earlier tool results and attachments present in the context. For API experts, this information goes to their configured endpoints.

The experts answer independently and concurrently. The live progress panel shows each expert’s status. Busy entries are marked as skipped and excluded from the progress total. The calling model receives a list in worker priority order after every participating expert finishes. Each entry identifies the model and contains its answer or an error if that expert failed. An empty list means no expert was available. The calling model must compare the answers and draw its own conclusion.

## Sensor input tools

Choosing **Sensor input** in [Chat](../02-chat.md) lets a queued [sensor reading](../05-robot-build-tools/03-robot_configuration_sensors.md) start a turn with the prompt saved for that sensor. For a text reading, the first model request includes the completed sensor tool call and its result. For example, `sensor_microphone` supplies a transcript. Camera, Screen, and Window attach their captures and change measurements directly to the user message. The **Sensors** checkboxes on a Robot profile select which events can wake the instance.

## Search the Library in Chat and Coding Agent

All four Library searches are on by default for chat, planner, and builder. The **chat** profile supplies the selections for Chat and for the chat profile in Coding Agent. Each profile saves its own selections. The tool description helps the model choose a shelf.

| Tool | When to use it | Example query |
| --- | --- | --- |
| `search_skills` | Find a saved procedure to follow for the current task. | `accessibility review` |
| `search_manual` | Find SUSI Builder controls, setup instructions, and troubleshooting in the Builder Manual. | `restore workspace backup` |
| `search_notebook` | Recall a decision or explanation saved as an Interaction Notebook entry. | `offline storage decision` |
| `search_archive` | Look up a fact in uploaded reference material. Supply the optional `topic` argument to limit the search to one Archive folder. | `battery capacity` with topic `Hardware` |

Skill search returns up to three matching procedures. The other searches return up to three document titles, Library paths, and matching passages. Manual and Notebook search Markdown. Archive also searches plain text, including CSV and extracted document text. Expand a search result to see its matching passages. Select a title to open its source in Library Editor. Clearing its checkbox excludes the file from the next lookup.

Try [four worked examples of Library search](../10-reference/05-library-search.md), including a Notebook lookup from a fresh conversation and an Archive lookup restricted to one topic.

## Descriptions and maximum calls

Tools send the model their names, saved descriptions, and argument schemas. Edit a description to clarify when a function is useful. For example, describe file search as a way to locate the source of a UI label before editing it. The model still needs tool-calling support, and the tool’s schema and actual access determine what it can do.

**Maximum tool calls per reply** defaults to **100**. Every requested call counts, including calls batched together. At the limit, the model can still produce a final answer. If calls are missing or a reply cannot complete a multi-step task, check the limit, selected profile, supported tools, and model first. New chat apps copy relevant tool selections at creation. Use the generated app’s own Tools page to change that copy.
