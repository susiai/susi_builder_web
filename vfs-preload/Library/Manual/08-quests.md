# Quests and the guided tutorial journal

[Quests](https://susi.ai/quests.html) teaches Builder through small tasks in the actual app. Open a quest’s **Briefing** to read the objective, then choose **Start quest**. The field guide follows you to the relevant page. It can show a control, supply an example prompt, or ask you to confirm a step.

## Main quests and the demo route

| Quest | What you practice |
| --- | --- |
| **Hello, Maker Night** | Create a landing page, try **Phone view**, and open the saved app in View. |
| **Ship It** | Export an app ZIP, extract it, and open the finished app independently. |
| **Ask the Manual** | Search the [Builder Manual](06-library/04-library_manual.md) from Chat, read the [View and saved app preview](10-reference/02-view.md) chapter, and open a saved app in View. |
| **Say It, Build It** | Select the browser model, ask the Builder profile in Coding Agent to change the selected app’s headline, and verify it in View. |
| **Remember Why** | Record why visitors need written directions, generate an [Interaction Notebook](06-library/05-library_notebook.md) entry, add the north entrance in Library Editor, and retrieve that entry in Coding Agent. |
| **Give the Agent the Controls** | Share the practice checklist, send a request from the connected Coding Agent tab, and approve the click in the original Browser Connector tab. |
| **Power Up with Ollama** | Connect a local inference engine, choose a model, and run a test. |

For **Ask the Manual**, ask where to see changes Coding Agent makes to an app. Expand the Manual search result, open the View chapter, then go to Apps and choose **View** on an app card. The quest finishes when the saved preview loads. Reload that tab after a later edit. For **Remember Why**, use **Create Notebook Entry** in the same Chat conversation where you discussed the decision. Wait for the generated filename, save your entrance edit, then start a separate conversation in Coding Agent. Open the Notebook search result to compare the answer with the file you edited.

If a lookup is missing, check the relevant profile in [Tools](07-configuration/03-configuration_tools.md) and the file’s checkbox in [Library Editor](06-library/02-library_editor.md). A tool-capable model must return the matching source for the search step to count.

## Side quests

On the first step of **One-Room Arcade**, **Move One Card**, and **Data Detective**, the guide lists saved apps that have the sample content for the task. Select one and choose **Open saved app** to go straight to View. You can also use the Create App form to start fresh. When you reuse a Kanban app, add a new practice card to that board.

- **A File in Two Worlds** starts in [Linux Terminal](05-build-tools/02-build_unkernel-linux-bash.md). Run the guide’s command at the Bash prompt, then choose **Check shared file**. Bash sees the file under `~/susi`. [Code Studio](05-build-tools/03-build_codestudio.md) opens the same file at the workspace root. Replace the first line with `Hello from Studio`, save, and return to Bash to print it with `cat`. Each replay gets its own filename.
- **One-Room Arcade** asks you to collect a crystal in a saved or newly created 2D game.
- **The Undo Button** makes a small edit in Code Studio File chat. If a reply dialog opens, choose **Continue to editor**, then **Undo AI edit**.
- **Teach the Crew** enables the accessibility skill in Library Editor and uses the Planner profile in Coding Agent to review a project.
- **Move One Card** uses the Kanban board in [Create App](04-template.md). In the saved app’s View, add a Backlog card named **Test the RSVP link** and give it two checklist items. Save, reopen the card, check the items, and choose **Done** under **Move to column**. Dragging the saved card to Done also works. Choose **Reopen board** in the guide to verify the card and checklist were saved.
- **Data Detective** uses a dashboard’s chart and filterable table to answer a data question.
- **Save Point** downloads and inspects a workspace backup. You can finish without replacing your workspace.

Start with **Hello, Maker Night** if you are new. A first model download can take time, so test the model in [Models](07-configuration/01-configuration_models.md) before demonstrating the AI quests live. If a browser action step stalls, keep the practice tab and [Browser Connector](07-configuration/05-configuration_browser.md) open and look for the approval request.

You can **Pause quest**, **Resume quest**, **Restart from step one**, or **Replay quest**. Starting another quest pauses the current one. The journal and completion tally are stored in the browser. Enable JavaScript if you want to track steps and progress.
