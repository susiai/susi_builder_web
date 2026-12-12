# Debian Linux Terminal and Bash

[Linux Terminal](https://susi.ai/app_build_unkernel-linux-bash.html) opens Debian and a Bash shell in the browser. Use it for command-line file operations, scripts, build tools, and package installation. It shares the browser’s virtual file system with File Explorer, Code Studio, and Apps.

Open **Thinking…** during a chat reply to watch reasoning text from a model that shares it. The disclosure can stay closed while you work.

## First boot and a safe check

Opening the page requests a shell. The first boot downloads the verified kernel and Debian image over HTTPS, including when you opened Builder from disk. Wait for the shell prompt, then run:

```bash
pwd
ls
echo hello > linux-test.txt
```

Bash starts in `~/susi`. Open [File Explorer](04-app_build_explorer.md) and look for `/linux-test.txt` to see the shared mount. Tab completes paths, the up and down arrows recall commands, and Ctrl+C interrupts the foreground command. Type `exit` and choose **Open Bash** to get another shell on the running system.

Long command output scrolls inside the terminal. Scroll back to the bottom for the current prompt. The terminal fits whole rows inside its panel as the browser window changes size.

## Shared files, native files, and packages

In the terminal, `~/susi` is the full workspace. A project under `/Apps/Example/` appears at `~/susi/Apps/Example/`. SUSI’s `/bin` is also mounted at `~/.local/bin`. To run a custom script by name, put it in `~/susi/bin/` with a Linux shebang, then use `chmod +x ~/susi/bin/your-script`.

Shared files belong to Linux user 1000. Use a native Linux directory for symbolic links, Unix ownership changes, or tools that rely on native locking and file handles. If a shared file reports a stale handle after being replaced or renamed, reopen it.

Use `sudo apt-get update` followed by a package install, such as `sudo apt-get install git`, to add Debian packages. With a relay enabled, APT connects to the configured Debian repositories through that relay. Otherwise Builder fetches packages from the Shandong University Debian mirror over HTTPS. If APT reports a 503 at `198.51.100.1`, the browser mirror route is active. Enable a running relay, exit the open shells, reload the terminal page, and retry in a fresh shell. APT verifies signed package indexes in both modes. Packages and native home files live on the Linux disk, separately from the VFS.

## Internet access through your host

Open [Unkernel Relay](../07-configuration/07-configuration_unkernel.md) to start a local Wisp server and select **Activate & Test** for its WebSocket address. Exit outstanding Bash shells and open a new one to use the saved setting. The status above Bash shows **Relay 127.0.0.1:6680** when the default local relay returns an HTTP response from example.com. If the relay is disabled for this shell or the check fails, the status reports that internet access through your host is unavailable. Select **Configure Unkernel Relay** there for setup instructions. While the terminal is visible, it checks an enabled relay every 30 seconds and also when you return to the tab. Run `curl -I https://example.com/` to check HTTPS from inside Debian. With the supplied local relay you can also reach a host web server at `http://host.unkernel:8000/` if it listens on port 8000.

## Browser support and repeated sessions

The Linux runtime uses WebAssembly. Browsers with JS Promise Integration (JSPI) can use native stack switching. Browsers with WebAssembly multi-memory can use the compatibility kernel. With a supported hosted browser, SharedWorker can share the running system between tabs. A browser that blocks it can keep the system in the requesting page. Keep that page open if you need the session.

Recent terminal text is saved in `/.webstation/linux-terminal.txt`, including commands and any values printed on screen. When several terminals are open, one saves the shared scrollback. **Reset Linux system disk** is available in the Linux guide. It removes native Linux files and packages. For the broader workspace reset and what backups cover, see [Workspace](../07-configuration/09-configuration_workspace.md).

## Console chat and Coding Agent Bash

Console Chat uses the builder profile and its Bash tool. To let it execute in the live Debian session, enable the tool in [Robot Profiles](../05-robot-build-tools/02-robot_profiles.md) and check **Allow chat to run commands in this Debian session**. It can also suggest commands for you to review and run.

Coding Agent’s `run_bash` sees the selected app at `~/susi`. A robot sees its own Mind there. For example, Scout’s `./plan.md` appears at `~/susi/Agents/Scout/Mind/plan.md` in the full terminal. Each agent command starts back in `~/susi`. Commands in one reply can reuse the kernel, while shell variables and changes of directory last only for one command. A change of project or permissions requires a fresh kernel. Exit unused terminal shells if an agent is waiting.

Debian packages, startup files and other native disk files outside the project are shared across apps, robots and terminal sessions. Keep results in the project for file review and export. Use the same relative path in file tools and Bash.

Open a mounted S3 bucket at `~/susi/mnt/<bucket>/` in the full terminal. Manage connections in [S3 settings](../07-configuration/08-configuration_s3.md).
