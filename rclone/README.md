# Share a folder with SUSI Builder over S3

The launcher exposes one existing folder on your computer as an S3 bucket. Files stay at their original paths. Builder can read, create, overwrite and delete them while the launcher runs.

## Install rclone and Python

| OS | Install |
| --- | --- |
| Windows | In PowerShell run `winget install --id Rclone.Rclone --exact`. Install Python 3 from python.org if `py -3 --version` and `python --version` are unavailable. Open a new PowerShell window. |
| macOS | With Homebrew, run `brew install rclone python`. |
| Debian or Ubuntu | Run `sudo apt install rclone python3`. If the packaged rclone lacks `serve s3`, install the current Linux build from rclone.org. |
| Other Linux | Install Python 3 and the current rclone binary for your distribution and CPU. Put `rclone` on your PATH. |

Use a current rclone release with `rclone serve s3 --help` and Python 3.8 or newer. The rclone project also provides portable binaries. [Installation and downloads](https://rclone.org/install/) · [S3 server](https://rclone.org/commands/rclone_serve_s3/)

## Start a share

Keep `serve.py` beside the launcher. From this directory, pass the bucket name, an existing folder, and optionally the access key (default `susi`).

**Bash on macOS or Linux**

```bash
./connect.sh demo "$HOME/Sites/My project" susi
```

**Windows PowerShell**

```powershell
.\connect.ps1 demo 'C:\Sites\My project' susi
```

The helper uses rclone’s combine backend to map exactly that folder to the named bucket. Its loopback HTTP listener supplies the browser CORS headers for signed reads and conditional writes. rclone verifies requests and serves the filesystem. Leave the terminal open and press Ctrl+C to stop. [Combine backend](https://rclone.org/combine/)

## Connect the bucket

1. Open **Configuration → S3** in Builder. Copy the displayed endpoint, bucket, access key and generated secret from the terminal. Use the default signing region `us-east-1`.
2. Select **Test connection**, then **Save mount**. Open `/mnt/demo/` in File Explorer or run `ls ~/susi/mnt/demo` in the Linux Terminal.
3. Run another launcher with a different bucket name to share another folder. The launcher tries port 9000 first, then selects a free port if it is occupied. Use each terminal’s printed endpoint.

The generated secret changes at each start. Edit the saved mount after a restart, or supply your own stable secret using the environment variable `SUSI_S3_SECRET`. To choose a fixed listener port set `SUSI_S3_PORT`. The browser origin defaults to `https://susi.ai`. For a local Builder, set `SUSI_BUILDER_ORIGIN` to the exact origin, for example `http://localhost:8000`. For Builder opened from disk, set it to `null`, the origin shared by local files and other opaque documents. Use `export NAME=value` in Bash or `$env:NAME = 'value'` in PowerShell before starting the launcher.

For local static website hosting, run a second terminal in the shared folder and start `python3 -m http.server 8001 --bind 127.0.0.1` (Windows: `py -3 -m http.server 8001 --bind 127.0.0.1`). Open `http://127.0.0.1:8001/` to view your site's index.html.

If a connection fails, check the terminal is running on the computer with the browser, verify the printed origin and port, and allow the browser’s local-network request. An HTTP 403 can indicate the wrong secret, signing region, origin or system clock. Unmounting a bucket disconnects Builder and preserves the shared files.
