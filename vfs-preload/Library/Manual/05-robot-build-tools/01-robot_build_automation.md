# Automation

Open **Robot Build Tools → Automation** to chat with a workspace robot or review a conversation started by a sensor. Each instance has its own instructions, memory files, and conversation history in the browser workspace. You can also choose **Automation** on a [robot card](../03-robot.md) to open that robot directly.

Open **Thinking…** during a chat reply to watch reasoning text from a model that shares it. The disclosure can stay closed while you work.

## Create and chat with a robot

1. Choose **New Robot** to open [Create Robot](../04-create_robot.md). Select a template, name your robot, and customize its instructions, sensors and emitters.
2. Choose **Create Robot** to save the instance and open its Robot page.
3. Return to **Automation** and select its name in the **Robots** sidebar. Use **Rename** to change the robot’s workspace folder name. Its conversation opens on the right, with the message box beneath it. Press **Enter** or choose **Send** to submit a message. **Shift + Enter** inserts a new line. In the sidebar, choose **New chat** for a fresh conversation or select an earlier timestamp under **Conversation log** to read it and add a follow-up. On a narrow screen, the **Robots** button opens the sidebar. **Stop reply** interrupts the current reply. **Continue reply** resumes a log with an unanswered turn.

To delete one conversation, select its timestamp under **Conversation log**, choose the trash button (**Delete log** on narrow screens), and confirm the timestamp and agent name. If a reply is running in that log, wait for it to finish or choose **Stop reply** first. Deleting the log removes its messages, images, and pending sensor replies. The agent keeps its other conversations and its files in `History/` and `Mind/knowledge/`, including experience notes already saved from that log. If you delete the last log, **New chat** starts a fresh conversation.

With [Continuation](03-robot_configuration_sensors.md#continuation-timer) assigned, an awake robot can resume its latest conversation automatically. The instance status shows its urgency, scheduled wake-up and autonomous steps used. If it shows **Step budget reached**, choose **Renew budget** to authorize another sequence for the selected robot. The budget and any pause survive switching between Automation and the dashboard. A score of zero lets it rest until new activity or a goal change. Leave Automation or the robot’s dashboard open to run timed turns.

## Review changes to the Mind

Ask a tool-capable robot to “Save a checklist in ./workspace/checklist.txt and read it back.” File tools, search, Bash and saved Python or JavaScript programs start from the robot’s Mind. File tools also recognize `~/susi/workspace/checklist.txt` and `/home/user/susi/workspace/checklist.txt`. Start with `./` to name a literal subfolder. Each Bash command starts fresh in `~/susi`. Commands in a reply can reuse the same Linux kernel until another session needs the disk.

Use `/home/user/susi/notes.txt` or `~/susi/notes.txt` for `notes.txt` at the Mind root. Without the leading slash, `home/user/susi/notes.txt` refers to a nested file inside the Mind.

Expand **File changes** under a completed reply to see files added, modified or deleted by the project tools. Expand a filename to compare text. **Open in Code Studio** opens the current file. The dashboard shows the latest turn under **Model activity**. The conversation log retains the review, including text from earlier file versions. Review logs before sharing a Soul ZIP. Builder omits the review metadata from subsequent model requests.

Builder records writes committed by this reply’s file tools, Bash commands and scripts. A read-only script leaves no review, even if you edit the Mind while it runs. The review excludes `instructions.md` and failed transactions. If another editor changes a file between two robot writes, Builder omits that file and flags the comparison as incomplete. Open the file in File Explorer to inspect its current contents.

Comparisons cover up to 80 changed files, 64 KiB of text per file and 96 KiB of patches per reply. Binary files may only show a filename. Native Debian files outside `~/susi` are shared and excluded. An interrupted reply can leave saved edits without a review. Check the [Mind folder](../03-robot.md) in File Explorer before retrying.

## Use a sensor to start a log

For a manual example, select **Terminal** under **Function blocks** when creating the robot. Choose **Start robot**. Choose **Robot sensors** to open this robot’s dashboard. Select the pencil beside **Terminal**, enter “Record this observation in knowledge/”, and choose **Save settings**. Open [Sensors](03-robot_configuration_sensors.md) in a second tab, enable Terminal, and submit a line. The line is immediately available. Each awake subscribed instance adds the Terminal prompt, completed tool call, and submitted line to its sensor conversation. Camera, Screen, and Window instead deliver a single user message with the sensor prompt, measured change, and before-and-after images. A vision-capable model can compare both samples to interpret the measured change.

The **Awake** status lists the sensors copied into this instance. For a camera test, leave Sensors open in a second tab, wait for **Watching**, and briefly cover the lens. The camera queues a before-and-after pair when the changed area reaches the threshold. The pair is available immediately. Choose **Open latest sensor log** if you are viewing another conversation. The log shows the delivered prompt, images, and reply.

A [robot dashboard](../03-robot.md) can capture events and run its agent in one tab. Choose **Activate Robot** on its dashboard to start its assigned sensors together. When using Automation for replies, keep it open. An awake robot here can continue receiving readings from a shared source after the robot that opened it terminates. You can also start a source on the Sensors page. Each sensor turn ends with the model’s visible assessment in that log, including a brief reason when no action is warranted. Enable [Emitter](04-robot_configuration_emitter.md) tools to let the agent speak, play sound, post alerts, log actions, or ask questions during a reply. Choose **Emitters** to review activity or answer a question.

Automation and the dashboard share one execution slot per robot. The status identifies the hosting view, type of work, and log timestamp. **Open processing log** opens active or waiting work when you are viewing another log. The selected robot and timestamp appear in the workbench address, so a bookmark reopens that conversation.

The dashboard composer follows the current manual chat. **New chat** or **New conversation** starts a fresh one. Sending a message in an older manual log makes it current again. You can also follow up directly in a selected sensor log in Automation. Choose **Open manual conversation** there to return to the dashboard’s chat. Pending sensor turns, deferred learning, and saved conversation failures remain available when you switch hosts or reopen the page.

If you close the page during an emitter call, reopen the same conversation and choose **Continue reply**. Automation saves the requested call before posting output. A resumed call uses the saved event and its answer, if available. If playback was interrupted, choose **Play** on the audio entry.

If the endpoint fails or produces an empty answer, the log status shows the error and the next attempt. An awake agent retries with increasing delays from five seconds to five minutes. Choose **Continue reply** to retry immediately after correcting [Chat Models](../07-configuration/01-configuration_chat_models.md). Stopping an in-progress reply pauses that turn until you continue it. When Automation reopens, it resumes pending work and checks existing sensor logs for unanswered turns. The model can use the saved reading even after the sensor stack has released its copy. A manually connected Chat can receive the same reading independently.

## Wake and stop an instance

The sidebar shows **Awake** or **Stopped**. Select an instance and choose **Start robot** to enable its subscriptions. New instances start stopped. Instances created before the switch existed retain their previous awake behavior. The workspace remembers the state across tabs and reloads.

An awake agent has up to 60 seconds from stack entry to collect each reading. Once saved in its log, the reading can be processed after that deadline. Sensor capture and delivery continue during manual replies, sensor replies, and learning. The agent processes accepted turns in order. A receipt records its stable instance ID and log timestamp in the same workspace transaction that saves the log. Renaming or restarting the instance preserves its receipt. A second agent can collect the same reading independently.

**Stop robot** interrupts the active reply and pauses automatic processing of waiting logs. A later start resumes waiting logs and collects missed readings that are still available. Open an interrupted log and choose **Continue reply** to finish it explicitly. Manual chat, saved logs and memory files remain available while stopped.

## Group readings and learn from older sessions

In the **Robots** sidebar, choose the instance and open **Log settings** beneath **Conversation log**. The line below the button shows the current reading and pause limits. **Pause (seconds)** defaults to 900, **Readings per log** to 8, and **Learned logs to keep** to 5. Choose **Save limits** to apply those settings to this instance. Readings from its assigned sources share a log until the count is reached, activity pauses, or the capture times are separated by the configured interval. Each event still has its own prompt, result, reply and delivery receipt. When a conversation is long, inference uses the most recent complete turns that fit the input budget.

Keep Automation or the robot’s dashboard open and the agent awake for learning. After a session closes and its queued readings have been processed, the configured chat model summarizes its textual observations and replies in bounded requests. The note lives in `Mind/knowledge/<log-timestamp>.md` and lists the source log, sensor tags, capture times and reading IDs. Visual events contribute their measurements and any descriptions in the conversation. Experience notes contain text. Compacting a raw log also releases its embedded snapshots. Check important conclusions against the source while the original is available.

The instance keeps the configured number of recent successfully learned sensor-only logs alongside its active and waiting logs. Before removing an older raw log, Builder verifies both its contents and its saved note. Manual chats, sessions with manual turns, incomplete exchanges and sources or notes changed since learning keep their originals. Saved notes stay searchable after the sensor’s retention period and the raw log have ended. Older one-reading sensor logs are picked up when an existing instance wakes.

For fewer logs from a frequently triggered camera, try **Readings per log** of **32** and a **Pause** of **3600** seconds, then choose **Save limits**. With both limits in effect, the 33rd reading starts a new log, or a gap of one hour starts one sooner.

For a quick test, set the pause to **10** seconds, submit two Terminal observations about the same plant, and let the instance finish its replies. After the pause, ask in a new chat, “Search your knowledge for the plant. What did you observe, and when?” The robot can use **search_files** in `knowledge/` to find the plant name and **read_file** to open a matching note. A tool-free model receives matching passages from an automatic keyword lookup.

If the learning request fails, its source stays in place. Check the message under **Log settings**, verify the selected model, then choose **Retry learning**. An empty or truncated note gets a second attempt with a larger output allowance. If a note is still incomplete, the awake robot defers that log for five minutes and continues with other logs. Subsequent delays double up to one hour. The next attempt time is shared with the [Robot dashboard](../03-robot.md). Reopening Automation picks up work left while the browser was closed.

## Inspect memory and saved conversations

Open [File Explorer](../05-build-tools/04-app_build_explorer.md) and find the instance under `/Agents/`. Its `agent.json` stores identity, tool grants, sensors, and lifecycle settings. The adjacent `Mind/` folder holds its human-maintained instructions, long-term mission, short-term plan, knowledge notes, and `workspace/` for programs. See the [Robot dashboard](../03-robot.md#working-with-a-robots-mind) for the role of each file.

Each file under `Log/` is named `YYYY-MM-DD-HH-mm-ss.json` and contains the ordered Chat Completions messages. If a timestamp is already in use, the next log takes the next free second. The sensor result retains the capture time. For example, ask a tool-capable agent to write a decision to `knowledge/decisions.txt`, store a durable reference in `knowledge/guide.txt`, then list or read those files from a new chat. File tools resolve paths from the selected robot’s Mind folder. The agent can use its files across logs.

Selecting or renaming a robot updates the name in the page address. Bookmark this address to reopen its workbench.

The workbench displays automatic processing, subscribed inputs, and pending sensor turns separately. Workspace capture activity comes from the tab running each shared source. **No live report** means the workbench has no confirmed activity for that source. **Robot sensors** opens the selected robot’s sensor tiles for permission requests, input pauses, and device diagnostics. Manual chat remains available while automatic processing is stopped.
