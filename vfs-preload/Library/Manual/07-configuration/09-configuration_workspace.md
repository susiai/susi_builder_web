# Workspace storage, backups, restore, and reset

[Configuration → Workspace](https://susi.ai/configuration_workspace.html) manages the browser storage behind Builder. Use it to download a backup, move to a new browser profile or device, inspect a backup, or restore bundled defaults. An origin is the address the browser uses to scope storage. Hosted, localhost, and file copies may have separate workspaces.

## Download a backup and move it

1. In the original browser, choose **Download workspace backup**. The unencrypted ZIP contains workspace files, apps, settings, conversations, run activity, and saved editor drafts. The unpacked backup limit is 128 MiB.
2. In the destination browser, open Builder and go to **Configuration → Workspace**. Choose the file under **Restore a workspace backup** and select **Inspect backup**. If an older encrypted `.wsbackup` file prompts for its original passphrase, enter it and press **Enter** or select **Inspect backup** again.
3. Review the summary, stop active agent runs, and choose **Restore backup… → Replace workspace** when you are ready. Restore replaces the destination workspace and refreshes other Builder pages. Use **Download previous restore safety backup** to retrieve the workspace retained before a restore, when available.

Opening an existing workspace preserves its stored paths and configuration. If Builder reports an unsupported database version, use the Builder version that created the workspace to access the original data. Backup inspection rejects archives containing unsupported project checkpoints before replacing any files.

Backups include model configuration. Downloaded model assets can be fetched again. Tab-scoped API keys are excluded. The native Debian disk and packages are separate from the workspace backup. Store the ZIP as you would its contents, since it can include private files and conversations. **Request persistent storage** asks the browser to reduce automatic eviction risk. The browser still controls the result and the user can clear site data.

## Which reset should I use?

| Action | Effect |
| --- | --- |
| **Reset Default Files** | Restores files from the packaged workspace defaults at their usual paths, including `/config.json`, bundled Skills, and `/Library/Manual/`. Edits at those paths are replaced. Other files, conversations, console history, and session credentials are kept. |
| **Clear Everything (File System, Linux System, Downloaded Models)** | Permanently clears this workspace, its apps, settings, conversations, model downloads, Linux disk, cached Linux releases, and restore safety copy. Opening a page that initializes the workspace, such as Explorer, installs a fresh set of defaults. |
| **Reset Linux system disk** in Linux Terminal | Resets the native Linux disk. Use it when you specifically want to drop native Debian files and installed packages. |

If you want only one app, use an app ZIP from [Apps](../03-apps.md). If you need only one conversation, use its Export controls in [Chat](../02-chat.md). Routine [Builder Manual updates](../06-library/04-library_manual.md) arrive when you reopen the workspace. Use **Reset Default Files** when you explicitly want to restore the packaged copies, including chapters you edited or deleted.
