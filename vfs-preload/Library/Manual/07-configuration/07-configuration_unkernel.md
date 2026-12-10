# Unkernel Relay

Open [Unkernel Relay settings](https://susi.ai/configuration_unkernel.html) to route the [Debian Linux Terminal](../05-build-tools/02-app_build_unkernel-linux-bash.md) through a Wisp v1 TCP proxy. With a local relay, guest tools such as curl and Git use your computer’s network connection. Choose a relay you trust with the destination names and the contents of unencrypted connections.

## Start the relay on the host

On the computer running your browser, open the [Builder relay folder](https://github.com/susiai/susi_builder_web/tree/master/relay). Open the file for an installed runtime and choose **Download raw file**. Open a host terminal in the folder where you saved it. Run one of the following commands with your regular user account.

| Runtime | Host command |
| --- | --- |
| Python 3.12 | `python3.12 wisp.py` |
| Windows PowerShell 5.1 or PowerShell 7 | `.\wisp.ps1` |
| Windows Script Host with JScript enabled | `cscript //nologo wisp.js` with `wisp.ps1` in the same folder |
| Windows Script Host with VBScript enabled | `cscript //nologo wisp.vbs` with `wisp.ps1` in the same folder |
| Node.js | `node wisp.js` |
| JDK 11 or newer | `java WispRelay.java` |

Builder opened from disk uses the same command and localhost address as Builder hosted on `https://susi.ai`. All relays accept both `file://` and `null` by default. If you specify an origin explicitly, use the exact value shown in Builder’s relay settings.

Keep the relay terminal open while you work. It prints its listening address and the destinations requested by the guest. Press Ctrl+C on the host to stop it.

## Configure and verify the connection

1. Leave **WebSocket address** at `ws://127.0.0.1:6680/` for the supplied programs. To use port 7000 instead, start the Python relay with `--port 7000` (PowerShell uses `-Port 7000`) and enter `ws://127.0.0.1:7000/`. You can also enter a remote hostname, port, and path such as `wss://relay.example.org:8443/wisp/`.
2. Select **Activate & Test** or press Enter in the address field. Builder saves the relay for new Bash sessions and checks for an HTTP response from example.com. Exit other open Debian shells and choose **Open Linux Terminal** or **Open Bash**. A change of relay starts a fresh guest using the same persistent Linux disk.
3. In Bash, run `curl -I https://example.com/` to verify an HTTPS request from the guest. To contact a web server listening on port 8000 on the relay computer, use `curl http://host.unkernel:8000/`. Inside Debian, `localhost` refers to Debian itself.

If the test fails, check the host process and select **Activate & Test** to retry. The address is already saved.

Settings are stored in the workspace’s `/config.json`. Terminal chat commands use their open shell’s connection. In an interactive shell the selected relay also carries APT requests. Before you activate a relay, APT uses the Shandong University Debian HTTPS mirror. Project-agent commands always use that mirror.

## If the connection fails

- **No Wisp handshake.** Check the relay process, the exact WebSocket URL, and the browser’s permission for a local-network connection. The supplied relays allow `https://susi.ai` and local HTTP or HTTPS sites on `localhost`, `127.0.0.1`, or `[::1]` on any port by default. For example, `http://localhost:8000` works with the normal startup command. For other hostnames, use `--origin` (PowerShell uses `-Origin`) to replace the defaults with the exact origins you choose. The settings page shows your current origin.
- **Browser blocks the WebSocket.** For a secure endpoint use `wss://` with a certificate the browser trusts for that hostname. For example, the Python relay accepts `--cert chain.pem --key key.pem`. Set the same scheme, host, and port in Builder.
- **Remote relay unreachable.** The supplied programs bind to the relay computer’s IPv4 loopback address. Use a reachable Wisp service, or expose the loopback endpoint through a TLS reverse proxy that forwards WebSocket upgrades. Enter its external URL in Builder.
- **Wisp connected but the test received no HTTP reply.** Check DNS and outbound TCP access to example.com on port 80 from the relay computer. A network can allow HTTPS while blocking port 80. Use the Bash HTTPS check above to verify the traffic you need.
- **The relay test succeeds, but hosted Bash still shows Public relay.** Type `exit` in each hosted Bash session and reload the terminal page on `susi.ai`. Each published Linux worker revision picks up the relay saved on that site. Builder opened from disk or on localhost has its own workspace settings.
- **Terminal waiting for the Debian disk.** Type `exit` in the other Linux shells or close their tabs. The new connection can reuse the disk once those sessions finish.
