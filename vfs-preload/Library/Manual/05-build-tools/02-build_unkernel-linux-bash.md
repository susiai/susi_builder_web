# Debian Linux Terminal and Bash

[Linux Terminal](https://susi.ai/build_unkernel-linux-bash.html) opens Debian and a Bash shell in the browser. Use it for command-line file operations, scripts, build tools, and package installation. It shares the browser’s virtual file system with File Explorer, Code Studio, and Apps.

## First boot and a safe check

Opening the page requests a shell. The first boot downloads the verified kernel and Debian image over HTTPS, including when you opened Builder from disk. Wait for the shell prompt, then run:

```bash
pwd
ls
echo hello > linux-test.txt
```

Bash starts in `~/susi`. Open [File Explorer](04-build_explorer.md) and look for `/linux-test.txt` to see the shared mount. Tab completes paths, the up and down arrows recall commands, and Ctrl+C interrupts the foreground command. Type `exit` and choose **Open Bash** to get another shell on the running system.

Long command output scrolls inside the terminal. Scroll back to the bottom for the current prompt. The terminal fits whole rows inside its panel as the browser window changes size.

## Shared files, native files, and packages

In the terminal, `~/susi` is the full workspace. A project under `/Apps/Example/` appears at `~/susi/Apps/Example/`. SUSI’s `/bin` is also mounted at `~/.local/bin`. To run a custom script by name, put it in `~/susi/bin/` with a Linux shebang, then use `chmod +x ~/susi/bin/your-script`.

Shared files belong to Linux user 1000. Use a native Linux directory for symbolic links, Unix ownership changes, or tools that rely on native locking and file handles. If a shared file reports a stale handle after being replaced or renamed, reopen it.

Use `sudo apt-get update` followed by a package install, such as `sudo apt-get install binutils`, to add Debian packages. APT downloads from the configured Debian HTTPS mirror and verifies signed package indexes. Packages and native home files live on the Linux disk, separately from the VFS.

## Browser support and repeated sessions

The Linux runtime uses WebAssembly. Browsers with JS Promise Integration (JSPI) can use native stack switching. Browsers with WebAssembly multi-memory can use the compatibility kernel. With a supported hosted browser, SharedWorker can share the running system between tabs. A browser that blocks it can keep the system in the requesting page. Keep that page open if you need the session.

Recent terminal text is saved in `/.webstation/linux-terminal.txt`, including commands and any values printed on screen. When several terminals are open, one saves the shared scrollback. **Reset Linux system disk** is available in the Linux guide. It removes native Linux files and packages. For the broader workspace reset and what backups cover, see [Workspace](../07-configuration/06-configuration_workspace.md).

## Console chat and Coding Agent Bash

Console Chat uses the Builder profile and its Bash tool. To let it execute in the live Debian session, enable the tool in [Tools](../07-configuration/03-configuration_tools.md) and check **Allow chat to run commands in this Debian session**. It can also suggest commands for you to review and run.

Coding Agent’s `run_bash` mounts only its selected project at `~/susi`. The terminal and agent share the Debian disk and may wait for active shells or commands to finish before switching modes. Exit any unused shells if a run is waiting.
