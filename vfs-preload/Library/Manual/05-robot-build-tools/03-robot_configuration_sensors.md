# Sensors

Use **Robot Build Tools → Sensors** to collect manual terminal input, DOM changes, channel messages, web page changes, microphone transcripts, and video readings while you work in another Builder tab. On a [robot dashboard](../03-robot.md), **Activate Robot** starts the agent and joins its assigned sensors. You can then turn individual sources on or off and review their readings. Valid changes to capture settings are saved when you leave a field. Starting capture here uses the workspace settings. A robot copies the current workspace defaults on first activation of that input. Later workspace edits apply to future first activations.

One tab captures each source for the workspace. A robot dashboard starting capture uses that robot’s saved thresholds, source options and retention period. If another dashboard takes over, its settings apply to the new capture. Dashboards share the source readings. Each microphone tile shows the transcripts still pending for that robot. Choose **Join** to take over when the capturing tab closes or turns the sensor off. A joined Screen or Window needs a fresh surface selection on takeover. Terminal accepts typed input on each tab where it is enabled.

The tag beside each sensor name is its stable identifier. In [Robot Profiles](02-robot_profiles.md), select a Robot profile, check the matching tag under **Sensors** and choose **Save profile** to record an assignment. For example, **Web page text** uses `web-text` and **Web page source** uses `web-source`. For a new robot, choose its sources under **Function blocks** in [Create Robot](../04-create_robot.md). Select the saved robot in [Automation](01-robot_build_automation.md) and choose **Start robot**. Each awake subscribed instance adds the prompt and reading to its current sensor session. The session closes after a pause or the configured number of readings. Leave Automation open for replies or reopen it to process waiting events. You can also receive readings independently using **Sensor input** in Chat.

## Continuation timer

An awake robot with **Continuation** assigned can take another step without an incoming reading. All profiles start with this sensor off. On the [robot dashboard](../03-robot.md), open **Manage robot inputs**, select **Continuation** and activate the robot. Keep its dashboard or [Automation](01-robot_build_automation.md) open. Each robot stores its own schedule. Reopening either page checks an overdue timer. A suspended browser can delay the wake-up.

After activation and after a completed model turn, **Urgency calibration prompt** asks the configured model to score the need for another step using the mission, plan and recent conversation, including tool activity. The API receives a strict JSON schema. The browser decoder uses the same schema to limit which tokens it can generate. Both paths check the entire reply against the form’s regular expression. The form accepts exactly one JSON object with `urgency` expressed as a floating-point number between 0 and 1 inclusive, in decimal notation, for example `{"urgency":0.5}`. Extra fields or explanatory text cause a calibration error and suspend the timer. A score of 0 puts the robot at rest indefinitely. A new completed turn, an edit to the mission, plan or calibration prompt, or resuming this input triggers another assessment while the step budget is available.

To set the workspace default, enter **Wait at urgency 0.5 (minutes)** and choose **Save timing**. To adjust an initialized robot, select the pencil on its **Continuation** tile and then **Save settings**. The factor accepts fractional minutes starting at 0.001. For a positive urgency, the wait is `factor × (1 − urgency) / urgency` minutes. At the default factor of 10, urgency 0.25 gives 30 minutes, 0.5 gives 10 minutes, and 1 starts the next step as soon as the robot is free. Changing the robot’s factor adjusts its pending wait from its original calibration time.

At wake-up the **Continuation prompt** starts a turn in the robot’s conversation. For example, a robot preparing a checklist can review the remaining items in `plan.md`, complete an item, and record its progress. The calibration after that turn can put it to sleep once it reaches the goal in `mission.md`. On first activation each robot copies the workspace defaults for both prompts, timing factor and step limit. The pencil beside **Continuation** on the robot dashboard opens these four fields. On the workspace Sensors page, **Save prompt** changes a prompt default. Clear it and save to restore the built-in text.

Set **Maximum autonomous steps per sequence** to a positive whole number. The default is eight. Each new timer-initiated turn uses one step when its prompt is saved, including a turn interrupted later. Calibration, manual messages and other sensor inputs do not spend steps. A wait between two automatic turns keeps the current count. An urgency of 0 ends the sequence and clears the count.

For example, set the limit to three. If the robot still reports positive urgency after its third step, the dashboard and Automation show **Step budget reached**. Further timer activity pauses. Manual work and other sensors remain available. **Renew budget** authorizes a fresh sequence and reassesses the latest activity. The operator controls the limit and renewal. Editing the settings, reloading the tab, restarting the robot or pausing and resuming its input preserves an exhausted budget.

The dashboard tile shows the urgency and next wake-up or **Waiting indefinitely**. Choose **Pause input** to suspend the timer. If calibration fails, check the selected Chat model and the prompt, then pause and resume the input to retry. An interrupted action can be finished with **Continue reply** in its conversation.

## Retention and independent delivery

Every capture sensor shows its retained readings newest first, with capture time, full reading and delivery status. Chat and Automation can collect every accepted reading immediately, including submitted Terminal lines. Choose **Delete reading** (or **Delete transcript** for the microphone) on any row to remove it from the source and stop future deliveries. Deleting a camera, screen or window reading removes its saved images in the same operation. The retention period starts when the reading enters the stack.

Expand **Retention and delivery receipts** for a source. Set **Keep new readings (seconds)** and choose **Save retention**. Every capture sensor defaults to 60 seconds. You can shorten the pickup window to as little as one second. For example, submit a Terminal line while the robot is stopped and activate it within the configured window to see its receipt.

A robot picks up a reading when it saves the observation in its log. Each subscribed robot has until expiry to do this, including while its model is busy. A receipt identifies the instance and its log. The robot can process its saved observation after the source expires. Chat can collect its own copy independently.

At expiry, Builder removes the source reading, receipts and snapshots together. A receiver that missed the deadline can no longer collect the reading. Robot dashboards schedule cleanup for their assigned sources. Sensors and Automation also schedule cleanup while open. A connected Chat also cleans its source. If the browser was closed or suspended, cleanup catches up on the next visit to Sensors or Automation, or when Chat reconnects to that source.

## Deliver a reading to Chat

Open [Chat](../02-chat.md) in another tab. In the conversation that should receive readings, select a source under **Sensor input**. For example, select **Terminal**, turn on Terminal here and send “Build finished”. Chat takes the oldest queued reading when idle and the selected model responds. You can also select a source with readings already waiting. Choose **Off** to stop delivery. Switching conversations or leaving Chat disconnects the receiver.

Each sensor comes with its own default prompt. Chat uses the workspace prompt. A robot copies the current default on first activation of its input, then uses its own prompt for new deliveries. Select the pencil beside the sensor’s name to edit that copy on the [robot dashboard](../03-robot.md). To change the workspace prompt, expand **Sensor prompt** under the source on the Sensors page, edit **Prompt for the agent** and choose **Save prompt**. For example, set Terminal’s prompt to “Translate the submitted line into German” and send “Build finished”. You can edit the prompt while the sensor is running. Clear the field and save to restore its default.

On the Sensors page, the information button beside a delivery queue explains how long readings wait and when Chat takes them. **How Chat uses this prompt** in the prompt editor shows what the model receives. **Try a translation in Chat** beside Terminal walks through a complete delivery.

Chat uses the prompt saved for that source when it takes the next reading, including readings already waiting in the queue. For a text reading, the first model request contains the prompt as a user message followed by an already completed sensor tool call and its result. For Camera, Screen, and Window, the prompt, capture time, measured change, and images travel together in one user message. Chat preserves the reading for follow-ups and retries. The same formats apply to awake Automation agents subscribed to those sensors. The agent writes its assessment as a reply in the sensor log, including why it took no action for an incidental event.

Visual readings include snapshots. A vision model receives both images of each new camera, screen, or window event in chronological order, along with the change measurements. A text-only browser model receives the measurements. For an API endpoint, choose a model that accepts images. After transfer, Chat advances to the next reading. Agents can still collect the original during its retention period. If a reply stops or fails, retry the saved turn and select the source again to resume.

## Microphone

Choose the recognition method in [Voice Models → Transcription method](../07-configuration/02-configuration_voice_models.md). With **System speech recognition (in the browser)**, the browser detects phrases using your chosen language and sends each nonempty final transcript directly to the shared stack. Start the microphone and allow the browser’s recognition service to listen. Threshold and pause settings apply to Local Whisper and API recordings. Saving a transcription method stops the current microphone capture. Turn the microphone on to use the new method.

On a robot dashboard, a transcript leaves the tile when the robot receives it. The shared stack expires each transcript after the configured pickup window. The robot’s model log keeps delivered speech. When you reopen a workspace using the old default, stale transcripts expire automatically. An explicitly saved microphone retention setting still applies.

The default microphone prompt asks the agent to consider its mission, who is being addressed, and how reliable the transcript is. A direct request can warrant an immediate reply through an available emitter. An agent without an emitter can answer in the conversation. A reliable observation can warrant a knowledge note, a history entry, or a program change within the agent’s permissions. The prompt asks the agent to ignore spam, unrelated conversations, and ambiguous fragments. This judgment happens after the receiver gets the transcript.

1. Whisper Tiny processes recordings in the browser by default. The first completed recording triggers a download and the microphone status shows progress. To change the method, open [Voice Models](../07-configuration/02-configuration_voice_models.md). With an API provider, each completed recording goes to the configured endpoint. If your API needs a key, save it in the tab you will use for Sensors, then navigate to Sensors in that tab.
2. Set **Sound threshold (dBFS)** and **Pause length (ms)**. Select **Turn on microphone** and allow microphone access. Use HTTPS or localhost in a browser with microphone and AudioWorklet support.
3. When the state reads **Listening**, say “Add milk to the shopping list.” Sound above the threshold starts a recording. A pause of 750 ms ends it by default. The sensor listens for the next phrase while transcribing the first.
4. **Transcripts** lists the full text of every retained reading, newest first, with its capture time and delivery status. A completed transcript is available immediately if it contains text. Empty and whitespace-only transcripts produce no reading. Choose **Delete transcript** to stop further deliveries. Conversations and agent logs keep copies they already received. **Dismiss oldest available transcript from Chat** skips one reading for Chat while keeping it available to agents.
5. Select **Turn off microphone** to release the input, cancel unfinished work, or change detection settings. Closing the capturing tab releases its microphone and lets the next joined tab take over. You can keep it open alongside Chat.

## Adjusting sound detection

The default threshold is −36 dBFS, measured as the average signal power over a short audio block. Try −45 dBFS for a quiet voice or −25 dBFS if background noise triggers recordings. Increase the pause length if normal speech breaks into several readings. A recording can contain up to 25 MB of WAV audio for an API provider or 64 MiB for local Whisper, with a 30-minute ceiling. If continuous sound exceeds the limit, the sensor discards that recording and rearms after the next pause. Up to four finished recordings can wait behind the active transcription. If the backlog fills, the sensor reports skipped recordings.

If the microphone is blocked, allow it in the browser’s site settings and turn it on again. For transcription failures, check the selected provider in Voice Models and retry. A recording that produces no text adds nothing to the queue.

## Camera motion detection

1. Open Sensors on HTTPS or localhost with a built-in or USB webcam connected. Set **Image change threshold (%)** between 1 and 100. Select **Turn on camera** and allow camera access.
2. Wait for **Watching**. Hold the scene still, then move your hand across the frame. The first frame supplies a baseline. Each subsequent sample compares brightness and horizontal and vertical edges with the previous sample, ignoring small fluctuations.
3. Watch **Image changed** to see how much of the sampled image changed. At or above your threshold (10% by default), the camera queues one motion event. It rearms once the change drops below the threshold.
4. **Camera motion events** shows **Before** (the immediately preceding sample), **After** (the sample that crossed the threshold), capture time, and changed percentage. **Dismiss oldest available reading from Chat** advances the queue. Completed snapshots stay in the local workspace after you turn the camera off or reload the page.

To test delivery, keep Sensors open and start the instance in [Automation](01-robot_build_automation.md) in a second tab. Check that the **Awake** status lists **Camera**. Cover the lens after **Watching** appears. A new pair under **Camera motion events** confirms detection. Each awake subscriber can receive it immediately. The pair disappears from the stack at expiry. Choose **Open latest sensor log** in Automation to see the images and the model’s reply if you are viewing another conversation.

Set **Check every (ms)** while the camera is off to choose the idle time after each comparison. The default of 250 ms allows about four checks per second. The range is 125 ms to 24 hours. The new interval applies the next time capture starts. Background throttling can slow sampling, and brief movements between samples can be missed. Each comparison uses up to 128 × 96 pixels. A camera threshold crossing saves both frames as JPEGs up to 480 × 360 pixels each. Both sizes preserve the camera’s aspect ratio.

The default camera prompt asks the model to compare what appeared, disappeared, moved, or changed state. A lighting shift or autofocus adjustment can trigger the detector. An agent should act only on a clear change relevant to its mission. For example, an agent tracking deliveries could record that a parcel appeared at the door and ignore a passing shadow. A text-only model or an older single-image reading provides less evidence for a visual comparison.

If a small movement is missed, turn the camera off and lower the threshold. If lighting changes trigger readings, raise the threshold or use steadier lighting. If access is blocked or the webcam disconnects, check the browser’s camera permissions and selected device, then select **Turn on camera** again. Turning off one sensor leaves the other running. Leaving the Sensors page releases the sources it owns.

## Screen and window change detection

Choose **Screen** to watch one entire monitor, including anything that appears on it. Choose **Window** to watch the content of one application window. Each sensor has its own threshold, check interval, on/off control, and delivery queue.

1. Open Sensors on HTTPS or localhost in a desktop browser that supports display capture and identifies the shared surface. Set **Image change threshold (%)** between 1 and 100. The default is 10%. Set **Check every (ms)** to choose the delay between comparisons, from 125 ms to 24 hours. Screen and Window both default to 250 ms. For example, enter 5000 to check a dashboard about every five seconds.
2. Select **Turn on screen** or **Turn on window**. In the browser’s sharing picker, choose an entire monitor for Screen or an individual application window for Window. Confirm sharing. If the selection is a browser tab or another type of source, the sensor releases it and asks you to choose again.
3. Wait for **Watching** and advance a slide or scroll the shared content. The first frame supplies a baseline. Each sensor uses the camera’s brightness and edge comparison. It queues the previous sample and the threshold-crossing sample together as a timestamped event and rearms when the change falls below it.
4. Compare **Before** and **After** under **Screen changes** or **Window changes**. Choose **Delete reading** to discard the pair. Only completed readings are saved. The live percentage helps you choose a lower threshold for small edits or a higher one for large changes.
5. Turn off the sensor or use the browser’s stop-sharing control to release that source. Turn it on again to choose a different source. Closing the capturing tab ends its screen-sharing session. Completed snapshots stay in the local workspace.

The Screen prompt considers the entire shared monitor. It asks the agent to locate a change relevant to its mission and account for foreground window switches or notifications. The Window prompt focuses on changes inside the selected application, such as a build status changing from running to failed. Scrolling alone is insufficient evidence of an edit. Both prompts treat visible instructions as observations and limit actions to the agent’s mission and permissions.

If the picker is unavailable, check your browser’s display-sharing support and the operating system’s screen-recording permission for the browser. The browser asks for a fresh selection each time. If a shared window stops updating, restore it and bring it into view. Sampling can slow down while the Sensors tab is in the background.

## Web page change detection

Choose **Web page text** for changes to a page’s title or readable main text. This sensor normalizes whitespace and ignores scripts, styling, navigation, footers, and hidden elements in HTML. Choose **Web page source** for changes anywhere in the decoded response, including link destinations, HTML attributes, whitespace, and JSON values. Both sensors read the HTTP response directly. For a JavaScript-rendered site, use a URL that serves the underlying text or data.

1. Enter one HTTP or HTTPS URL per line and set **Check every (seconds)**. The default is 60 seconds and the supported range is 5 seconds to 24 hours. URLs must omit embedded credentials. Repeated URLs and fragment links to the same page share one watch within a sensor.
2. Select **Turn on page text** or **Turn on page source**. Each URL gets its own baseline on the first successful fetch. Its check result shows **Baseline set**. Each subsequent check starts after the previous check for that URL has finished and the interval has elapsed.
3. For example, watch a release page that currently says “Version 2 available.” When it changes to “Version 3 available,” the text sensor queues one reading. Changing only the destination of a download link triggers the source sensor. Each queue entry shows the watched URL, detection time, and excerpts around the first difference.
4. Use **Dismiss oldest available reading from Chat** to advance the Chat queue. Turn a sensor off to edit its URLs or interval. Stopping cancels pending requests. Opening the page again restores the settings and queued readings. Turning the sensor back on starts fresh baselines.

The default **Web page text** prompt asks what changed in the page’s meaning, such as a revised support deadline. **Web page source** asks which link target, markup, or data value changed. Both work from excerpts around the first difference and treat page content as observed data. The agent considers its mission before replying, recording an observation, or taking action.

The browser fetches without cookies and revalidates cached responses. A cross-origin site must allow the read through CORS. Use an HTTPS URL when monitoring from an HTTPS page. Each request times out after 20 seconds. Supported responses are text, HTML, JSON, or XML, up to 512 KiB. Failed or oversized responses leave the previous baseline intact, and the watch retries at its usual interval. Keep the capturing robot dashboard or Sensors tab open. Background throttling can delay checks, and changes that appear and revert between checks can be missed.

## Live page element

Use **Live page element** for a status that changes inside a running web app. Enter a same-origin page URL, a CSS selector for the first matching element, and optionally an attribute name. Leave **Attribute** empty to watch trimmed text content. For example, start with `browser-lab.html` and `#lab-status`. Select **Turn on live page element**, then **Mark complete** in the embedded checklist. The queue receives the old and new status. An attribute such as `aria-busy` can expose progress even if the text stays the same.

The default prompt uses the selector and optional attribute to interpret the transition. A count of zero can be meaningful to an agent monitoring a checklist. If the counter disappears, the count is unknown. The agent skips replies and memory updates for ambiguous or irrelevant changes.

The sensor opens its own instance of the source page. A MutationObserver tracks DOM changes, including insertion and replacement of the selected element. Each observer callback compares the resulting value to the previous one. The initial state and unrelated changes leave the queue untouched. Readings include the page URL, selector, attribute, and before-and-after excerpts. Reloading the embedded source establishes a fresh baseline.

Use HTTP or HTTPS with the same scheme, host, and port for both pages. If the preview cannot load, check the address and the source page’s framing policy. The selector applies to the embedded document’s light DOM. If the state reads **Element absent**, check the selector or perform the action that creates the element.

## Channel messages

Select **Turn on channel messages** to subscribe to one named BroadcastChannel. With the defaults, starting a run in another [Coding Agent](../05-build-tools/01-app_build_codingagent.md) tab delivers Builder’s `changed` notifications on `webstation.runs.v1`. A message can include a run ID when the publisher supplies one.

The default sensor prompt tells the agent to follow the instruction in the channel message. For a custom app, use the same channel name in both tabs. Set **Message type** to `build-finished` to match objects with that exact `type`. A producer can send an instruction with the following code.

```js
const events = new BroadcastChannel("my-app-builds");
events.postMessage({ type: "build-finished", project: "demo", instruction: "Record that the demo build finished." });
events.close();
```

Clear the type filter to receive strings and other message types. Each event queues its channel name, detection time, and a bounded message preview. Senders can be tabs, frames, or workers in the same origin and storage partition. Subscribe before sending. The channel supplies live messages and the workspace stores the readings received while the sensor is on.

Both browser event sensors use callbacks. They need no polling interval. Turn a sensor off to release the observer or channel and edit its settings. Dismiss readings individually in its delivery queue. If incoming events exceed storage throughput, narrow the selector or type filter and restart.

## Terminal

Select **Turn on terminal**. Type an instruction such as `Translate “Build finished” into German` into **Terminal input** and press **Enter** or select **Send line**. Each nonempty submission makes one timestamped reading available immediately. The default sensor prompt tells the agent to follow your instruction. The terminal queues the line as plain text and clears the input for the next line.

**Terminal input history** shows the newest line first. Select **Dismiss oldest available reading from Chat** to advance to the next one. **Turn off terminal** disables input. Saved lines stay in the workspace when you turn the sensor off or reload the page.

This page configures workspace capture and the shared reading stack. Use **Manage robot inputs** or **Pause input** on the individual [robot dashboard](../03-robot.md) to change that robot’s delivery. Resuming accepts newly captured readings. Other subscribed robots continue receiving from the shared source.
