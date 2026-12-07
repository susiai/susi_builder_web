# Browser practice app and the launch checklist

The [launch checklist](https://susi.ai/browser-lab.html) is the small practice app for [Browser Connector](../07-configuration/06-configuration_browser.md). It starts with an open item called **Check mobile navigation** and lets you add checklist items with a normal or high priority. Reloading the practice page resets its temporary checklist.

## Practice read-only sharing

Open **Configuration → Browser Connector → Open practice tab**. In the checklist tab, choose **Read only** under **Share access**, then **Share with SUSI Builder**. Open the Coding Agent link from the Connector and ask “Which items are still open?” This tests whether the agent can read published text from the app. It can read the checklist without changing it.

## Practice an approved action

Share the checklist with **Read and request actions**. In the linked Coding Agent choose **Builder** and ask “Mark the mobile navigation check complete.” In Browser Connector, review and approve the requested action once. Return to the checklist and check the open-item count. You can do this as part of the **Give the Agent the Controls** quest.

If no action appears, check the sharing mode, selected profile, browser tool availability, and model tool-calling support. Keep the Connector and practice tab open. If the practice app has been reloaded, share it again and have the agent read a fresh snapshot.
