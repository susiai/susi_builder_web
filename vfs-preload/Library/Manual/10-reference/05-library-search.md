# Search the Library in a conversation

Chat and Coding Agent can look up documents in your workspace as they answer. Choose a shelf by telling the model what kind of source you want. Expand the tool result to read a matching passage. Select its title to open the saved document in Library Editor.

## Skills · Follow a procedure

In [Library Editor](../06-library/02-library_editor.md), check `Skills/accessibility-review.md`. Attach an HTML page in Chat and ask “Find my accessibility review skill and use it to make a keyboard test plan for this page.” The `search_skills` result includes the saved checklist. Look for its instructions on tab order, visible focus, and returning focus after a dialog closes. You can then run those checks against the page.

## Builder Manual · Find a control

Ask “Search the Builder Manual for workspace backup. Which button saves a copy I can move to another browser?” The `search_manual` result can point to [Workspace storage, backups, restore, and reset](../07-configuration/09-configuration_workspace.md). Its backup steps name **Download workspace backup** and explain what the ZIP contains.

## Interaction Notebook · Recall a decision

Suppose your team chose IndexedDB so a draft survives a browser restart. Discuss the choice in Chat, select **Create Notebook Entry**, and check that the saved entry includes the reason. Start a fresh conversation and ask “Search my Notebook for IndexedDB. Why did we choose it for drafts?” The `search_notebook` result gives the model the saved passage, including the reason you recorded. If the decision changes, edit the entry and ask again.

## Document Archive · Look up a specification

Create a topic named `Hardware` in [Document Archive](../06-library/03-library_archive.md). Upload a text file named `Beacon.txt` containing “Beacon battery capacity is 2400 mAh.” Leave **Activate content for archive tool** checked. Ask “Search the Hardware topic in my Archive. What battery capacity is specified for the Beacon?” The model can call `search_archive` with query `Beacon battery capacity` and topic `Hardware`. Open the matching passage to verify the value and unit against the file.

## If the expected document is missing

Check that the tool is enabled for your current profile in [Robot Build Tools → Robot Profiles](../05-robot-build-tools/02-robot_profiles.md) and that the file is checked in Library Editor. Each lookup returns up to three matches. Try a distinctive phrase from the document or narrow an Archive search to its topic folder. Changing a checkbox affects the next lookup. Earlier tool results remain in their conversations.
