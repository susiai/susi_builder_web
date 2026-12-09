# Automation

Open **Build Tools → Automation** to chat with a persistent agent or review a conversation started by a sensor. Each instance has its own instructions, memory files, and conversation history in the browser workspace.

Open **Thinking…** during a chat reply to watch reasoning text from a model that shares it. The disclosure can stay closed while you work.

## Create and chat with an agent

1. In [Agent Profiles](../07-configuration/03-configuration_agents.md), create a profile of type **Automation**. Enter its purpose, instructions, starting mission and knowledge. Select the sensor tags it should receive and save the profile.
2. Open **Automation**, choose **New Agent**, select the definition, and choose **Create agent**. The sidebar lists the instance under the definition name followed by its local creation timestamp. Use **Rename** to move the entire instance under another folder name.
3. Select an instance in the **Agents** sidebar. Its conversation opens on the right, with the message box beneath it. Press **Enter** or choose **Send** to submit a message. **Shift + Enter** inserts a new line. In the sidebar, choose **New chat** for a fresh conversation or select an earlier timestamp under **Conversation log** to read it and add a follow-up. On a narrow screen, the **Agents** button opens the sidebar. **Stop reply** interrupts the current reply. **Continue reply** resumes a log with an unanswered turn.

To delete one conversation, select its timestamp under **Conversation log**, choose the trash button (**Delete log** on narrow screens), and confirm the timestamp and agent name. If a reply is running in that log, wait for it to finish or choose **Stop reply** first. Deleting the log removes its messages, images, and pending sensor replies. The agent keeps its other conversations and its files in History and Knowledge, including experience notes already saved from that log. If you delete the last log, **New chat** starts a fresh conversation.

## Use a sensor to start a log

For a manual example, select **Terminal** in the definition before creating the instance. Choose **Start agent**. Open [Sensors](../07-configuration/10-configuration_sensors.md) in a second tab, set the Terminal sensor prompt to “Record this observation in History”, enable Terminal, and submit a line. During the 10-second review window, you can delete the reading in Sensors. After review, each awake subscribed instance adds the Terminal prompt, completed tool call, and submitted line to its sensor conversation. Camera, Screen, and Window instead deliver a single user message with the sensor prompt, measured change, and before-and-after images. A vision-capable model can compare both samples to interpret the measured change.

The **Awake** status lists the sensors copied into this instance. For a camera test, leave Sensors open in a second tab, wait for **Watching**, and briefly cover the lens. The camera queues a before-and-after pair when the changed area reaches the threshold. After the 10-second review window, choose **Open latest sensor log** if you are viewing another conversation. The log shows the delivered prompt, images, and reply.

Keep Sensors open to collect events and Automation open to run the model. Each sensor turn ends with the model’s visible assessment in that log, including a brief reason when no action is warranted. An emitter is only needed for a response outside the conversation.

If the endpoint fails or produces an empty answer, the log status shows the error and the next attempt. An awake agent retries with increasing delays from five seconds to five minutes. Choose **Continue reply** to retry immediately after correcting [Chat Models](../07-configuration/01-configuration_chat_models.md). Stopping an in-progress reply pauses that turn until you continue it. When Automation reopens, it resumes pending work and checks existing sensor logs for unanswered turns. The model can use the saved reading even after the sensor stack has released its copy. A manually connected Chat can receive the same reading independently.

## Wake and stop an instance

The sidebar shows **Awake** or **Stopped**. Select an instance and choose **Start agent** to enable its subscriptions. New instances start stopped. Instances created before the switch existed retain their previous awake behavior. The workspace remembers the state across tabs and reloads.

An idle, awake agent can collect each retained reading once, including eligible readings from before it started. If the agent is already processing a manual reply, a sensor turn, or a learning request, it skips the incoming event. An outstanding sensor reply also blocks new readings during retry. Skipped events stay out of that instance’s logs after it becomes idle. Other idle instances can still accept the event. A receipt records its stable instance ID and log timestamp in the same workspace transaction that saves the log. Renaming or restarting the instance preserves its receipt. A second agent can collect the same reading independently.

**Stop agent** interrupts the active reply and pauses automatic processing of waiting logs. A later start resumes waiting logs and collects missed readings that are still available. Open an interrupted log and choose **Continue reply** to finish it explicitly. Manual chat, saved logs and memory files remain available while stopped.

## Group readings and learn from older sessions

In the **Agents** sidebar, choose the instance and open **Log settings** beneath **Conversation log**. The line below the button shows the current reading and pause limits. **Pause (seconds)** defaults to 900, **Readings per log** to 8, and **Learned logs to keep** to 5. Choose **Save limits** to apply those settings to this instance. Readings from its assigned sources share a log until the count is reached, activity pauses, or the capture times are separated by the configured interval. Each event still has its own prompt, result, reply and delivery receipt. When a conversation is long, inference uses the most recent complete turns that fit the input budget.

Keep Automation open and the agent awake for learning. After a session closes and its queued readings have been processed, the configured chat model summarizes its textual observations and replies in bounded requests. The note lives in `Knowledge/Experiences/<log-timestamp>.md` and lists the source log, sensor tags, capture times and reading IDs. Visual events contribute their measurements and any descriptions in the conversation. Experience notes contain text. Compacting a raw log also releases its embedded snapshots. Check important conclusions against the source while the original is available.

The instance keeps the configured number of recent successfully learned sensor-only logs alongside its active and waiting logs. Before removing an older raw log, Builder verifies both its contents and its saved note. Manual chats, sessions with manual turns, incomplete exchanges and sources or notes changed since learning keep their originals. Saved notes stay searchable after the sensor’s retention period and the raw log have ended. Older one-reading sensor logs are picked up when an existing instance wakes.

For fewer logs from a frequently triggered camera, try **Readings per log** of **32** and a **Pause** of **3600** seconds, then choose **Save limits**. With both limits in effect, the 33rd reading starts a new log, or a gap of one hour starts one sooner.

For a quick test, set the pause to **10** seconds, submit two Terminal observations about the same plant, and let the instance finish its replies. After the pause, ask in a new chat, “Search your knowledge for the plant. What did you observe, and when?” The agent’s **search_agent_knowledge** tool returns up to three ranked passages and instance-relative paths. It can read the full note with **read_agent_file**. A tool-free model receives matching passages from an automatic keyword lookup.

If the learning request fails, its source stays in place. Check the message under **Log settings**, verify the selected model, then choose **Retry learning**. An awake instance also retries automatically. Reopening Automation picks up work left while the browser was closed.

## Inspect memory and saved conversations

Open [File Explorer](04-build_explorer.md) and find the instance under `/Agents/`. Its `definition.json` contains the copied instructions, mission, knowledge, starting tools, and sensor tags. Edits to the original profile apply to newly created instances. The model can revise its own purpose, instructions, mission, or knowledge for subsequent turns.

Each file under `Log/` is named `YYYY-MM-DD-HH-mm-ss.json` and contains the ordered Chat Completions messages. If a timestamp is already in use, the next log takes the next free second. The sensor result retains the capture time. For example, ask a tool-capable agent to write a decision to `History/decisions.txt`, store a durable reference in `Knowledge/guide.txt`, then list or read those files from a new chat. The memory tools work within the selected instance. The agent can use its files across logs.
