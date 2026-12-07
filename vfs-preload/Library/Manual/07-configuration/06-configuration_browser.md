# Browser Connector, shared tabs, and approvals

[Configuration → Browser Connector](https://susi.ai/configuration_browser.html) lets you share a still image or a participating web app with Coding Agent. A tab image is useful when you want the model to look at what is on screen. An interactive app can publish text and selected controls, then accept specific actions you approve.

## Share a screenshot of a tab

1. Select **Choose a browser tab** under **Share a tab image**.
2. Pick the tab in the browser’s sharing prompt. Review the captured still image.
3. Choose **Share image with Coding Agent**, open the linked Coding Agent, and ask about what is visible. Use a vision-capable model.

This creates a single frame, not a live feed. Capture another image after the screen changes. If the share prompt is unavailable, check browser support, the page’s origin, and screen-sharing permissions. You can also attach an image in a chat that supports vision.

## Connect and operate a participating app

1. Choose **Open practice tab** for the built-in launch checklist, or enter the URL of an app configured to share with Builder and choose **Open app tab**.
2. In the app, select **Read only** for questions or **Read and request actions** for interactions. Choose **Share with SUSI Builder** and accept the connection when prompted.
3. Keep the Browser Connector page open. Open its linked **Coding Agent** and use **Builder** for actions or **Planner** for read-only inspection. Ask “Which checklist items are open?” or “Mark the mobile navigation check complete.”
4. Review the requested click, text entry, or select option under **Action approvals**. Choose **Approve once** or **Deny**. Read the updated observation to confirm what changed.

**Shared tabs and images** lists current targets. **Latest observation** shows the text and controls the agent can read. Disconnect a target or choose **Disconnect all** to end sharing. A changed or reloaded page may require reconnecting or reading a fresh snapshot.

## Develop a compatible app

Use Builder’s `browser-share.js` integration. Add a `data-susi-share` control, a `data-susi-surface` content area, and `data-susi-action` on controls you explicitly expose. The agent can use `browser_tabs` and `browser_read` for discovery, then `browser_click` or `browser_fill` on elements from a current snapshot when permitted. Ordinary websites can be shared as screenshots. Interactive access depends on the participating app’s published surface.
