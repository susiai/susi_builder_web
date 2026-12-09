# Agent Profiles

Open [Configuration → Agent Profiles](https://susi.ai/configuration_agents.html) to define an agent’s initial purpose, instructions, and tools. Choose its inference engine and model in [Chat Models](01-configuration_chat_models.md).

## Select and edit a profile

The profile library lists **Built-in** profiles first, followed by **Workspace** (builder, chat, and planner), **Coding Agent**, and **Automation**. Names are alphabetical within each type. A badge beside the name shows the profile type in both the list and the editor. The list shows the purpose underneath. Choose the radio button beside a name to open its settings. To change the purpose, open **Edit selected purpose** below the table, edit the text, and choose **Save profile**.

The editor shows the same fields for every selection. Fields outside the profile’s scope are empty and unavailable. **Mission**, **Knowledge**, and **Sensors** are available only for **Automation** profiles. **Selected text instructions** applies to the **coding** built-in prompt. Switching rows keeps your unsaved edits until you leave the page.

Under **Sensors**, check the sources to associate with the definition and choose **Save profile**. Each checkbox shows the source name and its stable tag. For example, **Terminal** saves `terminal` and **Web page text** saves `web-text`. Clear a checkbox and save to remove an assignment. Duplicating an Automation profile as another Automation profile copies its selected tags. Creating an instance in [Automation](../05-build-tools/06-build_automation.md) copies these subscriptions. Select **Start agent** on the instance to collect readings. Set session and learning limits on the instance in Automation. Start and stop sources and configure their prompts in [Sensors](10-configuration_sensors.md).

## Profiles and agent lifetimes

A profile is a reusable definition. An agent is an instance created from that definition with its own mutable state. In Chat and Coding Agent, sending a message creates an agent for that reply. The same agent handles each tool call during the reply. A tool can change its working instructions or narrow its available tools. When the reply finishes, fails, or stops, the agent’s lifetime ends. A follow-up starts a fresh agent with the conversation history and the current profile.

Saving a profile changes the starting state for future agents. Conversation history, project edits, and run activity remain available according to the workspace’s usual storage rules. Automation instances keep their copied definition and memory across runs.

## Define a profile for Automation

Choose **Automation** under **New profile type**, enter a name such as `manual-review`, and choose **Create**. Set the purpose, instructions and tools, then fill in the Automation fields.

| Field | Starting state for each agent |
| --- | --- |
| **Mission** | The initial target. For example, “Find manual examples that reference retired controls.” An agent may overwrite its own mission as its target changes. |
| **Sensors** | The sensor tags associated with the definition. A new blank profile starts with an empty selection. |
| **Knowledge** | The starting text for the agent’s documentation area. Include relevant paths, review criteria, or earlier findings. An agent can extend its own copy as it learns. |

**Save profile** stores the definition. Choose **New Agent** in [Automation](../05-build-tools/06-build_automation.md) to create a persistent instance from the saved definition. To prepare another definition, enter a new name and choose **Duplicate selected profile**. An agent’s revised mission and added knowledge belong to that instance. Later agents start from the saved profile.

## Create a profile for Coding Agent

1. Select **planner** in the profile library. Enter `documentation-reviewer` under **New profile name** and choose **Duplicate selected profile**.
2. Describe the purpose and enter instructions such as “Check the project’s documentation for outdated examples. Cite each file and suggest a correction.”
3. Use **Find a tool** to find `read_file`, `search_files`, or `search_manual`. Select the tools the reviewer needs and choose **Save profile**.
4. Open or reload [Coding Agent](../05-build-tools/01-build_codingagent.md), choose **documentation-reviewer** in the agent picker, and ask it to review a project.

**Create** starts a blank profile with no tools selected. Names may contain letters, numbers, underscores, and hyphens. Create and Duplicate require a unique name across all profile types. For example, an Automation profile named `Manual-Review` reserves `manual-review` for the whole library. **Duplicate selected profile** copies the purpose, instructions and all tool selections shown in the editor. Later edits to either profile are independent. To remove a **Coding Agent** or **Automation** profile, choose the trash button beside its name and confirm. Existing Automation instances keep their own definitions, logs, and memory in `/Agents/`. You can delete a row while editing another profile. Deleting the selected profile opens the builder profile.

## Access and tool permissions

Select any built-in tool or discovered [MCP connector function](05-configuration_mcp.md) and choose **Save profile**. The profiles builder, planner, and chat start with their previous tool selections, including any workspace overrides. A blank custom or Automation profile starts with every tool unchecked.

The **Tools** table expands to show every available tool on the page. Each row shows the tool’s name, a one-line description preview, and an **Enabled** checkbox. Hover over the description to see the complete text, or move keyboard focus to it to expand the text in the row. **Find a tool** searches names and full descriptions. Filtering keeps your selections, including tools in rows outside the search results.

A page can run the selected tools it supports. For example, enabling `edit_file` for planner lets it edit the selected project in Coding Agent. Code Studio file chat, Linux Terminal chat, and Table Chat use the builder profile’s instructions on every reply and its selected tools for the open file, terminal session, or table. A new Basic Chat or Workbench Chat app copies the chat profile’s instructions and applicable built-in tool selections when you create it. Browser actions require a connected browser. You can select `ask_experts` before setting up the two expert workers it needs to run. Edit shared built-in tool descriptions and the call limit in [Tools](04-configuration_tools.md).

## Built-in profiles

Select a built-in profile to edit its purpose and instructions. For ordinary replies, edit **chat** under **Workspace**. Coding Agent uses the instructions on the selected profile.

| Profile | Used for |
| --- | --- |
| **expert** | Independent Expert Panel assessments. |
| **chat-title** | Conversation and notebook titles. |
| **chat-summary** | Essays saved to the [Interaction Notebook](../06-library/05-library_notebook.md). |
| **coding** | File chat in [Code Studio](../05-build-tools/03-build_codestudio.md). Keep `<file>` in the instructions for the open file and `<marked>` in the selected text instructions. |

For a decision log, select **chat-summary**, enter “Describe the decision, alternatives, and evidence,” save, and choose **Create Notebook Entry** in a conversation.

## Storage and recovery

**Save profile** writes to the workspace’s `/config.json`. The profiles builder, planner, and chat use `agents.profiles`. Built-in, Coding Agent, and Automation profiles use `agentDefinitions`. The chat profile’s system prompt is `agents.profiles.chat.systemPrompt`. Each user-created definition declares its type with `"kind": "coding"` or `"kind": "automation"`. Opening the profile library adds this field to older definitions. A duplicate receives the type selected under **New profile type**. Each Automation definition includes its starting mission, sensors, and knowledge.

Builder moves existing profile files from `/Agents/` into configuration when the workspace opens. It preserves saved instructions and tool selections and removes the imported files. Older custom prompts without a tool list start with no tools selected. Unrecognized or unreadable files stay available for inspection in Code Studio. The `/Agents/` folder holds persistent Automation instances. Chat and Coding Agent create their agents in memory for each reply.

**Restore defaults** fills the editor with the configured defaults when available. Choose **Save profile** to apply them. If another tab changed a field, copy your draft, reload the page, and reapply your edit. You can repair an invalid JSON file in Code Studio.
