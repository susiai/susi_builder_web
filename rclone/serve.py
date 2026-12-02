"""Start rclone and handle browser CORS on a loopback endpoint. Python 3.8+."""
import argparse
import contextlib
import csv
import errno
import http.client
import http.server
import io
import os
from pathlib import Path
import re
import secrets
import shutil
import subprocess
import sys
import threading

METHODS = "GET, HEAD, PUT, DELETE, OPTIONS"
HEADERS = ("Authorization, Content-Type, Range, If-Match, If-None-Match, "
           "X-Amz-Date, X-Amz-Content-Sha256, X-Amz-Meta-Susi-Mode, "
           "X-Amz-Meta-Susi-Mtime, X-Amz-Meta-Susi-Atime, X-Amz-Meta-Susi-Fileid")
EXPOSE = "ETag, Content-Range, X-Amz-Meta-Susi-Mode, X-Amz-Meta-Susi-Mtime, X-Amz-Meta-Susi-Atime, X-Amz-Meta-Susi-Fileid"
HOP_HEADERS = {"connection", "keep-alive", "proxy-authenticate", "proxy-authorization",
               "te", "trailer", "transfer-encoding", "upgrade"}


class Gateway(http.server.BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass  # Signed URLs and object names do not belong in terminal logs.

    def end_headers(self):
        if self.headers.get("Origin") == self.server.origin:
            self.send_header("Access-Control-Allow-Origin", self.server.origin)
            self.send_header("Access-Control-Expose-Headers", EXPOSE)
            self.send_header("Vary", "Origin")
        super().end_headers()

    def allowed(self):
        origin = self.headers.get("Origin")
        if origin is not None and origin != self.server.origin:
            self.send_error(403, "Builder origin is not allowed")
            return False
        return True

    def do_OPTIONS(self):
        if not self.allowed():
            return
        self.send_response(204)
        self.send_header("Access-Control-Allow-Methods", METHODS)
        self.send_header("Access-Control-Allow-Headers", HEADERS)
        self.send_header("Access-Control-Allow-Private-Network", "true")
        self.send_header("Access-Control-Max-Age", "600")
        self.end_headers()

    def forward(self):
        if not self.allowed():
            return
        if not self.path.startswith("/") or self.path.startswith("//") or self.headers.get("Transfer-Encoding"):
            self.send_error(400, "Expected an origin-relative S3 path and a known request length")
            return
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if size < 0:
                raise ValueError()
        except ValueError:
            self.send_error(400, "Invalid content length")
            return
        sent = False
        try:
            with contextlib.closing(http.client.HTTPConnection("127.0.0.1", self.server.backend, timeout=120)) as conn:
                # Forward the original Host and encoded target verbatim for Signature V4.
                conn.putrequest(self.command, self.path, skip_host=True, skip_accept_encoding=True)
                for key, value in self.headers.items():
                    if key.lower() not in HOP_HEADERS:
                        conn.putheader(key, value)
                conn.endheaders()
                while size:
                    chunk = self.rfile.read(min(size, 65536))
                    if not chunk:
                        return
                    conn.send(chunk)
                    size -= len(chunk)
                response = conn.getresponse()
                self.send_response_only(response.status, response.reason)
                for key, value in response.getheaders():
                    if key.lower() not in HOP_HEADERS and not key.lower().startswith("access-control-"):
                        self.send_header(key, value)
                self.end_headers()
                sent = True
                if self.command != "HEAD":
                    shutil.copyfileobj(response, self.wfile)
        except (OSError, http.client.HTTPException):
            if not sent:
                self.send_error(502, "Cannot reach the local rclone process")

    do_GET = do_HEAD = do_PUT = do_DELETE = forward


def main():
    parser = argparse.ArgumentParser(description="Share one folder as a local S3 bucket for SUSI Builder.")
    parser.add_argument("bucket")
    parser.add_argument("path", type=Path)
    parser.add_argument("access_key", nargs="?", default="susi")
    args = parser.parse_args()
    if not re.fullmatch(r"[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]", args.bucket) or ".." in args.bucket:
        parser.error("Use a bucket name of 3–63 lowercase letters, digits, dots or hyphens.")
    folder = args.path.expanduser().resolve()
    if not folder.is_dir():
        parser.error("Choose an existing folder to share.")
    if not re.fullmatch(r"[^\s/,]+", args.access_key):
        parser.error("Choose an access key without whitespace, slash or comma.")
    if not shutil.which("rclone"):
        parser.error("Install rclone and add it to PATH. See rclone/README.md.")

    port = int(os.environ.get("SUSI_S3_PORT", "9000"))
    try:
        server = http.server.ThreadingHTTPServer(("127.0.0.1", port), Gateway)
    except OSError as error:
        if error.errno != errno.EADDRINUSE or "SUSI_S3_PORT" in os.environ:
            raise
        server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Gateway)
    server.origin = os.environ.get("SUSI_BUILDER_ORIGIN", "https://susi.ai")
    secret = os.environ.get("SUSI_S3_SECRET") or secrets.token_urlsafe(32)
    if any(char in secret for char in ",\r\n"):
        parser.error("Use a secret without commas or newlines.")
    auth = io.StringIO()
    csv.writer(auth, quoting=csv.QUOTE_ALL).writerow([args.access_key + "," + secret])
    env = dict(os.environ, RCLONE_CONFIG_SUSIFOLDER_TYPE="alias", RCLONE_CONFIG_SUSIFOLDER_REMOTE=str(folder),
               RCLONE_AUTH_KEY=auth.getvalue().strip())
    cmd = ["rclone", "serve", "s3", ":combine:", "--combine-upstreams", args.bucket + "=susifolder:",
           "--addr", "127.0.0.1:0", "--dir-cache-time", "1s", "--log-level", "INFO"]
    # rclone announces its OS-assigned port after binding. No free-port probe/rebind race.
    with server, subprocess.Popen(cmd, env=env, stderr=subprocess.PIPE, text=True, errors="replace") as process:
        try:
            for line in process.stderr:
                match = re.search(r"Starting [sS]3 server on .*?127\.0\.0\.1:(\d+)", line)
                if match:
                    server.backend = int(match.group(1))
                    break
                print(line, end="", file=sys.stderr)
            else:
                return process.wait() or 1
            print(f"Endpoint     http://127.0.0.1:{server.server_port}\nBucket       {args.bucket}\n"
                  f"Access key   {args.access_key}\nSecret key   {secret}\nRegion       us-east-1\n"
                  f"Origin       {server.origin}\nShared path  {folder}\nPress Ctrl+C to stop.", flush=True)
            def watch():
                for line in process.stderr:
                    print(line, end="", file=sys.stderr)
                server.shutdown()
            threading.Thread(target=watch, daemon=True).start()
            server.serve_forever()
            return process.wait()
        except KeyboardInterrupt:
            return 0
        finally:
            if process.poll() is None:
                process.terminate()
                try:
                    process.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    process.kill()


if __name__ == "__main__":
    sys.exit(main())
