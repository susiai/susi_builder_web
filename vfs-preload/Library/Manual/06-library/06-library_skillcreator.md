# Skill Creator and reusable Markdown instructions

[Library → Skill Creator](https://susi.ai/library_skillcreator.html) generates reusable instructions from a web page or screenshot. A skill is a Markdown file with instructions for a specific task, such as a keyboard accessibility review, a report format, or a checklist for preparing an app to share.

## Write a skill by hand

1. Open [Library Editor](02-library_editor.md). In the **Skills** folder’s context menu, choose **New file**.
2. Give it a name that describes the task and ends in `.md`. State when to use it, list steps in order, and describe what a good result looks like.
3. Save the Markdown file. Check its box when you want Chat to use it.

A useful accessibility skill might say to test with Tab, Shift+Tab, Enter, and Escape, then report any keyboard traps and identify the affected control. Put the task’s likely search terms in the title and use the exact names a user would ask about. Keep the scope small enough to test with one request.

## Generate a skill from a page or screenshot

- **Generate from URL** reads the web page at the address you provide and asks the configured model to write a skill. If the browser cannot fetch the page, the local rendered page reader can help in a development setup. You can also capture a tab when a page cannot be read as text.
- **Capture tab** asks you to choose a browser tab and captures its visible content. Review the image, then choose **Generate from screenshot**. This option requires a vision-capable model. Check the resulting skill for details the screenshot left out.
- **Generation prompts** lets you edit and save separate instructions for the skill text and skill name.

Builder saves the generated file automatically in `/Library/Skills/`. If the filename is already in use, Builder adds a number. Choose **Open skill in Library Editor** to review or edit the saved Markdown. Check the file there to enable it for skill search.

For a missing or unresponsive model, run a test in [Chat Models](../07-configuration/01-configuration_chat_models.md). If a web address fails, check whether you can open it in your browser and whether cross-origin access is allowed. With an API model, the extracted page content or selected image used for generation goes to that endpoint. Choose source material you want it to process.

## Restore missing examples

Choose **Add default skills** to install missing bundled procedures. Existing files keep their contents and activation settings. Restored skills start disabled. Open **Skills** in Library Editor to check the ones you want Chat to use.
