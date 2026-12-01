# Apps and project management

[Apps](https://susi.ai/apps.html) lists the web apps in your browser workspace. A project is the folder that holds one app’s files. New apps are stored under `/Apps/<name>/` and start with an `index.html` entry page. [Create App](04-template.md) generates a populated project from a starter.

## Create, pin, or open a project

Choose **New App**, enter a name, and choose **Create app**. When the card appears, use these actions.

- **View** runs the saved app in a new tab. Refresh the preview after saving changes elsewhere.
- **Coding Agent** opens the selected project for AI-assisted reading, editing, and testing. **Code Studio** opens the files for manual editing.
- Select the star to **Pin to Home**. Select it again to remove the shortcut while keeping the app.
- Use the trash icon to delete the app and its folder after confirmation. Download a copy before deleting a project you may need again.

If the app does not appear, use [File Explorer](05-build-tools/04-build_explorer.md) to check that the project folder contains `index.html`. App metadata such as pin state and artwork may be stored in `app.json`. Builder includes Chat Terminal as a bundled example app.

## Export, share, and publish an app

1. Choose **Download as ZIP** on the app card.
2. Unzip it and open `index.html` locally for a quick check. A local static server can help if the app uses browser APIs that require an HTTP origin.
3. To give someone a public link, publish the unzipped files to a static web host and keep their directory structure.

The ZIP contains the selected project’s files. Use **Configuration → Workspace** for a backup containing multiple projects, workspace settings, and Builder conversations. To bring a ZIP back, choose **Upload ZIP** in [File Explorer](05-build-tools/04-build_explorer.md). An archive with a top-level `index.html` is imported as an app under `/Apps/`.
