# S3 bucket mounts

Use **Configuration → S3** to connect a local folder served by rclone or a bucket on a path-style S3-compatible server. Each named bucket appears at `/mnt/<bucket>/` in Builder and `~/susi/mnt/<bucket>/` in the full [Linux Terminal](../05-build-tools/02-app_build_unkernel-linux-bash.md).

On wide screens, **Add a mount** is on the left. **Mounted buckets** and the setup help are on the right. On narrow screens the form comes first.

## Connect a folder or bucket

1. Install rclone and Python 3.8 or newer on the computer running your browser. Open a terminal in the local SUSI Builder project and run `cd rclone`. Keep `serve.py` in the same folder as the launcher.
2. In Bash run `./connect.sh demo "$HOME/Sites/My project" susi`. In PowerShell run `.\connect.ps1 demo 'C:\Sites\My project' susi`. Replace `demo` with your bucket name and the quoted path with an existing folder. The optional third argument sets the access key. Leave the host terminal open while sharing and press Ctrl+C there to stop the server.
3. Enter the **Server endpoint**, **Bucket name**, **Access key**, **Secret key** and **Signing region**. The launcher prints the connection details. The default access key is `susi` and the local signing region is `us-east-1`.
4. Select **Test connection** to verify read access using a signed bucket listing. **Save mount** adds the row to **Mounted buckets**. Add another row for each additional bucket. Bucket names must be unique across mounted servers.
5. In [File Explorer](../05-build-tools/04-app_build_explorer.md) open `/mnt/demo/`. In Linux, `cd ~/susi/mnt/demo` and use `ls`, `cat` or shell redirection. Changes go to the server. The same host folder can also be served by a static HTTP server for website previews.

## Edit, disconnect and recover

Choose **Edit** to change an endpoint or rotate a secret. **Cancel edit** discards the form changes. **Unmount** removes the connection and its stored credentials. The remote files stay on the server. Deleting a file inside the mount deletes the remote object. Workspace backups contain local workspace files only. Back up the shared folder separately.

Use the endpoint printed by each launcher. A second launcher picks another port if 9000 is in use. Set `SUSI_S3_PORT` for a fixed port or `SUSI_S3_SECRET` for a stable secret. The default origin is `https://susi.ai`. Set `SUSI_BUILDER_ORIGIN` to the local Builder origin when needed. For a file-opened Builder, the origin is `null`. Permit local-network access in your browser.

For other providers, use HTTPS, the correct signing region, and path-style access. Allow the Builder origin, GET, HEAD, PUT, and DELETE through CORS. Permit Authorization, Range, If-Match, If-None-Match, x-amz-date, x-amz-content-sha256 and x-amz-meta-susi-* headers, and expose ETag and x-amz-meta-susi-* in responses. The browser signs requests with the keys saved in workspace database metadata. Secrets are accessible to this browser profile and excluded from workspace exports.

S3 stores whole objects. A partial write uploads the updated file, and a folder move copies entries before removing the originals. After an interruption, inspect both locations before retrying. POSIX permissions and timestamps depend on the server’s support for object metadata. S3 has no atomic multi-file commit. A disconnected server must be brought back online before editing resumes.
