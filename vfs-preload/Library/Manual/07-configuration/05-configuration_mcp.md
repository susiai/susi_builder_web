# MCP connectors and external tools

[Configuration → MCP](https://susi.ai/configuration_mcp.html) connects **Model Context Protocol** servers. A connector publishes functions that an agent can call, such as looking up reference documentation or querying structured data. It is an integration with a server and has its own list of discovered functions.

## Connect and enable a tool

1. Enter a recognizable server name and the server’s MCP endpoint URL, or choose **Browse suggested servers** to fill them in. **Search Pipeworx packs** searches an external catalog of suggested connectors. Check the provider’s terms and current allowance on its own page.
2. Under authentication, enter a bearer token if the server needs one. Tokens saved here are scoped to this browser tab. Use HTTPS for a remote endpoint or a loopback address for a local service.
3. Choose **Add server** to discover its tools. Open [Robot Profiles](../05-robot-build-tools/02-robot_profiles.md) and select the profile that should use a function. Find it by its connector and tool name, check **Enabled**, and choose **Save profile**.
4. Choose **Refresh tools** on the connector to load its latest catalog. Existing tools keep their selections. Newly discovered tools start selected for builder, planner, and chat. You can change those selections in Robot Profiles.
5. For example, enable the connector’s search function for the **chat** profile, then ask a model with function calling in [Chat](../02-chat.md) to look up a named web API.

The featured list includes **Exa** for general web search, **RTC.news** for WebRTC and real-time media coverage, and **Pipeworx World News Feeds** and **Pipeworx US News Feeds** for curated headlines. For example, enable the relevant tools for RTC.news and ask “What’s new in WebRTC this week?”

Use **UK Data News Feeds** to read an RSS or Atom feed or browse Hacker News. **Pipeworx Currents** searches international news by keyword and filters. **Newsflash** groups articles by developing story, and **Sell The News** provides market news by ticker and market recaps.

## Troubleshoot a server or missing function

Use **Refresh tools** if the server changed its catalog, **Edit server** to correct its address or credentials, or **Remove server** to disconnect it from Builder. A failed discovery can mean the server is stopped, the endpoint path is wrong, the token expired, or its CORS policy blocks the Builder origin. Some servers accept a hosted or localhost Builder page but reject a page opened directly from disk. Check the guidance under the suggested server and test from the right origin.

Only use a connector whose data handling fits the task. The MCP server receives the arguments of calls sent to it and may perform actions described by its tools. For reading or interacting with a particular tab, use [Browser Connector](06-configuration_browser.md). For choosing an inference server, use [Chat Models](01-configuration_chat_models.md).
