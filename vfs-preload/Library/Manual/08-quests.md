# Quests and the guided tutorial journal

[Quests](https://susi.ai/quests.html) teaches Builder through small tasks in the actual app. Open a quest’s **Briefing** to read the objective, then choose **Start quest**. The field guide follows you to the relevant page. It can show a control, supply an example prompt, or ask you to confirm a step.

On [Home](01-index.md), **Build my first app** starts **Hello, Maker Night** or resumes your unfinished run. Choose **All quests** in the footer to browse the full journal.

If you return at step 4, **Create App** restores the landing page starter and your phone layout. Save the landing page, then choose **View app** to finish. If a previous save finished before the guide advanced, choose your app and select **Continue with saved landing page** in the guide.

## Main quests and the demo route

| Quest | What you practice |
| --- | --- |
| **Hello, Maker Night** | Create a landing page, try **Phone view**, and open the saved app in View. |
| **Ship It** | Export an app ZIP, extract it, and open the finished app independently. |
| **Ask the Manual** | Search the [Builder Manual](06-library/04-library_manual.md) from Chat, read the [View and saved app preview](10-reference/02-view.md) chapter, and open a saved app in View. |
| **Say It, Build It** | Select the browser model, ask the builder profile in Coding Agent to change the selected app’s headline, and verify it in View. |
| **Power Up with Ollama** | Connect a local inference engine, choose a model, and run a test. |
| **Remember Why** | Record why visitors need written directions, generate an [Interaction Notebook](06-library/05-library_notebook.md) entry, add the north entrance in Library Editor, and retrieve that entry in Coding Agent. |
| **Give the Agent the Controls** | Share the practice checklist, send a request from the connected Coding Agent tab, and approve the click in the original Browser Connector tab. |
| **Total Control** | Activate an internet relay, install Git, and build and run zlib’s minigzip example from GitHub in Debian. |

For **Ask the Manual**, ask Chat where to see changes Coding Agent makes to an app, or choose **Search Manual on this device** in the quest guide. The local search reads the bundled workspace manual and works from disk without a model download or a running model server. Open **View and saved app preview** from the result or the guide, then go to Apps and choose **View** on an app card. The quest finishes when the saved preview loads. Reload that tab after a later edit.

For **Remember Why**, use **Create Notebook Entry** in the same Chat conversation where you discussed the decision. Wait for the generated filename, save your entrance edit, then start a separate conversation in Coding Agent. Open the Notebook search result to compare the answer with the file you edited.

If a source is missing, check the file’s checkbox in [Library Editor](06-library/02-library_editor.md). If you ask a model to search, also check the relevant profile in [Robot Profiles](05-robot-build-tools/02-robot_profiles.md) and choose a model that supports tool calling.

### Total Control

1. Start one of the host programs in [Unkernel Relay](07-configuration/07-configuration_unkernel.md). Leave it running and choose **Activate & Test** in the same Builder workspace. Wait for the HTTP result.
2. Exit shells using the old settings and open a fresh [Linux Terminal](05-build-tools/02-app_build_unkernel-linux-bash.md). Check that the status shows your relay. Run the guide’s APT command, accept the package installation when prompted, and look for the Git version.
3. Clone [zlib v1.3.1](https://github.com/madler/zlib/tree/v1.3.1) using the guide’s command. Each replay gets its own checkout in your Debian home directory. If you return to an existing checkout, the `git -C` command prints its tag and resumes the quest.
4. The build command changes to that directory, runs `./configure --static` and `make minigzip`, then shows the executable’s size. Run the final pipeline to compress and decompress a message. Bash prints **Hello from zlib!** when it works.

If APT or Git cannot connect, use **Activate & Test** to check the host relay and compare its address with the one above Bash. After a command fails, fix the reported error and repeat that step. The checkout and installed tools stay on your Debian disk between sessions.

## Side quests

On the first step of **One-Room Arcade**, **Move One Card**, and **Data Detective**, the guide lists saved apps that have the sample content for the task. Select one and choose **Open saved app** to go straight to View. You can also use the Create App form to start fresh. When you reuse a Kanban app, add a new practice card to that board.

- **A File in Two Worlds** starts in [Linux Terminal](05-build-tools/02-app_build_unkernel-linux-bash.md). Run the guide’s command at the Bash prompt, then choose **Check shared file**. Bash sees the file under `~/susi`. [Code Studio](05-build-tools/03-app_build_codestudio.md) opens the same file at the workspace root. Replace the first line with `Hello from Studio`, save, and return to Bash to print it with `cat`. Each replay gets its own filename.
- **One-Room Arcade** asks you to collect a crystal in a saved or newly created 2D game.
- **The Undo Button** makes a small edit in Code Studio File chat. If a reply dialog opens, choose **Continue to editor**, then **Undo AI edit**.
- **Move One Card** uses the Kanban board in [Create App](03-template.md). In the saved app’s View, add a Backlog card named **Test the RSVP link** and give it two checklist items. Save, reopen the card, check the items, and choose **Done** under **Move to column**. Dragging the saved card to Done also works. Choose **Reopen board** in the guide to verify the card and checklist were saved.
- **Teach the Crew** enables the accessibility skill in Library Editor and uses the planner profile in Coding Agent to review a project.
- **Data Detective** uses a dashboard’s chart and filterable table to answer a data question.
- **Save Point** downloads and inspects a workspace backup. You can finish without replacing your workspace.

Start with **Hello, Maker Night** if you are new. **Say It, Build It** and **Power Up with Ollama** open [Chat Models](07-configuration/01-configuration_chat_models.md). Test your model there before a live demo to allow time for the first download. If a browser action step stalls, keep the practice tab and [Browser Connector](07-configuration/06-configuration_browser.md) open and look for the approval request.

You can **Pause quest**, **Resume quest**, **Restart from step one**, or **Replay quest**. Starting another quest pauses the current one. The journal and completion tally are stored in the browser. Enable JavaScript if you want to track steps and progress.
