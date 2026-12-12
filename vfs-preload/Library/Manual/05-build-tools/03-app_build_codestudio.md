# Code Studio and the source editor

[Code Studio](https://susi.ai/app_build_codestudio.html) is a tabbed editor for workspace files. Use the Explorer sidebar to open source code, Markdown, settings, or images. You can also launch it directly from an app card. To work within the Library shelves, open [Library Editor](../06-library/02-library_editor.md). Each editor remembers its own tabs and drafts.

Open **Thinking…** during a chat reply to watch reasoning text from a model that shares it. The disclosure can stay closed while you work.

## Edit, save, and preview

The Explorer sorts files and folders together by name at each level.

1. Expand an app folder in the tree and click or double-click a file such as `/Apps/Example/index.html` to open it.
2. Make a change, then use the save button or Ctrl+S or Command+S. Keep additional files open in tabs as needed.
3. Refresh the app’s [View](../10-reference/02-view.md) tab after saving. To add or organize files, open the tree’s context menu for actions such as **New file**, **New folder**, **Rename**, **Download**, and **Delete**.

The editor shows syntax highlighting for supported text and code formats. Supported image files open in an image preview. For a spreadsheet, use **Open in Table editor** on its tree row. When a file changes outside Code Studio, review the saved version and any recovered editor draft before saving over it.

## Keyboard shortcuts

Open the **Keyboard shortcuts** info button (ⓘ) at the right end of the editor toolbar. **File chat** appears first, with Ctrl+I or Command+I for a saved text file. The reference also lists file and Explorer shortcuts, the bundled text editor’s Windows/Linux and Mac bindings, and the separate shortcuts used inside Find and Replace. Press Esc to dismiss it.

- Use Ctrl+F on Windows or Linux, or Command+F on Mac, to find text. In the Find box, Enter and Shift+Enter move between matches.
- Focus a file tab and use Left or Right to switch tabs, Home or End to jump to the first or last tab, and Delete to close the focused tab.
- Focus an item in Explorer and use Shift+F10 or the Menu key to open its actions. Use Up and Down to move, Enter to choose an action, or Esc to close the menu.

## Ask File chat to explain or change one file

Open a saved file and click **Chat**, or press Ctrl+I or Command+I. Select a passage first to focus the request. For example, select a JavaScript function and ask “Explain how this function handles empty input,” or highlight a paragraph and ask “Shorten this without changing its meaning.”

File chat uses the **builder** profile’s permitted file tools for the open file and can save an edit directly. Review the result. **Undo AI edit** restores the file to its state before the last AI edit when the saved file still matches the expected version. Use [Coding Agent](01-app_build_codingagent.md) when a request spans several project files.

Use [Robot Profiles](../05-robot-build-tools/02-robot_profiles.md) to edit the **coding** definition’s system prompt and selected-text instructions. In the same library, select **builder** to change its file tools. The microphone uses Whisper Tiny by default and shows progress on the first download. Change the shared transcription method in [Voice Models](../07-configuration/02-configuration_voice_models.md). Choose the microphone, dictate, then choose **Stop recording** to insert the recognized text at the cursor.
