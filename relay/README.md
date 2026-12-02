# Web access for the Unkernel Linux terminal

Unkernel runs Debian inside a browser tab. When a command such as `curl` requests a web page, the browser needs a relay to open the TCP connection to the website. Builder sends the request to the relay over a WebSocket using the Wisp protocol. The relay opens the connection and carries the response back to Debian.

Builder uses a public relay by default. **To fetch web pages through your own computer’s network connection, start one relay from this folder on the computer running your browser.** The files offer the same service for different runtimes, so choose the one you already have.

## 1. Start one relay on your computer

Open a terminal on your host computer and change to this `relay` folder. If you are downloading from GitHub, open the file you need, select **Download raw file**, and open a host terminal in the download folder. Run one command as your regular user.

| Runtime on the host | Command to run |
| --- | --- |
| Python 3.12 | `python3.12 wisp.py` |
| Windows PowerShell 5.1 or PowerShell 7 | `.\wisp.ps1` in PowerShell |
| Node.js | `node wisp.js` |
| Windows Script Host with JScript enabled | `cscript //nologo wisp.js` (keep `wisp.ps1` beside it) |
| Java Development Kit 11 or newer | `java WispRelay.java` |
| Windows Script Host with VBScript enabled | `cscript //nologo wisp.vbs` (keep `wisp.ps1` beside it) |

Builder opened from disk uses the same command and localhost address as Builder hosted on `https://susi.ai`. All relays accept both `file://` and `null` by default. If you specify an origin explicitly, use the exact value shown in Builder’s relay settings.

Wait for the relay to print its listening address, **`ws://127.0.0.1:6680/`**. The same command accepts Builder at `https://susi.ai` and local HTTP or HTTPS sites on `localhost`, `127.0.0.1`, or `[::1]` on any port. Leave that host terminal open while you use Debian. The relay prints each destination it connects to.

## 2. Connect the Linux terminal

1. In SUSI Builder, open **Configuration → Unkernel Relay**. [Open relay settings](https://susi.ai/configuration_unkernel.html)
2. Leave **WebSocket address** at `ws://127.0.0.1:6680/`.
3. Check **Use this relay in the Linux terminal** and wait for the saved confirmation. If Debian shells are already open, type `exit` in each one. Select **Open Linux Terminal** to start a new shell with the saved connection.

**Test relay** is an optional diagnostic. It requests an HTTP status from `example.com` through the relay.

## 3. Fetch a web page from Debian

In the **Builder Linux terminal**, run the following command to print the example page’s HTML.

```sh
curl -L https://example.com/
```

If you have a web server listening on port 8000 on your host computer, you can also reach it from Debian with `curl http://host.unkernel:8000/`. Inside Debian, `localhost` refers to the guest itself.

When you are finished, press **Ctrl+C** in the host terminal to stop the relay. To use the public relay again, clear the checkbox in Builder and open a new Debian shell.

## If the connection test fails

- **No Wisp handshake.** Check that the host process is still running and that its printed address matches Builder’s **WebSocket address**. If port 6680 is busy, for example, start `python3.12 wisp.py --port 7000` and enter `ws://127.0.0.1:7000/` in Builder.
- **Builder is hosted elsewhere.** For a custom hostname, supply a replacement list of exact origins. For example, `python3.12 wisp.py --origin https://builder.example.org --origin https://susi.ai` allows both sites. In PowerShell, use `-Origin https://builder.example.org,https://susi.ai`. The settings page shows your Builder origin.
- **Wisp connects but the website does not respond.** The connection test uses HTTP on port 80. Try the HTTPS command above from Debian if your network only allows port 443. For browser permissions, TLS, and remote relay setup, see the [Unkernel Relay manual](../vfs-preload/Library/Manual/07-configuration/06-configuration_unkernel.md).
