# System Prompts and assistant instructions

[Configuration → System Prompts](https://susi.ai/configuration_systemprompts.html) sets instructions for Chat replies, timeline titles, conversation summaries, and Code Studio’s File chat. These instructions can guide tone, formatting, and what to focus on.

## Change Chat prompts

In the **Chat** section, edit **Chat system prompt** and choose **Save prompts**. For example, add “Identify any assumptions in one short paragraph, then give reproducible steps.” Try a new request to see how the current model uses it.

**Chat title system prompt** tells the model how to name a timeline conversation after its first reply. Interaction Notebook uses the same instruction to name the Markdown file after an essay is complete. To test it, start a new chat or create a notebook entry. To change the title of an existing chat, use the pencil in the [Chat timeline](../02-chat.md).

**Summary** stores a prompt to append after the full conversation. The default asks for a standalone Markdown essay that preserves important examples, evidence, decisions, and open questions. Edit it to emphasize the details you want the essay to retain, then choose **Save prompts**. Choose **Create Notebook Entry** in Chat or Coding Agent to use this prompt and watch the essay stream into [Interaction Notebook](../06-library/05-library_notebook.md).

## Configure Code Studio File chat

The **File chat system prompt** can use `<file>` to insert the full path of the open file. Under **Selected text instructions**, keep `<marked>` where you want the selected text inserted as a fenced quote. The selected-text instructions are appended when you highlight a passage before opening File chat. Save this section independently of the Chat section.

To recover the original behavior, choose **Restore defaults** for the relevant form and use **Save prompts** to apply the displayed values. These settings apply across model choices. To change which files or tools an agent can access, use the profile and [Tools](04-configuration_tools.md). For a reusable procedure that should be looked up for matching tasks, write a [Skill](../06-library/06-library_skillcreator.md).
