# Emitter

On a [robot dashboard](../03-robot.md), each emitter card has an **Enable** or **Disable** button. To make the same change here, select the robot under **Apply emitter access to**, choose a **Tool**, and toggle **Enable for** that robot. Its dashboard count updates automatically and the tool selection applies on its next reply. Following **Emitter settings** from a dashboard selects that robot for you. With no default audio file, Sound Emitter plays a built-in chime.

Open [Robot Build Tools → Emitter](https://susi.ai/robot_configuration_emitter.html) to give your Automation agents ways to communicate with you. [Sensors](03-robot_configuration_sensors.md) collect observations. An emitter runs when the agent calls its tool during a reply.

## Enable and test a tool

1. To edit a workspace default, choose **Workspace defaults** under **Apply emitter access to**, select a **Tool**, check **Enable by default for instances without an emitter selection**, and choose **Save workspace settings**. The setting applies to new replies from standard Automation instances using a [tool-capable model](../07-configuration/01-configuration_chat_models.md). Robots created with [Create Robot](../04-create_robot.md) use their saved emitter selections and share the descriptions and playback settings on this page.
2. Edit **Description sent to the model** to clarify when the agent should use the tool. For example, tell Notification Emitter to use **Urgent** only for something that needs immediate attention.
3. Expand **Test emitter output** and choose **Send test output**. The result appears under **Emitter activity**. Test entries work before you enable a tool and are labeled **Test**.
4. Open [Automation](01-robot_build_automation.md), select your instance, and ask it to use the tool. Choose **Emitters** in Automation to view recent activity without leaving the conversation.

| Tool | What it does |
| --- | --- |
| **Speech Emitter** · `emit_speech` | Reads text aloud through your computer speakers. Choose the shared speech method, language and voice in [Voice Models](../07-configuration/02-configuration_voice_models.md). **System voices (in the browser)** uses the browser’s speech service. **Off** disables spoken playback, including replay. |
| **Sound Emitter** · `emit_sound` | Plays an audio file. Upload a file in [File Explorer](../05-build-tools/04-app_build_explorer.md) and enter its absolute workspace path, such as `/Sounds/chime.wav`. Save a **Default audio file** to use it when the tool omits a specific file by passing an empty path. |
| **Notification Emitter** · `emit_notification` | Shows a text alert with an **Info**, **Warning**, or **Urgent** sign. The alert window opens in Automation and the message stays in Emitter activity. |
| **Action Log** · `emit_action_log` | Adds a timestamped entry to Emitter activity. Select **Action log** under **Show** to review those entries. |
| **Question Alert** · `emit_question` | Shows a question with an urgency sign and two to six choices. Select a choice in Emitter activity or the alert window. The existing reply waits up to 45 seconds. If you answer later, the agent can use `read_emitter_answer` with the question ID on a later reply. Choosing an answer does not start a new reply. |

If automatic audio is blocked, choose **Play** beside the entry. **Stop audio** stops the current playback in that tab. Sound files can be up to 25 MiB, and supported formats depend on the browser. Each robot keeps its own output and answers in `emitter-activity.json` inside its folder. Emitter activity brings the robot journals and workspace tests together. Existing robot events move into the matching journal when you view the activity or extract the robot. Open questions stay available through later activity. The workspace keeps up to 200 completed test entries. Text sent to a configured speech endpoint is handled by that selected provider.

The address follows the selected robot. Choose **Workspace defaults** to bookmark the shared settings view. **Emitter access** applies robot grants immediately. **Save workspace settings** applies shared defaults and descriptions. **Send test output** sends a sample directly to the activity panel. To exercise a robot’s model and grant together, ask the robot to use the emitter.

With a named robot selected, **Check this robot’s model tools** opens **Robot capabilities** on its dashboard. Compare the assigned emitter with the registered functions and follow any playback setup link. **Test emitter output** sends a sample directly. To test a model call, activate the robot, ask it to use the emitter and inspect **Tool calls** in Model activity.
