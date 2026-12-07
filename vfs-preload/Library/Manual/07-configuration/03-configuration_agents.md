# Agent Definitions

Open [Configuration → Agent Definitions](https://susi.ai/configuration_agents.html) to select a definition from the library. An agent is a model running on an inference engine with a particular definition. Choose the model and engine in [Chat Models](01-configuration_chat_models.md).

| System definition | Use case |
| --- | --- |
| `chat` | Chat replies, project conversations, and workspace tools that ask a model a question. |
| `expert` | Give an independent assessment of a task or conversation when a worker model marked **Expert** handles a Chat reply or an `ask_experts` consultation. |
| `chat-title` | Name a new Chat conversation after the first reply and name a saved notebook entry. |
| `chat-summary` | Turn a conversation into a Markdown essay for the [Interaction Notebook](../06-library/05-library_notebook.md). |
| `coding` | Edit the open file in [Code Studio](../05-build-tools/03-build_codestudio.md). |

## Edit and try a definition

Select a row in **Definition library**, then edit its **Use case** and **System prompt** in the **Agent Definition** panel. Choose **Save definition** to save those fields. To make a decision log, select **chat-summary** and enter “Describe the decision, the alternatives considered, and the evidence for the choice.” Choose **Create Notebook Entry** in a conversation to try it.

In **coding**, keep `<file>` in the system prompt for the active file’s path. **Selected text instructions** must contain `<marked>`. When you select text in Code Studio, File chat adds the selection’s range and quotes its contents in the user message. A whole-file request omits that passage.

## Storage and recovery

Workspace defaults come from `agentDefinitions` in `/config.json`. Each definition has its own JSON file in `/Agents/`, for example `/Agents/chat.json`. Existing customized prompts are imported when their files are first created. You can inspect the files in [Code Studio](../05-build-tools/03-build_codestudio.md).

**System definitions** are editable and protected from deletion in the library. Builder marks them with `"system": true` in the configuration. Files you create or copy under a new name appear under **User definitions** unless the configuration marks that name as a system definition.

To create a custom definition, enter a **Definition name** such as `research-expert` and choose **Add definition**. Use letters, numbers, underscores, or hyphens. The new row is selected immediately. Describe the use case, enter the system prompt, and choose **Save definition**. You can also copy a definition JSON file into `/Agents/` under a new name and reload the page to list it. Builder’s built-in actions use the names in the table above. Worker models marked **Expert** use `expert`.

**Restore defaults** fills the selected form with its configured defaults. Choose **Save definition** to apply them. If another tab changed the same field, copy your draft, reload the page, and reapply your edit. If a definition file contains invalid JSON, correct it in Code Studio.

To delete a user definition, choose the trash button beside its name and confirm. This removes its file and any configured default for that name. Deleting the selected definition returns the editor to the first system definition.
