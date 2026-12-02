"""Check the browser-facing HTTP exchange without binding a network port."""
from contextlib import closing, redirect_stdout
import csv
import io
import tempfile
from http.client import HTTPConnection
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
from socket import socketpair
from types import SimpleNamespace
from unittest import TestCase, main, mock

spec = spec_from_file_location("rclone_gateway", Path(__file__).resolve().parents[1] / "rclone/serve.py")
gateway = module_from_spec(spec)
spec.loader.exec_module(gateway)


class BrowserGateway(TestCase):
    origin = "https://susi.ai"

    def exchange(self, method, headers, body=b""):
        reader, writer = socketpair()
        with reader, writer, closing(HTTPConnection("127.0.0.1:9000")) as browser:
            browser.sock = writer
            browser.request(method, "/demo/%E9%9B%AA%20%26.txt", body, headers)
            gateway.Gateway(reader, ("127.0.0.1", 12345), SimpleNamespace(origin=self.origin, backend=9999))
            response = browser.getresponse()
            return response.status, response.headers, response.read()

    def test_preflight(self):
        status, headers, _ = self.exchange("OPTIONS", {"Origin": self.origin, "Access-Control-Request-Method": "PUT"})
        self.assertEqual(status, 204)
        self.assertEqual(headers["Access-Control-Allow-Origin"], self.origin)
        self.assertIn("If-Match", headers["Access-Control-Allow-Headers"])
        self.assertIn("X-Amz-Content-Sha256", headers["Access-Control-Allow-Headers"])

    def test_other_origin(self):
        status, headers, _ = self.exchange("GET", {"Origin": "https://example.org"})
        self.assertEqual(status, 403)
        self.assertIsNone(headers["Access-Control-Allow-Origin"])

    def test_signed_request_and_response(self):
        remote = mock.MagicMock()
        response = remote.getresponse.return_value
        response.status, response.reason = 200, "OK"
        response.getheaders.return_value = [("ETag", '"new"'), ("Content-Length", "0"), ("Access-Control-Allow-Origin", "*")]
        response.read.return_value = b""
        # Keep the client's HTTPConnection intact; replace only the outbound connection.
        with mock.patch.object(gateway.http.client, "HTTPConnection", return_value=remote):
            status, headers, _ = self.exchange("PUT", {"Origin": self.origin, "Authorization": "signed"}, b"\x00\xff")
        remote.putrequest.assert_called_once_with("PUT", "/demo/%E9%9B%AA%20%26.txt", skip_host=True, skip_accept_encoding=True)
        remote.putheader.assert_any_call("Host", "127.0.0.1:9000")
        remote.putheader.assert_any_call("Authorization", "signed")
        remote.send.assert_called_once_with(b"\x00\xff")
        self.assertEqual(status, 200)
        self.assertEqual(headers["ETag"], '"new"')
        self.assertEqual(headers.get_all("Access-Control-Allow-Origin"), [self.origin])


class Launcher(TestCase):
    def test_bucket_alias_and_default_credentials(self):
        with tempfile.TemporaryDirectory(prefix="Shared folder ") as directory:
            process = mock.MagicMock()
            process.__enter__.return_value = process
            process.stderr = io.StringIO("NOTICE: Starting s3 server on [http://127.0.0.1:42111/]\n")
            process.wait.return_value = 0
            server = mock.MagicMock(server_port=9000)
            with mock.patch.object(gateway.sys, "argv", ["serve.py", "demo", directory]), \
                 mock.patch.dict(gateway.os.environ, {}, clear=True), \
                 mock.patch.object(gateway.shutil, "which", return_value="rclone"), \
                 mock.patch.object(gateway.http.server, "ThreadingHTTPServer", return_value=server), \
                 mock.patch.object(gateway.subprocess, "Popen", return_value=process) as start, \
                 redirect_stdout(io.StringIO()) as terminal:
                self.assertEqual(gateway.main(), 0)
            args, kwargs = start.call_args
            self.assertIn("demo=susifolder:", args[0])
            env = kwargs["env"]
            self.assertEqual(env["RCLONE_CONFIG_SUSIFOLDER_REMOTE"], str(Path(directory).resolve()))
            auth, = next(csv.reader([env["RCLONE_AUTH_KEY"]]))
            access, secret = auth.split(",")
            self.assertEqual(access, "susi")
            self.assertGreater(len(secret), 20)
            self.assertIn(secret, terminal.getvalue())
            self.assertNotIn(secret, args[0])
            self.assertEqual(server.backend, 42111)
            self.assertEqual(server.origin, "https://susi.ai")


if __name__ == "__main__":
    main()
