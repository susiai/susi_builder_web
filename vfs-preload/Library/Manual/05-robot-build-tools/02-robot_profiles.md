# Robot Profiles

Open [Robot Build Tools → Robot Profiles](https://susi.ai/robot_profiles.html) to define an agent’s initial purpose, instructions, and tools. Choose its inference engine and model in [Chat Models](../07-configuration/01-configuration_chat_models.md).


Select **Continuation** under **Sensors** to give future robots from this profile a timer for working toward their mission and plan. Built-in profiles leave it unchecked. The first time a robot activates a sensor, it copies the prompts and settings for that sensor. Select the pencil beside the sensor’s name on the robot dashboard to edit its copy. Set the workspace timing and prompt defaults in [Sensors](03-robot_configuration_sensors.md#continuation-timer).

## Select and edit a profile

The profile library opens with **Robot archetypes** selected. Set **Show profiles** to **All profiles** to also see **Workspace** (builder, chat, and planner), **Coding Agent**, and **Built-in**. Names are alphabetical within each type. A badge beside the name shows the profile type in both the list and the editor. The list shows the purpose underneath. Choose the radio button beside a name to open its settings. To change the purpose, open **Edit selected purpose** below the table, edit the text, and choose **Save profile**.

Fields outside the profile’s scope are empty and unavailable. **Mission**, **Knowledge**, and **Sensors** are available only for **Robot** profiles. **Selected text instructions** applies to the **coding** built-in prompt. Switching rows keeps your unsaved edits until you leave the page.

Under **Sensors**, check the sources to associate with the definition and choose **Save profile**. Open **Capability check** to review setup requirements and the model functions a new robot would receive with these edits. Each checkbox shows the source name and its stable tag. For example, **Terminal** saves `terminal` and **Web page text** saves `web-text`. Clear a checkbox and save to remove an assignment. Duplicating a Robot profile as another Robot profile copies its selected tags. For a new robot, select the sources under **Function blocks** in [Create Robot](../04-create_robot.md). In [Automation](01-robot_build_automation.md), select the robot and choose **Start robot** to collect readings. Set session and learning limits on the instance in Automation. Start and stop sources and configure their prompts in [Sensors](03-robot_configuration_sensors.md).

## Profiles and agent lifetimes

A profile is a reusable definition. An agent is an instance created from that definition with its own mutable state. In Chat and Coding Agent, sending a message creates an agent for that reply. The same agent handles each tool call during the reply. A tool can change its working instructions or narrow its available tools. When the reply finishes, fails, or stops, the agent’s lifetime ends. A follow-up starts a fresh agent with the conversation history and the current profile.

Saving a profile changes the starting state for future agents. Conversation history, project edits, and run activity remain available according to the workspace’s usual storage rules. Automation instances keep their copied definition and memory across runs.

## Define a robot archetype

Choose **Robot** under **New profile type**, enter a name such as `manual-review`, and choose **Create**. Set the purpose, instructions and tools, then fill in the Robot fields.

| Field | Starting state for each agent |
| --- | --- |
| **Mission** | The initial target. For example, “Find manual examples that reference retired controls.” The default Mind instructions reserve mission changes for an invalid, unethical, unwanted, or contradictory objective. The robot tracks nearer-term targets in `plan.md`. |
| **Sensors** | The sensor tags associated with the definition. A new blank profile starts with an empty selection. |
| **Emitters** | Select the tools the robot uses to speak, play sound, show a message, write to its log, or ask a question. |
| **Robot wireframe** | Choose the OBJ that gives new robots their appearance. |
| **Sensor log limits** | Set the idle time, readings per log, and number of logs to keep. |
| **Knowledge** | The starting text for the agent’s documentation area. Include relevant paths, review criteria, or earlier findings. An agent can extend its own copy as it learns. |

**Save profile** stores the archetype. Choose **Create robot from this archetype** to open its tile in [Create Robot](../04-create_robot.md). Companion, Scout, and the other eight starter archetypes use this same library. For example, duplicate Lookout as `ParcelWatch`, add the Question Alert emitter, and save. Each robot created from ParcelWatch starts with that emitter and can develop its own knowledge.

To prepare another definition, enter a new name and choose **Duplicate selected profile**. An agent’s revised mission and added knowledge belong to that instance. Later agents start from the saved profile.

## Create a profile for Coding Agent

1. Select **planner** in the profile library. Enter `documentation-reviewer` under **New profile name** and choose **Duplicate selected profile**.
2. Describe the purpose and enter instructions such as “Check the project’s documentation for outdated examples. Cite each file and suggest a correction.”
3. Use **Find a tool** to find `read_file`, `search_files`, or `search_manual`. Select the tools the reviewer needs and choose **Save profile**.
4. Open or reload [Coding Agent](../05-build-tools/01-app_build_codingagent.md), choose **documentation-reviewer** in the agent picker, and ask it to review a project.

**Create** starts a blank profile with no tools selected. Names may contain letters, numbers, underscores, and hyphens. Create and Duplicate require a unique name across all profile types. For example, a Robot profile named `Manual-Review` reserves `manual-review` for the whole library. **Duplicate selected profile** copies the purpose, instructions and all tool selections shown in the editor. Later edits to either profile are independent. To remove a **Coding Agent** or **Robot** profile, choose the trash button beside its name and confirm. Existing Automation instances keep their own definitions, logs, and memory in `/Agents/`. You can delete a row while editing another profile. Deleting the selected profile opens the builder profile.

## Access and tool permissions

Select a built-in tool or discovered [MCP connector function](../07-configuration/05-configuration_mcp.md) and choose **Save profile**. The profiles builder, planner, and chat start with their previous tool selections, including any workspace overrides. A blank custom or Robot profile starts with every tool unchecked.

Every robot also receives Builder’s project file tools and script runners, rooted in its own Mind folder. Find these tools by name in the **Tools** table, for example `list_files`, `read_file`, or `write_file`. Their checked boxes are fixed because every robot inherits them. Robot profiles offer the additional tools and MCP connector functions available to the robot. Older grants remain visible for review. Every profile shows the full tool catalog. **Always on** identifies inherited robot tools, and **Unavailable** identifies tools the robot cannot run. Each row shows the tool’s name, a one-line description preview, and an **Enabled** checkbox. Hover over the description to see the complete text, or move keyboard focus to it to expand the text in the row. **Find a tool** searches names and full descriptions. Filtering keeps your selections, including tools in rows outside the search results.

A page can run the selected tools it supports. For example, enabling `edit_file` for planner lets it edit the selected project in Coding Agent. Code Studio file chat, Linux Terminal chat, and Table Chat use the builder profile’s instructions on every reply and its selected tools for the open file, terminal session, or table. A new Basic Chat or Workbench Chat app copies the chat profile’s instructions and applicable built-in tool selections when you create it. Browser actions require a connected browser. You can select `ask_experts` before setting up the two expert workers it needs to run. Edit shared built-in tool descriptions and the call limit in [Tools](../07-configuration/04-configuration_tools.md).

## Built-in profiles

Select a built-in profile to edit its purpose and instructions. For ordinary replies, edit **chat** under **Workspace**. Coding Agent uses the instructions on the selected profile.

| Profile | Used for |
| --- | --- |
| **expert** | Independent Expert Panel assessments. |
| **chat-title** | Conversation and notebook titles. |
| **chat-summary** | Essays saved to the [Interaction Notebook](../06-library/05-library_notebook.md). |
| **coding** | File chat in [Code Studio](../05-build-tools/03-app_build_codestudio.md). Keep `<file>` in the instructions for the open file and `<marked>` in the selected text instructions. |

For a decision log, select **chat-summary**, enter “Describe the decision, alternatives, and evidence,” save, and choose **Create Notebook Entry** in a conversation.

## Storage and recovery

**Save profile** writes to the workspace’s `/config.json`. The profiles builder, planner, and chat use `agents.profiles`. Built-in, Coding Agent, and Robot profiles use `agentDefinitions`. The chat profile’s system prompt is `agents.profiles.chat.systemPrompt`. Each user-created definition declares its type with `"kind": "coding"` or `"kind": "automation"`. A duplicate receives the type selected under **New profile type**. Each Robot definition includes its starting mission, sensors, and knowledge.

Opening the profile library reads the definitions in place. Older custom prompts without a tool list start with no tools selected. Unrecognized or unreadable files stay available for inspection in Code Studio. The `/Agents/` folder holds persistent Automation instances. Chat and Coding Agent create their agents in memory for each reply.

**Restore defaults** fills the editor with the configured defaults when available. Choose **Save profile** to apply them. If another tab changed a field, copy your draft, reload the page, and reapply your edit. You can repair an invalid JSON file in Code Studio.

The page address follows the selected profile. Bookmark it to return to the same archetype or workspace profile.
