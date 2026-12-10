# Home and getting started

The [SUSI Builder home page](https://susi.ai/) is the starting point for the browser workstation. Open Chat for questions, Create App for a working starter, or Coding Agent for help changing an app. Pinned apps appear on Home after you star them in Apps. Star a tile in [Robots](03-robot.md) to add its name and wireframe under **Pinned robots**. Select the tile on Home to open its dashboard.

## Build and preview a first app

Choose **Build my first app** on Home to start the **Hello, Maker Night** quest. Choose the **Landing page** template, enter a name, pick a design, and try **Phone view**. Then choose **Create App** and **View app** to open your saved landing page. You can finish this tutorial before downloading a model. If you pause, the same Home link resumes your current step.

To build at your own pace, start with any template.

1. Choose **Start from a template** on Home, give the app a name, and choose a purpose such as **Landing page** or **2D game**. Try the live preview, then select **Create App**.
2. Open **Apps** and find the new card. Choose **View** to open the saved app in a new tab or **Code Studio** to inspect its files.
3. Choose **Coding Agent** on the app card, select the **builder** profile, and ask for one concrete change. Try “Add a checklist with three items and a reset button.” Use **View** to try the changes.
4. To keep a copy outside Builder, choose **Download as ZIP** on the app card. See [Apps](03-apps.md) for what the ZIP contains and how to publish it.

You can also start from a blank app with **Apps → New App**. For a guided tour through these steps, open [Quests](08-quests.md).

## Start chatting and choose a model

Open [Chat](02-chat.md) and send a short message. The built-in browser model downloads its files the first time and can run offline afterward. In **Configuration → Chat Models**, you can test the browser model or connect an OpenAI-compatible inference service, including Ollama running on your own computer. See [Chat Models](07-configuration/01-configuration_chat_models.md) for hardware, downloads, and inference setup. Use [Voice Models](07-configuration/02-configuration_voice_models.md) for dictation and spoken replies.

## Where the app and its files live

SUSI Builder uses a virtual file system (VFS) in browser storage. Apps, chats, settings, and other workspace files are shared by Builder pages opened in the same browser profile at the same address. Start in [File Explorer](05-build-tools/04-app_build_explorer.md) to browse them. A hosted copy, a local development server, and a copy opened from disk can have different workspaces. Use [Workspace](07-configuration/09-configuration_workspace.md) to make a backup before moving between them.

Open `docs/index.html` in a browser to run a checkout from disk. The first model or Debian Linux download still needs a connection, and features such as remote browser tools or API services have their own network requirements. See the [FAQ](09-FAQ.md) for common offline, privacy, and storage questions.
