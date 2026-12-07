# MCP connectors and external tools

[Configuration → MCP](https://susi.ai/configuration_mcp.html) connects **Model Context Protocol** servers. A connector publishes functions that an agent can call, such as looking up reference documentation or querying structured data. It is an integration with a server and has its own tool list and permissions.

## Connect and enable a tool

1. Enter a recognizable server name and the server’s MCP endpoint URL, or choose **Browse suggested servers** to fill them in. **Search Pipeworx packs** searches an external catalog of suggested connectors. Check the provider’s terms and current allowance on its own page.
2. Under authentication, enter a bearer token if the server needs one. Tokens saved here are scoped to this browser tab. Use HTTPS for a remote endpoint or a loopback address for a local service.
3. Choose **Add server**. Under each discovered tool, **Builder**, **Planner**, and **Chat** start checked. Clear a profile to hide the tool from that profile. The **All** checkbox at the start of the row shows a dash when one or two profiles are selected. Click it to enable all three, or clear it to disable the tool for all three. Each change saves immediately.
4. Choose **Refresh tools** to load the latest catalog. Each tool keeps its selections, and newly listed tools start with all three profiles checked. The **Enable all tools for all profiles** checkbox changes every selection in the list at once.
5. To try a documentation search in [Chat](../02-chat.md), check **Chat** under the connector’s search tool and ask a model with function calling to look up a named web API. For [Coding Agent](../05-build-tools/01-build_codingagent.md), check the profile you use there under the same tool.

The featured list includes **Exa** for general web search, **RTC.news** for WebRTC and real-time media coverage, and **Pipeworx World News Feeds** and **Pipeworx US News Feeds** for curated headlines. For example, enable the relevant tools for RTC.news and ask “What’s new in WebRTC this week?”

Use **UK Data News Feeds** to read an RSS or Atom feed or browse Hacker News. **Pipeworx Currents** searches international news by keyword and filters. **Newsflash** groups articles by developing story, and **Sell The News** provides market news by ticker and market recaps.

## Troubleshoot a server or missing function

Use **Refresh tools** if the server changed its catalog, **Edit server** to correct its address or credentials, or **Remove server** to disconnect it from Builder. A failed discovery can mean the server is stopped, the endpoint path is wrong, the token expired, or its CORS policy blocks the Builder origin. Some servers accept a hosted or localhost Builder page but reject a page opened directly from disk. Check the guidance under the suggested server and test from the right origin.

Only use a connector whose data handling fits the task. The MCP server receives the arguments of calls sent to it and may perform actions described by its tools. For reading or interacting with a particular tab, use [Browser Connector](06-configuration_browser.md). For choosing an inference server, use [Chat Models](01-configuration_chat_models.md).
